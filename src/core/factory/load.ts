import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { Problem } from "../../errors.js";
import { normalizeProblemPath, readdirTyped } from "../../util/fs.js";
import { toLF } from "../../util/text.js";
import { loadAutomations } from "../automations/load.js";
import { environmentProblems } from "../env/validate.js";
import { discoverSkills } from "./discovery.js";
import { parseFactoryYaml } from "./factory-yaml.js";
import { FORMAT_FEATURES, supportsFeature } from "./format.js";
import { descriptionLine } from "./lines.js";
import { requirementTemplateProblems } from "./requires.js";
import type { Factory, FactoryEntry, Skill, Workflow } from "./types.js";
import { rule8PipelineWorkflows, skillFile, validateFactory } from "./validate.js";

interface ReadTextResult {
  text?: string;
  problem?: Problem;
}

function isAbsentError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

async function readTextFile(target: string, file: string): Promise<ReadTextResult> {
  try {
    const info = await stat(target);
    if (!info.isFile()) {
      return {
        problem: {
          level: "error",
          file,
          line: 1,
          message: `${file} is not a regular file`,
          fix: "Replace it with a regular file",
        },
      };
    }
    return { text: await readFile(target, "utf8") };
  } catch (error) {
    if (isAbsentError(error)) return {};
    return {
      problem: {
        level: "error",
        file,
        line: 1,
        message: `Cannot read file ${file}`,
        fix: "Check its permissions or restore the file",
      },
    };
  }
}

export async function loadFactory(root: string): Promise<Factory> {
  const absoluteRoot = path.resolve(root);
  const dir = path.join(absoluteRoot, ".factory");
  const topLevel = await topLevelEntries(dir);
  const factory: Factory = {
    root: absoluteRoot,
    dir,
    skills: [],
    workflows: [],
    topLevel,
    problems: [],
  };

  // `factory.yaml` is read first because its format decides whether discovery
  // skips `automations/`. Its problems are reported below in the order this
  // function has always used.
  const factoryFile = normalizeProblemPath(path.join(dir, "factory.yaml"), absoluteRoot);
  const factoryYamlText = await readTextFile(path.join(dir, "factory.yaml"), factoryFile);
  const parsedYaml =
    factoryYamlText.text === undefined
      ? undefined
      : parseFactoryYaml(factoryYamlText.text, factoryFile);
  const format = parsedYaml?.yaml?.format ?? 1;

  const discovery = await discoverSkills(absoluteRoot, format);
  factory.skills = discovery.skills;
  factory.workflows = mergeWorkflows(discovery.skills, discovery.workflows);
  factory.problems.push(...discovery.problems);
  for (const ignored of discovery.ignoredWorkflowFiles) {
    factory.problems.push({
      level: "warning",
      file: ignored.file,
      line: 1,
      message: `${ignored.file} is a workflow file, which needs format: ${FORMAT_FEATURES.workflowFiles}`,
      fix: `Set format: ${FORMAT_FEATURES.workflowFiles} in .factory/factory.yaml, or rename it to .factory/workflows/${ignored.name}/SKILL.md`,
    });
  }

  const agentsFile = normalizeProblemPath(path.join(dir, "AGENTS.md"), absoluteRoot);
  const agentsMd = await readTextFile(path.join(dir, "AGENTS.md"), agentsFile);
  if (agentsMd.problem !== undefined) factory.problems.push(agentsMd.problem);
  if (agentsMd.text !== undefined) factory.agentsMd = toLF(agentsMd.text);

  if (factoryYamlText.problem !== undefined) factory.problems.push(factoryYamlText.problem);
  if (parsedYaml !== undefined) {
    if (parsedYaml.yaml !== undefined) factory.factoryYaml = parsedYaml.yaml;
    factory.problems.push(...parsedYaml.problems);
    if (parsedYaml.yaml === undefined && parsedYaml.pipeline !== undefined) {
      factory.problems.push(
        ...rule8PipelineWorkflows(parsedYaml.pipeline, factory.workflows, factory.skills),
      );
    }
    if (parsedYaml.requires !== undefined) {
      factory.problems.push(
        ...(await requirementTemplateProblems(factory, parsedYaml.requires, factoryFile)),
      );
    }
  }

  factory.problems.push(...validateFactory(factory));

  if (supportsFeature(format, "automations")) {
    factory.automations = await loadAutomations(dir, factory);
    factory.problems.push(...factory.automations.problems);
  } else if (await hasAutomations(dir)) {
    factory.problems.push({
      level: "warning",
      file: ".factory/automations",
      line: 1,
      message: `.factory/automations/ needs format: ${FORMAT_FEATURES.automations}`,
      fix: `Set format: ${FORMAT_FEATURES.automations} in .factory/factory.yaml`,
    });
  }

  factory.problems.push(...(await environmentProblems(factory)));
  return factory;
}

/**
 * The non-dot entries directly in `.factory/`, sorted by name: what the root
 * block's layout tree shows. A missing or unreadable `.factory/` is discovery's
 * problem to report, so it gives no entries here.
 */
async function topLevelEntries(factoryDir: string): Promise<FactoryEntry[]> {
  try {
    const entries = await readdirTyped(factoryDir);
    return entries
      .filter((entry) => !entry.name.startsWith("."))
      .map((entry) => ({ name: entry.name, directory: entry.isDirectory() }))
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  } catch {
    return [];
  }
}

/** True when `.factory/automations/` holds anything but dot entries. */
async function hasAutomations(factoryDir: string): Promise<boolean> {
  try {
    const entries = await readdirTyped(path.join(factoryDir, "automations"));
    return entries.some((entry) => !entry.name.startsWith("."));
  } catch {
    // An unreadable directory is discovery's error to report.
    return false;
  }
}

export function findSkill(factory: Factory, name: string): Skill | undefined {
  return factory.skills.find((skill) => skill.name === name);
}

/**
 * Combines the discovered workflow files with the workflow skills. A folder
 * that holds both `workflow.md` and `SKILL.md` is one workflow: `workflow.md`
 * is the file an agent reads, and the skill installs beside it. They pair by
 * folder, so a skill in another folder, such as `workflows/group/x/SKILL.md`
 * beside `workflows/x/workflow.md`, stays a second workflow named `x`, which
 * rule 4 reports.
 */
function mergeWorkflows(skills: readonly Skill[], discovered: readonly Workflow[]): Workflow[] {
  // Only `workflow.md` is one half of a pair, and only with the `SKILL.md` in
  // its own folder: the two share a directory, which is also the workflow's name.
  const folderFiles = new Map<string, Workflow>();
  for (const workflow of discovered) {
    if (path.posix.basename(workflow.file) === "workflow.md") {
      folderFiles.set(path.posix.dirname(workflow.file), workflow);
    }
  }

  const paired = new Set<Workflow>();
  const workflows: Workflow[] = [];

  for (const skill of skills) {
    if (!skill.isWorkflow) continue;
    const match = folderFiles.get(`.factory/${skill.relDir}`);
    if (match !== undefined) {
      paired.add(match);
      workflows.push({ ...match, skill });
      continue;
    }

    const description = skill.frontmatter.description;
    workflows.push({
      name: skill.name,
      file: skillFile(skill),
      skill,
      ...(typeof description === "string"
        ? { description, descriptionLine: descriptionLine(skill) }
        : {}),
    });
  }

  for (const workflow of discovered) {
    if (!paired.has(workflow)) workflows.push(workflow);
  }

  workflows.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  return workflows;
}

export function workflows(factory: Factory): Workflow[] {
  return factory.workflows;
}
