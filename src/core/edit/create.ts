import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { MetafabError } from "../../errors.js";
import type { ErrorProblem, Problem } from "../../errors.js";
import { pathExists, readdirTyped } from "../../util/fs.js";
import { isSingleLine } from "../../util/text.js";
import { discoverSkills } from "../factory/discovery.js";
import { parseFactoryYaml } from "../factory/factory-yaml.js";
import { supportsFeature } from "../factory/format.js";
import type { FactoryFormat } from "../factory/format.js";
import { FORMAT_2_RESERVED, RESERVED_CONTAINERS, skillFile } from "../factory/validate.js";
import { writeTextAtomically } from "./files.js";
import { normaliseCreatePath } from "./paths.js";
import { skillFileText, workflowFileText } from "./skill.js";

export interface CreateOptions {
  /** Write a `SKILL.md` even where a workflow file would be the default. */
  skill?: boolean;
}

export interface CreatePlan {
  root: string;
  factoryDir: string;
  relDir: string;
  name: string;
  /** Absolute path of the file to write: a `SKILL.md`, or a workflow file. */
  filePath: string;
  /** Repository-relative path of that file, as the command reports it. */
  file: string;
  /** Whether the file is a workflow file rather than a `SKILL.md`. */
  workflow: boolean;
}

function problem(file: string, message: string, fix: string): ErrorProblem {
  return {
    level: "error",
    file,
    message,
    fix,
  };
}

function createError(code: string, message: string, problems: Problem[]): MetafabError {
  return new MetafabError(message, { code, problems });
}

function isReservedContainerRelDir(relDir: string): boolean {
  return !relDir.includes("/") && (RESERVED_CONTAINERS as readonly string[]).includes(relDir);
}

/** The format `factory.yaml` declares; a factory without a valid one is format 1. */
async function factoryFormat(factoryDir: string): Promise<FactoryFormat> {
  let text: string;
  try {
    text = await readFile(path.join(factoryDir, "factory.yaml"), "utf8");
  } catch {
    return 1;
  }
  return parseFactoryYaml(text, ".factory/factory.yaml").yaml?.format ?? 1;
}

function factoryPath(relDir: string): string {
  return relDir === "" ? ".factory" : `.factory/${relDir}`;
}

async function hasFile(directory: string, name: string): Promise<boolean> {
  try {
    const entries = await readdirTyped(directory);
    return entries.some((entry) => entry.name === name && entry.isFile());
  } catch {
    // A directory that cannot be read holds no confirmable skill here. Discovery records it
    // as skipped, and the unreadable checks in planCreate refuse the create with a problem.
    return false;
  }
}

function hasSkillFile(directory: string): Promise<boolean> {
  return hasFile(directory, "SKILL.md");
}

async function hasChildSkill(directory: string, prefix = ""): Promise<string | undefined> {
  let entries;
  try {
    entries = await readdirTyped(directory);
  } catch {
    // Unreadable: discovery records the directory and the unreadable check refuses.
    return undefined;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const relDir = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    const childDir = path.join(directory, entry.name);
    if (await hasSkillFile(childDir)) return relDir;
    const nested = await hasChildSkill(childDir, relDir);
    if (nested !== undefined) return nested;
  }

  return undefined;
}

async function isExistingFile(target: string): Promise<boolean> {
  try {
    return !(await stat(target)).isDirectory();
  } catch {
    // Unreadable parents are reported by discovery, not as a file ancestor.
    return false;
  }
}

/**
 * Validates a create request without touching the filesystem. The command resolves the
 * description after this, so an invalid path is reported before a prompt.
 */
export async function planCreate(
  root: string,
  input: string,
  options: CreateOptions = {},
): Promise<CreatePlan> {
  const resolved = normaliseCreatePath(input);
  const factoryDir = path.join(root, ".factory");
  const target = path.join(factoryDir, ...resolved.segments);

  const first = resolved.segments[0];
  const format = await factoryFormat(factoryDir);
  // In format 3 a path of exactly `workflows/<name>` makes a workflow file, which
  // `build` never installs; `--skill` asks for the SKILL.md form instead.
  const workflowFile =
    options.skill !== true &&
    supportsFeature(format, "workflowFiles") &&
    resolved.segments.length === 2 &&
    first === "workflows";
  const workflowPath = `${target}.md`;
  const file = workflowFile
    ? `.factory/${resolved.relDir}.md`
    : `.factory/${resolved.relDir}/SKILL.md`;
  if (
    supportsFeature(format, "automations") &&
    first !== undefined &&
    (FORMAT_2_RESERVED as readonly string[]).includes(first)
  ) {
    const message = "automations/ holds automations, not skills";
    throw createError("create-reserved-path", message, [
      problem(
        ".factory/automations",
        message,
        "Create .factory/automations/<name>/automation.md by hand",
      ),
    ]);
  }

  if (resolved.segments.length === 1 && first !== undefined && isReservedContainerRelDir(first)) {
    const message = `The path "${input}" is a reserved directory and cannot be a skill.`;
    throw createError("create-reserved-path", message, [
      problem(`.factory/${first}`, message, `Create a skill inside it, such as ${first}/<name>`),
    ]);
  }

  for (let index = 1; index < resolved.segments.length; index += 1) {
    const ancestorSegments = resolved.segments.slice(0, index);
    const ancestorRelDir = ancestorSegments.join("/");
    const ancestorDir = path.join(factoryDir, ...ancestorSegments);
    if (await isExistingFile(ancestorDir)) {
      const message = `Cannot create .factory/${resolved.relDir}: .factory/${ancestorRelDir} is not a directory.`;
      throw createError("create-ancestor-not-directory", message, [
        problem(
          `.factory/${ancestorRelDir}`,
          message,
          "Move the file or choose a path below a directory",
        ),
      ]);
    }
    if (!isReservedContainerRelDir(ancestorRelDir) && (await hasSkillFile(ancestorDir))) {
      const message = `The path "${input}" is inside the skill "${ancestorRelDir}".`;
      throw createError("create-inside-skill", message, [
        problem(`.factory/${ancestorRelDir}/SKILL.md`, message, "Choose a path outside that skill directory"),
      ]);
    }
  }

  if (workflowFile) {
    // Any form of the name that already exists blocks the create: the file itself,
    // a `workflow.md` folder, or a `SKILL.md` workflow of the same name.
    if (await pathExists(workflowPath)) {
      const message = `A workflow already exists at ${file}.`;
      throw createError("create-target-exists", message, [
        problem(file, message, "Choose a different name or rename the existing workflow"),
      ]);
    }

    for (const existingName of ["workflow.md", "SKILL.md"]) {
      if (!(await hasFile(target, existingName))) continue;
      const existing = `.factory/${resolved.relDir}/${existingName}`;
      const message = `A workflow already exists at ${existing}.`;
      throw createError("create-target-exists", message, [
        problem(existing, message, "Choose a different name or rename the existing workflow"),
      ]);
    }
  } else {
    if (await isExistingFile(target)) {
      const message = `Cannot create .factory/${resolved.relDir}/SKILL.md: .factory/${resolved.relDir} is not a directory.`;
      throw createError("create-target-not-directory", message, [
        problem(`.factory/${resolved.relDir}`, message, "Move the file or choose another path"),
      ]);
    }

    if (await hasSkillFile(target)) {
      const message = `A skill already exists at .factory/${resolved.relDir}.`;
      throw createError("create-target-exists", message, [
        problem(file, message, "Choose a different path or rename the existing skill"),
      ]);
    }

    const nested = await hasChildSkill(target);
    if (nested !== undefined) {
      const message = `The path "${input}" would contain the skill "${nested}".`;
      throw createError("create-contains-skill", message, [
        problem(
          `.factory/${resolved.relDir}/${nested}/SKILL.md`,
          message,
          "Choose a path that does not contain an existing skill directory",
        ),
      ]);
    }
  }

  // Names are unique across skills and workflows. Discovery drops a workflow
  // file whose frontmatter does not parse, so its name is reserved here from the
  // paths on disk, whether or not they load.
  if (supportsFeature(format, "workflowFiles")) {
    const workflowDir = path.join(factoryDir, "workflows", resolved.name);
    const forms: [string, string][] = [
      [`.factory/workflows/${resolved.name}.md`, `${workflowDir}.md`],
      [`.factory/workflows/${resolved.name}/workflow.md`, path.join(workflowDir, "workflow.md")],
      [`.factory/workflows/${resolved.name}/SKILL.md`, path.join(workflowDir, "SKILL.md")],
    ];
    for (const [existing, existingPath] of forms) {
      if (!(await pathExists(existingPath))) continue;
      const message = `A workflow named "${resolved.name}" already exists at ${existing}.`;
      throw createError("create-duplicate-name", message, [
        problem(existing, message, "Choose another name or rename the existing workflow"),
      ]);
    }
  }

  const discovery = await discoverSkills(root, format);
  const clash = discovery.skills.find(
    (skill) => skill.name === resolved.name || skill.frontmatter.name === resolved.name,
  );
  if (clash !== undefined) {
    const message = `A skill named "${resolved.name}" already exists at ${skillFile(clash)}.`;
    throw createError("create-duplicate-name", message, [
      problem(file, message, "Choose another name or rename the existing skill"),
    ]);
  }

  // Names are unique across skills and workflows, so a workflow file elsewhere
  // blocks the name just as a skill directory does.
  const workflowClash = discovery.workflows.find((workflow) => workflow.name === resolved.name);
  if (workflowClash !== undefined) {
    const message = `A workflow named "${resolved.name}" already exists at ${workflowClash.file}.`;
    throw createError("create-duplicate-name", message, [
      problem(workflowClash.file, message, "Choose another name or rename the existing workflow"),
    ]);
  }

  const unreadableName = discovery.skipped.find(
    (relDir) => (relDir.split("/").pop() ?? "") === resolved.name,
  );
  if (unreadableName !== undefined) {
    const message = `${factoryPath(unreadableName)} may hold a skill named "${resolved.name}", but it cannot be read`;
    throw createError("create-duplicate-name", message, [
      problem(factoryPath(unreadableName), message, "Make it readable or fix its SKILL.md, then try again"),
    ]);
  }

  // A directory below the target that cannot be read may hold the skill directory that makes
  // the new skill nested (rule 3), so refuse instead of writing a path the loader rejects.
  const unreadableChild = workflowFile
    ? undefined
    : discovery.skipped.find((relDir) => relDir.startsWith(`${resolved.relDir}/`));
  if (unreadableChild !== undefined) {
    const message = `Cannot create .factory/${resolved.relDir}/SKILL.md: ${factoryPath(unreadableChild)} cannot be read.`;
    throw createError("create-path-unreadable", message, [
      problem(
        factoryPath(unreadableChild),
        message,
        "Make it readable or fix its SKILL.md, then try again",
      ),
    ]);
  }

  // `.factory`, or a directory on the way to the target, cannot be read: nothing below it is
  // confirmable, so no name or child skill check above could see what the create would join.
  const unreadablePath = discovery.skipped.find(
    (relDir) =>
      relDir === "" || resolved.relDir === relDir || resolved.relDir.startsWith(`${relDir}/`),
  );
  if (unreadablePath !== undefined) {
    const message = `${factoryPath(unreadablePath)} cannot be read`;
    throw createError("create-path-unreadable", message, [
      problem(factoryPath(unreadablePath), message, "Make it readable or fix its SKILL.md, then try again"),
    ]);
  }

  return {
    root,
    factoryDir,
    relDir: resolved.relDir,
    name: resolved.name,
    filePath: workflowFile ? workflowPath : path.join(target, "SKILL.md"),
    file,
    workflow: workflowFile,
  };
}

/** Returns the description trimmed, or throws when it cannot be written to frontmatter. */
export function validateDescription(description: string, file = "description"): string {
  const trimmed = description.trim();

  if (trimmed === "") {
    const message = "A description is required.";
    throw createError("create-description-invalid", message, [
      problem(file, message, "Pass --description or enter one at the prompt"),
    ]);
  }

  if (!isSingleLine(description)) {
    const message = "The description must be a single line.";
    throw createError("create-description-invalid", message, [
      problem(file, message, "Write the description on one line"),
    ]);
  }

  return trimmed;
}

export async function writeCreatedFile(plan: CreatePlan, description: string): Promise<void> {
  const valid = validateDescription(description);
  const text = plan.workflow
    ? workflowFileText(plan.name, valid)
    : skillFileText(plan.name, valid);
  await writeTextAtomically(plan.filePath, text);
}

/** Plans, validates and writes a new skill or, in format 3, a workflow file. */
export async function createSkill(
  root: string,
  input: string,
  description: string,
  options: CreateOptions = {},
): Promise<CreatePlan> {
  const plan = await planCreate(root, input, options);
  await writeCreatedFile(plan, description);
  return plan;
}
