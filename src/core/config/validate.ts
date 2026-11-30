import { statSync } from "node:fs";
import path from "node:path";
import semver from "semver";
import validateNpmPackageName from "validate-npm-package-name";
import { isAlias, isMap, isScalar, isSeq } from "yaml";
import type { Document, Node, Pair, Scalar, YAMLMap, YAMLSeq } from "yaml";
import type { Problem } from "../../errors.js";
import { didYouMean } from "../../util/suggest.js";
import {
  fileUrlAuthority,
  importSourceForGitUrl,
  isScpGit,
  parseSource,
  sourceWithoutCredentials,
} from "../sources/parse.js";
import { classifySource, sourceProblem } from "./source.js";
import { TARGETS } from "./types.js";

export const TOP_LEVEL_KEYS = [
  "agents",
  "metafab-skill",
  "git-hooks",
  "agents-md",
  "publish",
  "upstream",
] as const;
export const PUBLISH_KEYS = [
  "name",
  "git",
  "branch",
  "version",
  "description",
  "license",
  "access",
  "readme",
  "keywords",
  "exclude",
] as const;
export const UPSTREAM_KEYS = ["source", "requested", "version", "commit"] as const;
export const AGENTS_MD_KEYS = ["workflows"] as const;

const TOP_LEVEL = new Set<string>(TOP_LEVEL_KEYS);
const PUBLISH = new Set<string>(PUBLISH_KEYS);
const UPSTREAM = new Set<string>(UPSTREAM_KEYS);
const AGENTS_MD = new Set<string>(AGENTS_MD_KEYS);
const TARGET_SET = new Set<string>(TARGETS);

/** The fix for an `agents` value that is not `all` or a list of target names. */
const AGENTS_FIX = `Use agents: all or a list of: ${TARGETS.join(", ")}`;

const GIT_URL =
  /^(?:git@[^\s:]+:[^\s]+|(?:git\+)?ssh:\/\/[^\s]+|(?:git\+)?https:\/\/[^\s]+|(?:git\+)?file:\/\/[^\s]+)$/i;

const FILE_URL = /^(?:git\+)?file:\/\//i;

/**
 * True when a `file:` URL names a host after `//`. Git ignores that host and
 * reads the path, so `publish` would succeed, but `parseGitFileUrl` refuses the
 * source and the generated README would name an `import` that fails. A
 * `file://` with nothing after it has no path rather than a host.
 */
function fileUrlNamesHost(value: string): boolean {
  const match = FILE_URL.exec(value);
  if (match === null) return false;
  return fileUrlAuthority(value.slice(match[0].length)) === "host";
}

const HTTPS_URL = /^(?:git\+)?https:\/\//i;

/**
 * The rule 7 problem for a `#` that no `import` line can name, or undefined.
 * Git's HTTP transport drops everything after a literal `#`, so the push would
 * go to a different repository; an scp URL has nowhere to write `%23`, because
 * Git sends its path literally and a source reads the `#` as the ref. An
 * `ssh://` URL is fine: Git decodes `%23` there, so the README encodes it.
 */
function publishGitHashProblem(value: string): { message: string; fix: string } | undefined {
  const https = HTTPS_URL.exec(value);
  if (https !== null && value.slice(https[0].length).includes("#")) {
    return {
      message: `"publish.git" has a # in an https:// URL.`,
      fix: "Write the # as %23, such as https://example.com/my%23fab.git: Git over HTTPS drops everything after a #.",
    };
  }
  if (isScpGit(value) && value.includes("#")) {
    return {
      message: `"publish.git" has a # in a git@host:path URL, which an import source cannot name.`,
      fix: "Use an ssh:// URL with # written as %23, such as ssh://git@example.com/~/my%23fab.git.",
    };
  }
  return undefined;
}

/**
 * True when `publish.git` is a URL Git takes and the import line the generated
 * README derives from it is one `import` accepts. The second half is the
 * `file:` authority rule `parseGitFileUrl` applies: Git ignores the host of a
 * `file://host/…` URL and reads the path, so `publish` would succeed while the
 * published README named an `import` that fails. Parse the same source the
 * README names, with the same code, instead of repeating the rule here.
 */
function isGitUrl(value: string, cwd: string): boolean {
  if (!GIT_URL.test(value)) return false;
  try {
    parseSource(importSourceForGitUrl(sourceWithoutCredentials(value)), { cwd });
    return true;
  } catch {
    return false;
  }
}

export interface ValidateDocumentOptions {
  file?: string;
  repositoryRoot?: string;
  lineOf?: (node: Node | null | undefined) => number | undefined;
}

type Report = {
  (level: "error", message: string, node: Node | null | undefined, fix: string): void;
  (level: "warning", message: string, node: Node | null | undefined, fix?: string): void;
};

function mapEntries(map: YAMLMap): Map<string, Pair> {
  const entries = new Map<string, Pair>();
  for (const pair of map.items) {
    if (!isScalar(pair.key)) continue;
    const key = pair.key.value;
    if (typeof key === "string") entries.set(key, pair);
  }
  return entries;
}

function pairNode(pair: Pair | null | undefined): Node | null | undefined {
  if (pair === null || pair === undefined) return undefined;
  if (isScalar(pair.key)) return pair.key;
  return pair.value as Node | null | undefined;
}

function resolvedNode(node: unknown, doc: Document): Node | null | undefined {
  let current = node as Node | null | undefined;
  const seen = new Set<Node>();

  while (isAlias(current)) {
    if (seen.has(current)) return undefined;
    seen.add(current);
    current = current.resolve(doc);
  }

  return current;
}

function isStringNode(node: unknown): node is Scalar<string> {
  return isScalar(node) && typeof node.value === "string";
}

function isStringSequence(node: unknown): node is YAMLSeq {
  return isSeq(node);
}

function stringNodeValue(node: unknown): string | undefined {
  return isStringNode(node) ? node.value : undefined;
}

function reportUnknownKey(
  report: Report,
  pair: Pair,
  scope: string | undefined,
  candidates: readonly string[],
): void {
  const key = isScalar(pair.key) ? String(pair.key.value) : "";
  const where = scope === undefined ? "" : ` in "${scope}"`;
  const suggestion = key === "" ? undefined : didYouMean(key, candidates);
  report(
    "error",
    `Unknown key "${key}"${where}.${suggestion === undefined ? "" : ` ${suggestion}`}`,
    pairNode(pair),
    suggestion ?? `Remove "${key}"${where}`,
  );
}

function validateStringKeys(
  report: Report,
  entries: Map<string, Pair>,
  scope: string,
  keys: readonly string[],
  doc: Document,
): void {
  for (const key of keys) {
    const pair = entries.get(key);
    if (pair === undefined) continue;
    if (!isStringNode(resolvedNode(pair.value, doc))) {
      report(
        "error",
        `"${scope}.${key}" must be a string.`,
        pairNode(pair),
        `Write "${scope}.${key}" as a string`,
      );
    }
  }
}

function validateStringList(
  report: Report,
  entries: Map<string, Pair>,
  scope: string,
  key: string,
  doc: Document,
): void {
  const pair = entries.get(key);
  if (pair === undefined) return;

  const value = resolvedNode(pair.value, doc);
  if (!isStringSequence(value)) {
    report(
      "error",
      `"${scope}.${key}" must be a list of strings.`,
      pairNode(pair),
      `Write "${scope}.${key}" as a list of strings`,
    );
    return;
  }

  for (const item of value.items) {
    if (!isStringNode(resolvedNode(item, doc))) {
      report(
        "error",
        `"${scope}.${key}" must be a list of strings.`,
        isScalar(item) ? item : pairNode(pair),
        `Write "${scope}.${key}" as a list of strings`,
      );
    }
  }
}

function validateAgents(report: Report, entries: Map<string, Pair>, doc: Document): void {
  const pair = entries.get("agents");
  if (pair === undefined) return;

  const value = resolvedNode(pair.value, doc);
  if (isScalar(value) && value.value === "all") return;

  if (!isSeq(value)) {
    report("error", `"agents" must be a list of targets or "all".`, pairNode(pair), AGENTS_FIX);
    return;
  }

  const seen = new Set<string>();
  for (const item of value.items) {
    const node = resolvedNode(item, doc);
    if (!isStringNode(node)) {
      report(
        "error",
        `"agents" must contain only target names.`,
        isScalar(node) ? node : pairNode(pair),
        AGENTS_FIX,
      );
      continue;
    }

    if (!TARGET_SET.has(node.value)) {
      const suggestion = didYouMean(node.value, TARGETS);
      report(
        "error",
        `Unknown target "${node.value}" in "agents".${suggestion === undefined ? "" : ` ${suggestion}`}`,
        node,
        suggestion ?? AGENTS_FIX,
      );
      continue;
    }

    if (seen.has(node.value)) {
      report("warning", `Duplicate target "${node.value}" in "agents".`, node, "Remove the duplicate.");
      continue;
    }
    seen.add(node.value);
  }
}

function validateMetafabSkill(report: Report, entries: Map<string, Pair>, doc: Document): void {
  const pair = entries.get("metafab-skill");
  if (pair === undefined) return;

  const value = resolvedNode(pair.value, doc);
  if (!isScalar(value) || typeof value.value !== "boolean") {
    report(
      "error",
      `"metafab-skill" must be a boolean.`,
      pairNode(pair),
      `Set "metafab-skill" to true or false`,
    );
  }
}

function validateGitHooks(report: Report, entries: Map<string, Pair>, doc: Document): void {
  const pair = entries.get("git-hooks");
  if (pair === undefined) return;

  const value = resolvedNode(pair.value, doc);
  if (!isScalar(value) || typeof value.value !== "boolean") {
    report("error", `"git-hooks" must be a boolean.`, pairNode(pair), `Set "git-hooks" to true or false`);
  }
}

function validateAgentsMd(report: Report, map: YAMLMap, doc: Document): void {
  const entries = mapEntries(map);

  for (const pair of map.items) {
    const key = isScalar(pair.key) ? pair.key.value : undefined;
    if (typeof key !== "string" || !AGENTS_MD.has(key)) {
      reportUnknownKey(report, pair, "agents-md", AGENTS_MD_KEYS);
    }
  }

  const workflows = entries.get("workflows");
  if (workflows === undefined) return;

  const value = resolvedNode(workflows.value, doc);
  if (!isScalar(value) || typeof value.value !== "boolean") {
    report(
      "error",
      `"agents-md.workflows" must be a boolean.`,
      pairNode(workflows),
      `Set "agents-md.workflows" to true or false`,
    );
  }
}

function validatePublish(
  report: Report,
  map: YAMLMap,
  anchor: Node | null | undefined,
  repositoryRoot: string | undefined,
  doc: Document,
): void {
  const entries = mapEntries(map);

  for (const pair of map.items) {
    const key = isScalar(pair.key) ? pair.key.value : undefined;
    if (typeof key !== "string" || !PUBLISH.has(key)) {
      reportUnknownKey(report, pair, "publish", PUBLISH_KEYS);
    }
  }

  validateStringKeys(
    report,
    entries,
    "publish",
    ["name", "git", "branch", "version", "description", "license", "readme"],
    doc,
  );

  const access = entries.get("access");
  if (access !== undefined) {
    const value = resolvedNode(access.value, doc);
    if (!isScalar(value) || (value.value !== "public" && value.value !== "restricted")) {
      report(
        "error",
        `"publish.access" must be "public" or "restricted".`,
        pairNode(access),
        `Set "publish.access" to public or restricted`,
      );
    }
  }

  validateStringList(report, entries, "publish", "keywords", doc);
  validateStringList(report, entries, "publish", "exclude", doc);

  if (!entries.has("version")) {
    report("error", `"publish" requires "version".`, anchor, `Add "version" to "publish".`);
  }

  if (!entries.has("name") && !entries.has("git")) {
    report("error", `"publish" requires "name" or "git".`, anchor, `Add "name" or "git" to "publish".`);
  }

  const name = entries.get("name");
  const nameText = name === undefined ? undefined : stringNodeValue(resolvedNode(name.value, doc));
  if (nameText !== undefined) {
    const result = validateNpmPackageName(nameText);
    if (!result.validForNewPackages) {
      const reason = result.errors?.[0] ?? result.warnings?.[0] ?? "invalid name";
      report(
        "error",
        `"publish.name" is not a valid npm package name: ${reason}.`,
        pairNode(name),
        "Use a valid npm package name, such as @scope/fab-name",
      );
    }
  }

  const git = entries.get("git");
  const gitText = git === undefined ? undefined : stringNodeValue(resolvedNode(git.value, doc));
  if (gitText !== undefined) {
    const hashProblem = publishGitHashProblem(gitText);
    if (hashProblem !== undefined) {
      report("error", hashProblem.message, pairNode(git), hashProblem.fix);
    } else if (!isGitUrl(gitText, repositoryRoot ?? process.cwd())) {
      if (fileUrlNamesHost(gitText)) {
        report(
          "error",
          `"publish.git" names a host in a file URL.`,
          pairNode(git),
          `Write the path with three slashes, such as file:///srv/fabs/fab.git.`,
        );
      } else {
        report(
          "error",
          `"publish.git" is not a Git URL.`,
          pairNode(git),
          `Use git@host:path, ssh://, git+ssh://, https://, git+https://, file:// or git+file://.`,
        );
      }
    }
  }

  const branch = entries.get("branch");
  if (branch !== undefined && !entries.has("git")) {
    report(
      "error",
      `"publish.branch" requires "publish.git".`,
      pairNode(branch),
      `Add "git" to "publish" or remove "branch".`,
    );
  }

  const version = entries.get("version");
  const versionText = version === undefined ? undefined : stringNodeValue(resolvedNode(version.value, doc));
  if (versionText !== undefined && semver.valid(versionText) === null) {
    report(
      "error",
      `"publish.version" is not a semantic version: "${versionText}".`,
      pairNode(version),
      "Use a semantic version, such as 1.0.0",
    );
  }

  const readme = entries.get("readme");
  const readmeText = readme === undefined ? undefined : stringNodeValue(resolvedNode(readme.value, doc));
  if (readme !== undefined && readmeText !== undefined && repositoryRoot !== undefined) {
    const resolved = path.isAbsolute(readmeText)
      ? readmeText
      : path.join(repositoryRoot, readmeText);
    if (!isFile(resolved)) {
      report(
        "error",
        `"publish.readme" file not found: ${readmeText}.`,
        pairNode(readme),
        `Create ${readmeText} or change "publish.readme"`,
      );
    }
  }
}

function isFile(target: string): boolean {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

function hasNonEmptyString(entries: Map<string, Pair>, key: string, doc: Document): boolean {
  const pair = entries.get(key);
  if (pair === undefined) return false;

  const value = resolvedNode(pair.value, doc);
  if (!isStringNode(value)) return true;
  return value.value.trim() !== "";
}

function validateUpstream(
  report: Report,
  map: YAMLMap,
  anchor: Node | null | undefined,
  repositoryRoot: string | undefined,
  doc: Document,
): void {
  const entries = mapEntries(map);

  for (const pair of map.items) {
    const key = isScalar(pair.key) ? pair.key.value : undefined;
    if (typeof key !== "string" || !UPSTREAM.has(key)) {
      reportUnknownKey(report, pair, "upstream", UPSTREAM_KEYS);
    }
  }

  validateStringKeys(report, entries, "upstream", ["source", "requested", "version", "commit"], doc);

  const source = entries.get("source");
  if (source === undefined) {
    report("error", `"upstream" requires "source".`, anchor, `Add "source" to "upstream".`);
    return;
  }

  const sourceText = stringNodeValue(resolvedNode(source.value, doc));
  if (sourceText === undefined) return;

  if (sourceText.trim() === "") {
    report("error", `"upstream" requires "source".`, anchor, `Add "source" to "upstream".`);
    return;
  }

  // A source `import` refuses is reported with `import`'s own message and fix,
  // and the version and commit rules are skipped: `update`, `diff` and `detach`
  // re-parse the source and fail on it anyway, so a missing version or commit
  // would only hide the real problem.
  const problem = sourceProblem(sourceText, repositoryRoot ?? process.cwd());
  if (problem !== undefined) {
    report("error", problem.message, pairNode(source), problem.fix);
    return;
  }

  switch (classifySource(sourceText)) {
    case "npm":
      if (!hasNonEmptyString(entries, "version", doc)) {
        report("error", `"upstream" npm source requires "version".`, anchor, `Add "version" to "upstream".`);
      }
      break;
    case "git":
      if (!hasNonEmptyString(entries, "commit", doc)) {
        report("error", `"upstream" Git source requires "commit".`, anchor, `Add "commit" to "upstream".`);
      }
      break;
    case "unversioned":
      break;
  }
}

export function validateDocument(doc: Document, options: ValidateDocumentOptions = {}): Problem[] {
  const file = options.file ?? ".factory/metafab.yaml";
  const lineOf = options.lineOf ?? (() => undefined);
  const problems: Problem[] = [];

  const report: Report = (
    level: "error" | "warning",
    message: string,
    node: Node | null | undefined,
    fix?: string,
  ) => {
    const line = lineOf(node);
    const base = { file, ...(line === undefined ? {} : { line }), message };
    if (level === "warning") {
      problems.push({ level, ...base, ...(fix === undefined ? {} : { fix }) });
      return;
    }
    // The overloads require a fix for an error, so the cast only tells the
    // compiler what every caller already guarantees.
    problems.push({ level, ...base, fix: fix as string });
  };

  const contents = doc.contents;
  if (contents === null) return problems;

  if (!isMap(contents)) {
    report(
      "error",
      "metafab.yaml must be a mapping.",
      contents,
      "Start the document with key: value pairs",
    );
    return problems;
  }

  const entries = mapEntries(contents);

  for (const pair of contents.items) {
    const key = isScalar(pair.key) ? pair.key.value : undefined;
    if (typeof key !== "string" || !TOP_LEVEL.has(key)) {
      reportUnknownKey(report, pair, undefined, TOP_LEVEL_KEYS);
    }
  }

  validateAgents(report, entries, doc);
  validateMetafabSkill(report, entries, doc);
  validateGitHooks(report, entries, doc);

  const agentsMd = entries.get("agents-md");
  if (agentsMd !== undefined) {
    const value = resolvedNode(agentsMd.value, doc);
    // `agents-md:` with no value means the defaults, like `agents-md: {}`.
    const empty = isScalar(value) && value.value === null;
    if (!empty) {
      if (!isMap(value)) {
        report("error", `"agents-md" must be a map.`, pairNode(agentsMd), `Write "agents-md" as a map of keys`);
      } else {
        validateAgentsMd(report, value, doc);
      }
    }
  }

  const publish = entries.get("publish");
  if (publish !== undefined) {
    const publishValue = resolvedNode(publish.value, doc);
    if (!isMap(publishValue)) {
      report("error", `"publish" must be a map.`, pairNode(publish), `Write "publish" as a map of keys`);
    } else {
      validatePublish(report, publishValue, pairNode(publish), options.repositoryRoot, doc);
    }
  }

  const upstream = entries.get("upstream");
  if (upstream !== undefined) {
    const upstreamValue = resolvedNode(upstream.value, doc);
    if (!isMap(upstreamValue)) {
      report("error", `"upstream" must be a map.`, pairNode(upstream), `Write "upstream" as a map of keys`);
    } else {
      validateUpstream(report, upstreamValue, pairNode(upstream), options.repositoryRoot, doc);
    }
  }

  return problems;
}
