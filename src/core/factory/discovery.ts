import { readFile } from "node:fs/promises";
import path from "node:path";
import { readdirTyped } from "../../util/fs.js";
import type { Problem } from "../../errors.js";
import { parseFrontmatter } from "../../util/frontmatter.js";
import { toLF } from "../../util/text.js";
import { supportsFeature } from "./format.js";
import type { FactoryFormat } from "./format.js";
import type { Skill, Workflow } from "./types.js";
import { setSkillLines } from "./lines.js";
import { RESERVED_CONTAINERS, rule11ReservedContainer, rule3NoNestedSkills, ruleTopLevelSkill } from "./validate.js";

/** A workflow file a format 1 or 2 factory does not read, for its one warning. */
export interface IgnoredWorkflowFile {
  name: string;
  file: string;
}

export interface DiscoveryResult {
  skills: Skill[];
  /** Format 3: `.factory/workflows/<name>.md` and `.factory/workflows/<name>/workflow.md`. */
  workflows: Workflow[];
  /** Workflow files found before `workflowFiles` exists, for one warning each. */
  ignoredWorkflowFiles: IgnoredWorkflowFile[];
  problems: Problem[];
  /** relDirs of directories and SKILL.md files discovery could not read or parse. */
  skipped: string[];
}

function factoryPath(relDir: string): string {
  return relDir === "" ? ".factory" : `.factory/${relDir}`;
}

function isAbsentError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function firstHeading(body: string): string | undefined {
  let fence: { marker: string; length: number } | undefined;

  for (const line of body.split("\n")) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch !== null) {
      const marker = fenceMatch[1]!;
      if (fence === undefined) {
        fence = { marker: marker[0]!, length: marker.length };
      } else if (marker[0] === fence.marker && marker.length >= fence.length) {
        fence = undefined;
      }
      continue;
    }

    if (fence !== undefined) continue;

    const match = /^# (.+)$/.exec(line);
    if (match) return match[1]?.trim();
  }

  return undefined;
}

async function loadSkill(
  dir: string,
  relDir: string,
  problems: Problem[],
  skipped: string[],
): Promise<Skill | undefined> {
  const file = `${factoryPath(relDir)}/SKILL.md`;
  let source: string;
  try {
    source = await readFile(path.join(dir, "SKILL.md"), "utf8");
  } catch (error) {
    if (isAbsentError(error)) return undefined;
    skipped.push(relDir);
    problems.push({
      level: "error",
      file,
      line: 1,
      message: `Cannot read file ${file}`,
      fix: "Check its permissions or restore the file",
    });
    return undefined;
  }
  const parsed = parseFrontmatter(source);

  if (!parsed.ok) {
    skipped.push(relDir);
    for (const problem of parsed.problems) {
      problems.push({ level: "error", file, ...problem });
    }
    return undefined;
  }

  const segments = relDir.split("/");
  const group = segments[0] ?? relDir;
  const title = firstHeading(parsed.body);
  const skill: Skill = {
    name: segments[segments.length - 1] ?? relDir,
    relDir,
    group,
    isWorkflow: group === "workflows",
    frontmatter: parsed.value,
    frontmatterLines: { start: parsed.startLine, end: parsed.endLine },
    ...(title === undefined ? {} : { title }),
  };

  const nameNode = parsed.document.get("name", true);
  const descriptionNode = parsed.document.get("description", true);
  setSkillLines(skill, {
    ...(nameNode === undefined ? {} : { name: parsed.lineOf(nameNode) }),
    ...(descriptionNode === undefined ? {} : { description: parsed.lineOf(descriptionNode) }),
  });

  return skill;
}

/**
 * A workflow file's frontmatter follows the skill grammar. A file with no
 * frontmatter is a workflow with no description, which rule 1 reports, rather
 * than a missing-frontmatter problem as for a `SKILL.md`.
 */
async function loadWorkflowFile(
  target: string,
  file: string,
  name: string,
  problems: Problem[],
): Promise<Workflow | undefined> {
  let source: string;
  try {
    source = await readFile(target, "utf8");
  } catch (error) {
    if (isAbsentError(error)) return undefined;
    problems.push({
      level: "error",
      file,
      line: 1,
      message: `Cannot read file ${file}`,
      fix: "Check its permissions or restore the file",
    });
    return undefined;
  }

  const text = toLF(source);
  if (!text.startsWith("---\n")) return { name, file };

  const parsed = parseFrontmatter(text);
  if (!parsed.ok) {
    for (const problem of parsed.problems) {
      problems.push({ level: "error", file, ...problem });
    }
    return undefined;
  }

  const workflow: Workflow = { name, file };
  const description = parsed.value.description;
  if (typeof description === "string") workflow.description = description;
  const descriptionNode = parsed.document.get("description", true);
  if (descriptionNode !== undefined) workflow.descriptionLine = parsed.lineOf(descriptionNode);
  return workflow;
}

/**
 * The two workflow-file forms directly in `.factory/workflows/`: each `<name>.md`
 * file, and each `<name>/` folder that holds `workflow.md`. Before format 3 they
 * are ordinary files, and each is recorded for a warning.
 */
async function discoverWorkflowFiles(
  factoryDir: string,
  format: FactoryFormat,
  problems: Problem[],
): Promise<{ workflows: Workflow[]; ignored: IgnoredWorkflowFile[] }> {
  const workflows: Workflow[] = [];
  const ignored: IgnoredWorkflowFile[] = [];
  const enabled = supportsFeature(format, "workflowFiles");
  const dir = path.join(factoryDir, "workflows");

  let entries;
  try {
    entries = await readdirTyped(dir);
  } catch {
    // The walk reports an unreadable directory.
    return { workflows, ignored };
  }
  entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;

    if (entry.isFile()) {
      // `SKILL.md` here is rule 11, never a workflow file.
      if (entry.name === "SKILL.md" || !entry.name.endsWith(".md")) continue;
      const name = entry.name.slice(0, -".md".length);
      const file = `.factory/workflows/${entry.name}`;
      if (!enabled) {
        ignored.push({ name, file });
        continue;
      }
      const workflow = await loadWorkflowFile(path.join(dir, entry.name), file, name, problems);
      if (workflow !== undefined) workflows.push(workflow);
      continue;
    }

    if (!entry.isDirectory()) continue;

    let childEntries;
    try {
      childEntries = await readdirTyped(path.join(dir, entry.name));
    } catch {
      // The walk reports an unreadable directory.
      continue;
    }
    if (!childEntries.some((child) => child.name === "workflow.md" && child.isFile())) continue;

    const file = `.factory/workflows/${entry.name}/workflow.md`;
    if (!enabled) {
      ignored.push({ name: entry.name, file });
      continue;
    }
    const workflow = await loadWorkflowFile(
      path.join(dir, entry.name, "workflow.md"),
      file,
      entry.name,
      problems,
    );
    if (workflow !== undefined) workflows.push(workflow);
  }

  return { workflows, ignored };
}

export async function discoverSkills(
  root: string,
  format: FactoryFormat = 1,
): Promise<DiscoveryResult> {
  const result: DiscoveryResult = {
    skills: [],
    workflows: [],
    ignoredWorkflowFiles: [],
    problems: [],
    skipped: [],
  };
  const factoryDir = path.join(root, ".factory");

  async function walk(dir: string, relDir: string, parentSkill: string | undefined): Promise<void> {
    let entries;
    try {
      entries = await readdirTyped(dir);
    } catch (error) {
      if (isAbsentError(error)) return;
      result.skipped.push(relDir);
      const file = factoryPath(relDir);
      result.problems.push({
        level: "error",
        file,
        line: 1,
        message: `Cannot read directory ${file}`,
        fix: "Check its permissions or restore the directory",
      });
      return;
    }
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));

    const hasSkill = entries.some((entry) => entry.name === "SKILL.md" && entry.isFile());
    const isReservedContainer =
      relDir !== "" &&
      !relDir.includes("/") &&
      (RESERVED_CONTAINERS as readonly string[]).includes(relDir);

    if (hasSkill) {
      if (relDir === "") {
        result.problems.push(...ruleTopLevelSkill(".factory/SKILL.md"));
      } else if (isReservedContainer) {
        result.problems.push(...rule11ReservedContainer(`${factoryPath(relDir)}/SKILL.md`));
      } else if (parentSkill !== undefined) {
        result.problems.push(
          ...rule3NoNestedSkills(
            `${factoryPath(relDir)}/SKILL.md`,
            1,
            factoryPath(relDir),
            factoryPath(parentSkill),
          ),
        );
        return;
      } else {
        const skill = await loadSkill(dir, relDir, result.problems, result.skipped);
        if (skill !== undefined) result.skills.push(skill);
      }
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      // In format 2, `automations/` holds automations, never skills, and the
      // automations loader reports a SKILL.md below it. Format 1 keeps
      // discovering skills there.
      if (supportsFeature(format, "automations") && relDir === "" && entry.name === "automations") continue;
      const childRelDir = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
      const childParentSkill = hasSkill && relDir !== "" && !isReservedContainer ? relDir : parentSkill;
      await walk(path.join(dir, entry.name), childRelDir, childParentSkill);
    }
  }

  await walk(factoryDir, "", undefined);

  const workflowFiles = await discoverWorkflowFiles(factoryDir, format, result.problems);
  result.workflows = workflowFiles.workflows;
  result.ignoredWorkflowFiles = workflowFiles.ignored;

  result.skills.sort((left, right) => (left.relDir < right.relDir ? -1 : left.relDir > right.relDir ? 1 : 0));
  return result;
}
