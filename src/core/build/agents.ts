import type { EnvVariable } from "../env/types.js";
import { supportsFeature } from "../factory/format.js";
import type { Factory, PipelineEntry } from "../factory/types.js";
import { generatedComment } from "./skill.js";

export const AGENTS_MARKERS = {
  start: "<!-- factory:start -->",
  end: "<!-- factory:end -->",
};

export const CLAUDE_MARKERS = {
  start: "<!-- factory:start -->",
  end: "<!-- factory:end -->",
};

export const GITIGNORE_MARKERS = {
  start: "# metafab:start",
  end: "# metafab:end",
};

export const AGENTS_BLOCK_LINE_LIMIT = 300;

export const PIPELINE_INTRO =
  "Work moves through these workflows in order. When one ends, suggest the next.";

export const WORKFLOWS_INTRO = "This repository's process lives in `.factory/`:";

export const WORKFLOWS_SENTENCE =
  "When a request matches a workflow, read its file and follow it. A workflow that is also installed as a skill can be loaded as that skill.";

const DIRECTIVES_SENTENCE =
  "Workflow files are read as written, so apply their directives yourself:";

const ENVIRONMENT_RULE =
  "Your environment is one value of each variable below. Work out the one value for this run from the labels. If no label settles it, run `metafab env`; if that still leaves more than one value, ask the person which applies before you follow the workflow. Never pick a case at random.";

const DIRECTIVE_RULES = [
  "- `<!-- factory:import <path> -->`: read that file, with `<path>` relative to the file the line is in, and apply these rules inside it too.",
  "- `<!-- factory:when <condition> -->` ... `endwhen`: keep the text only when the condition holds for your environment.",
  "- `<!-- factory:switch env.<name> -->`: keep the one `case` that lists your value, or `default` when no `case` lists it; skip the rest.",
];

/** One line of the `.factory/` layout tree. */
interface LayoutRow {
  name: string;
  comment?: string;
}

/** The `.factory/` directories the layout tree names, in the order it lists them. */
const LAYOUT_DIRECTORIES: readonly LayoutRow[] = [
  { name: "workflows", comment: "how work moves: read the one that matches the request" },
  { name: "skills", comment: "reusable knowledge, installed as agent skills" },
  { name: "partials", comment: "text that other files import" },
  { name: "templates", comment: "document templates" },
  { name: "scripts", comment: "scripts the workflows run" },
  { name: "automations", comment: "work that runs on its own" },
  { name: "docs" },
];

function stopSentence(stop: string): string {
  return /[.!?]$/.test(stop) ? stop : `${stop}.`;
}

export function renderPipelineEntry(entry: PipelineEntry, index: number): string {
  const line = `${index + 1}. \`${entry.workflow}\``;
  if (entry.stop === undefined) return line;
  return `${line}. Then stop: ${stopSentence(entry.stop)}`;
}

/**
 * The entries the layout tree shows: the two files an agent reads first, then
 * the known directories in their fixed order, then any other directory by name.
 * A file other than those two, such as `metafab.yaml`, is not shown.
 */
function layoutRows(factory: Factory): LayoutRow[] {
  const known = LAYOUT_DIRECTORIES.filter(
    (directory) =>
      directory.name !== "automations" ||
      supportsFeature(factory.factoryYaml?.format, "automations"),
  );
  const knownNames = new Set(known.map((directory) => directory.name));
  const entries = new Map(factory.topLevel.map((entry) => [entry.name, entry]));

  const rows: LayoutRow[] = [];
  if (entries.has("AGENTS.md")) {
    rows.push({ name: "AGENTS.md", comment: "standing instructions, above" });
  }
  if (entries.has("factory.yaml")) {
    rows.push({ name: "factory.yaml", comment: "the pipeline, below" });
  }
  for (const directory of known) {
    if (entries.get(directory.name)?.directory !== true) continue;
    rows.push({ name: `${directory.name}/`, comment: directory.comment });
  }
  for (const entry of factory.topLevel) {
    if (!entry.directory || knownNames.has(entry.name)) continue;
    rows.push({ name: `${entry.name}/` });
  }
  return rows;
}

/** The layout as a text tree, every comment in one column. */
function renderLayout(rows: readonly LayoutRow[]): string[] {
  const width = rows.reduce(
    (widest, row) => (row.comment === undefined ? widest : Math.max(widest, row.name.length)),
    0,
  );

  return [
    ".factory/",
    ...rows.map((row) =>
      row.comment === undefined ? `  ${row.name}` : `  ${row.name.padEnd(width + 3)}${row.comment}`,
    ),
  ];
}

/** One variable line: its values with their labels, then its default. */
function variableLine(variable: EnvVariable): string {
  const values = variable.values
    .map((value) => `\`${value.name}\` (${value.label})`)
    .join(", ");
  const fallback =
    variable.default === undefined ? "" : ` (default: ${variable.default.join(", ")})`;
  return `  - \`${variable.name}\`: ${values}${fallback}`;
}

/** Workflow rows: the pipeline in its order, then the rest by name. */
function workflowRows(factory: Factory): string[] {
  const order = new Map<string, number>();
  for (const [index, entry] of (factory.factoryYaml?.pipeline ?? []).entries()) {
    if (!order.has(entry.workflow)) order.set(entry.workflow, index);
  }

  const sorted = [...factory.workflows].sort((left, right) => {
    const leftIndex = order.get(left.name);
    const rightIndex = order.get(right.name);
    if (leftIndex !== undefined && rightIndex !== undefined) return leftIndex - rightIndex;
    if (leftIndex !== undefined) return -1;
    if (rightIndex !== undefined) return 1;
    return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
  });

  return sorted.map(
    (workflow) =>
      `| \`${workflow.name}\` | \`${workflow.file}\` | ${(workflow.description ?? "").replace(/\|/g, "\\|")} |`,
  );
}

/**
 * The Workflows section: the `.factory/` layout, how to read a workflow file,
 * and one row per workflow. It depends on the factory only, never on the
 * environment selection, like the rest of the block.
 */
export function renderWorkflowsSection(factory: Factory): string[] {
  const yaml = factory.factoryYaml;
  const lines = [
    "## Workflows",
    "",
    WORKFLOWS_INTRO,
    "",
    "```text",
    ...renderLayout(layoutRows(factory)),
    "```",
    "",
    WORKFLOWS_SENTENCE,
  ];

  if (supportsFeature(yaml?.format, "directives")) {
    lines.push("", DIRECTIVES_SENTENCE, "");
    const variables = yaml?.env ?? [];
    if (variables.length > 0) {
      lines.push(`- ${ENVIRONMENT_RULE}`);
      for (const variable of variables) lines.push(variableLine(variable));
    }
    lines.push(...DIRECTIVE_RULES);
  }

  lines.push(
    "",
    "| Workflow | File | When to use it |",
    "| --- | --- | --- |",
    ...workflowRows(factory),
  );
  return lines;
}

/** The `agents-md` settings the block honours. */
export interface AgentsBlockOptions {
  /** False when `agents-md.workflows` is false: the block has no Workflows section. */
  workflows: boolean;
}

const DEFAULT_BLOCK_OPTIONS: AgentsBlockOptions = { workflows: true };

/**
 * The text between the factory markers in the root AGENTS.md. `standing` is the
 * rendered `.factory/AGENTS.md`; without it the source text is used as written.
 */
export function renderAgentsBlockBody(
  factory: Factory,
  standing?: string,
  options: AgentsBlockOptions = DEFAULT_BLOCK_OPTIONS,
): string {
  const lines: string[] = [generatedComment(".factory"), ""];

  const text = (standing ?? factory.agentsMd ?? "").trim();
  if (text !== "") lines.push(...text.split("\n"), "");

  if (options.workflows && factory.workflows.length > 0) {
    lines.push(...renderWorkflowsSection(factory), "");
  }

  const pipeline = factory.factoryYaml?.pipeline ?? [];
  if (pipeline.length > 0) {
    lines.push("## Pipeline", "", PIPELINE_INTRO, "");
    for (const [index, entry] of pipeline.entries()) {
      lines.push(renderPipelineEntry(entry, index));
    }
    lines.push("");
  }

  lines.push(
    "## Factory source",
    "",
    "This repository stores its factory in `.factory/`. Edit that directory and run `metafab build`.",
    "Do not edit installed copies in `.claude/` or `.agents/`.",
  );

  return lines.join("\n");
}

/** The full root AGENTS.md block, markers included. */
export function renderAgentsBlock(
  factory: Factory,
  standing?: string,
  options: AgentsBlockOptions = DEFAULT_BLOCK_OPTIONS,
): string {
  return [
    AGENTS_MARKERS.start,
    ...renderAgentsBlockBody(factory, standing, options).split("\n"),
    AGENTS_MARKERS.end,
  ].join("\n");
}

export function agentsBlockLineCount(
  factory: Factory,
  standing?: string,
  options: AgentsBlockOptions = DEFAULT_BLOCK_OPTIONS,
): number {
  return renderAgentsBlock(factory, standing, options).split("\n").length;
}

export function claudeBlockBody(): string {
  return "@AGENTS.md";
}

export function gitignoreBlockBody(agents: readonly string[]): string[] {
  const lines: string[] = [];
  if (agents.includes("claude")) lines.push(".claude/skills/");
  if (agents.some((target) => target !== "claude")) lines.push(".agents/skills/");
  return lines;
}
