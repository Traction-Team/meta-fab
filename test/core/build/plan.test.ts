import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { applyBuild, fileMatches, planBuild } from "../../../src/core/build/index.js";
import type { BuildPlan } from "../../../src/core/build/index.js";
import { loadConfig } from "../../../src/core/config/load.js";
import { loadFactory } from "../../../src/core/factory/index.js";
import {
  compareTrees,
  copyFileWithMode,
  listFiles,
  pathExists,
} from "../../../src/util/fs.js";
import { runGit } from "../../../src/util/git.js";
import { isolateGitConfig } from "../hooks/helpers.js";
import { makeRepo } from "../../helpers/makeRepo.js";
import type { TempRepo } from "../../helpers/makeRepo.js";

const require = createRequire(import.meta.url);
const PACKAGE_VERSION = (require("../../../package.json") as { version: string }).version;

const FIXTURE_SOURCE = fileURLToPath(
  new URL("../../fixtures/build/mark4-like/source", import.meta.url),
);
const FIXTURE_EXPECTED = fileURLToPath(
  new URL("../../fixtures/build/mark4-like/expected", import.meta.url),
);

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function isTextContent(data: Buffer): boolean {
  if (data.includes(0)) return false;
  try {
    utf8Decoder.decode(data);
    return true;
  } catch {
    return false;
  }
}

// A Windows checkout converts the golden fixture to CRLF. The spec compares text as LF,
// so normalize the expected side; binary files stay byte for byte.
function normalizeCrlfToLf(data: Buffer): Buffer {
  if (!isTextContent(data)) return data;
  return Buffer.from(data.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
}

const repos: TempRepo[] = [];

function track(repo: TempRepo): TempRepo {
  repos.push(repo);
  return repo;
}

afterEach(async () => {
  await Promise.all(repos.splice(0).map((repo) => repo.cleanup()));
});

function fixtureDestination(relativePath: string): string {
  const segments = relativePath.split("/");
  const name = segments[segments.length - 1];
  if (name === "gitignore.txt") segments[segments.length - 1] = ".gitignore";
  return segments.join("/");
}

async function copyFixtureTree(source: string, destination: string): Promise<void> {
  for (const relativePath of await listFiles(source)) {
    await copyFileWithMode(
      path.join(source, ...relativePath.split("/")),
      path.join(destination, ...fixtureDestination(relativePath).split("/")),
    );
  }
}

async function copyFixture(): Promise<TempRepo> {
  const root = await mkdtemp(path.join(tmpdir(), "metafab-build-"));
  const repo: TempRepo = {
    root,
    path: (...segments: string[]) => path.join(root, ...segments),
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    },
  };
  await copyFixtureTree(FIXTURE_SOURCE, root);
  return track(repo);
}

async function makeBuildRepo(files: Record<string, string | Uint8Array>): Promise<TempRepo> {
  return track(await makeRepo(files));
}

async function makeTempDir(prefix: string): Promise<TempRepo> {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  return track({
    root,
    path: (...segments: string[]) => path.join(root, ...segments),
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    },
  });
}

async function planRepo(root: string, cliVersion = PACKAGE_VERSION): Promise<BuildPlan> {
  const factory = await loadFactory(root);
  const config = await loadConfig(factory.dir);
  return planBuild(factory, config, cliVersion);
}

async function build(root: string, cliVersion = PACKAGE_VERSION) {
  const plan = await planRepo(root, cliVersion);
  const report = await applyBuild(plan);
  return { plan, report };
}

async function expectedTree(version: string): Promise<TempRepo> {
  const root = await mkdtemp(path.join(tmpdir(), "metafab-build-expected-"));
  const repo: TempRepo = {
    root,
    path: (...segments: string[]) => path.join(root, ...segments),
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    },
  };
  await copyFixtureTree(FIXTURE_EXPECTED, root);

  const files = await listFiles(root);
  for (const relativePath of files) {
    const target = path.join(root, ...relativePath.split("/"));
    const data = await readFile(target);
    const normalized = normalizeCrlfToLf(data);
    if (!normalized.equals(data)) await writeFile(target, normalized);
  }

  for (const agent of [".claude", ".agents"]) {
    expect(
      files.some(
        (relativePath) =>
          relativePath.startsWith(`${agent}/skills/`) && relativePath.endsWith("/SKILL.md"),
      ),
      `the expected fixture must contain an installed ${agent} skill`,
    ).toBe(true);
  }

  for (const relativePath of files) {
    const target = path.join(root, ...relativePath.split("/"));
    const text = await readFile(target, "utf8");
    if (!text.includes("Do not edit. Run metafab build to update.")) continue;
    const next = text.replace(
      /(<!-- Generated by metafab build )\S+?(\. Do not edit\.)/,
      `$1${version}$2`,
    );
    if (next !== text) await writeFile(target, next);
  }

  return track(repo);
}

async function setConfig(repo: TempRepo, text: string): Promise<void> {
  await mkdir(repo.path(".factory"), { recursive: true });
  await writeFile(repo.path(".factory", "metafab.yaml"), text);
}

describe("golden mark4-like build", () => {
  test("produces the expected tree, including the AGENTS.md block from the spec", async () => {
    const repo = await copyFixture();

    const { plan, report } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    expect(plan.conflicts).toEqual([]);
    expect(plan.warnings).toEqual([]);
    expect(report.changed.length).toBeGreaterThan(0);

    const expectedAgents = normalizeCrlfToLf(
      await readFile(path.join(FIXTURE_EXPECTED, "AGENTS.md")),
    ).toString("utf8");
    expect(await readFile(repo.path("AGENTS.md"), "utf8")).toBe(expectedAgents);
    expect(expectedAgents).toContain(
      "2. `triage-ideas`. Then stop: The product lead picks the next item.",
    );

    const expected = await expectedTree(PACKAGE_VERSION);
    const differences = await compareTrees(expected.root, repo.root, {
      ignore: (relativePath) => relativePath === ".factory" || relativePath.startsWith(".factory/"),
    });
    expect(differences).toEqual([]);
  });

  test("a second build reports no changes", async () => {
    const repo = await copyFixture();
    await build(repo.root);

    const { plan, report } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    expect(plan.conflicts).toEqual([]);
    expect(report.changed).toEqual([]);
  });
});

describe("target selection", () => {
  test("dropping claude removes its owned skills, CLAUDE.md block and ignore line", async () => {
    const repo = await copyFixture();
    await build(repo.root);
    await setConfig(repo, "agents: [codex]\n");

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(report.changed.some((change) => change.path === "CLAUDE.md" && change.action === "updated")).toBe(true);
    expect(await pathExists(repo.path(".claude"))).toBe(false);
    expect(await readFile(repo.path("CLAUDE.md"), "utf8")).toBe(
      "# Mark4 repository\n\nUser notes live here.\n",
    );
    expect(await readFile(repo.path(".gitignore"), "utf8")).toBe(
      "node_modules/\n\n# metafab:start\n.agents/skills/\n# metafab:end\n",
    );
    expect(await pathExists(repo.path(".agents", "skills", "build-slice", "SKILL.md"))).toBe(true);

    const second = await build(repo.root);
    expect(second.report.changed).toEqual([]);
  });

  test("agents: [] removes every owned output and block", async () => {
    const repo = await copyFixture();
    await build(repo.root);
    await setConfig(repo, "agents: []\n");

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(report.changed.some((change) => change.action === "removed")).toBe(true);
    expect(await pathExists(repo.path(".claude"))).toBe(false);
    expect(await pathExists(repo.path(".agents"))).toBe(false);
    expect(await pathExists(repo.path("AGENTS.md"))).toBe(false);
    expect(await readFile(repo.path("CLAUDE.md"), "utf8")).toBe(
      "# Mark4 repository\n\nUser notes live here.\n",
    );
    expect(await readFile(repo.path(".gitignore"), "utf8")).toBe("node_modules/\n");

    const second = await build(repo.root);
    expect(second.report.changed).toEqual([]);
  });

  test("deselected destinations leave unowned directories alone", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\n",
      ".claude/skills/mine/SKILL.md": "---\nname: mine\ndescription: Mine.\n---\n",
    });

    const { plan } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(await readFile(repo.path(".claude", "skills", "mine", "SKILL.md"), "utf8")).toContain(
      "name: mine",
    );
    expect(await pathExists(repo.path(".agents", "skills", "demo", "SKILL.md"))).toBe(true);
  });
});

describe("conflict preflight", () => {
  test("an unowned skill directory stops the build with no writes", async () => {
    const repo = await makeBuildRepo({
      ".factory/workflows/build-slice/SKILL.md":
        "---\nname: build-slice\ndescription: Build. Use when building.\n---\n\n# Build\n",
      ".factory/metafab.yaml": "agents: [claude]\n",
      ".claude/skills/build-slice/SKILL.md": "user content\n",
    });

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]?.file).toBe(".claude/skills/build-slice");
    expect(plan.conflicts[0]?.message).toContain("Unowned directory");
    expect(report.changed).toEqual([]);
    expect(await readFile(repo.path(".claude", "skills", "build-slice", "SKILL.md"), "utf8")).toBe(
      "user content\n",
    );
    expect(await pathExists(repo.path("AGENTS.md"))).toBe(false);
    expect(await pathExists(repo.path(".gitignore"))).toBe(false);
  });

  test("an unowned file in a selected destination is a conflict that suggests init", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
      ".agents/skills/notes.md": "mine\n",
    });

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]?.file).toBe(".agents/skills/notes.md");
    expect(plan.conflicts[0]?.message).toContain("Unowned file");
    expect(plan.conflicts[0]?.fix).toContain("metafab init");
    expect(report.changed).toEqual([]);
    expect(await readFile(repo.path(".agents", "skills", "notes.md"), "utf8")).toBe("mine\n");
  });

  test("a regular file at a selected skill destination is a conflict, not a crash", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
      ".agents/skills": "not a directory\n",
    });

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts.map((problem) => problem.file)).toContain(".agents/skills");
    expect(plan.conflicts[0]?.message).toContain("is a file, not a directory");
    expect(report.changed).toEqual([]);
    expect(await readFile(repo.path(".agents", "skills"), "utf8")).toBe("not a directory\n");
    expect(await pathExists(repo.path("AGENTS.md"))).toBe(false);
    expect(await pathExists(repo.path(".gitignore"))).toBe(false);
  });

  test("symlinked root files that need a change are conflicts and are not written through", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [claude, codex]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    const outsideFiles = new Map([
      ["AGENTS.md", path.join(outside.root, "AGENTS.md")],
      ["CLAUDE.md", path.join(outside.root, "CLAUDE.md")],
      [".gitignore", path.join(outside.root, "gitignore")],
    ]);
    for (const [name, target] of outsideFiles) {
      await writeFile(target, `${name} outside\n`);
      await symlink(target, repo.path(name));
    }

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts.map((problem) => problem.file)).toEqual(
      expect.arrayContaining(["AGENTS.md", "CLAUDE.md", ".gitignore"]),
    );
    for (const problem of plan.conflicts) {
      expect(problem.message).toContain("symbolic link");
    }
    expect(report.changed).toEqual([]);
    expect(await pathExists(repo.path(".agents"))).toBe(false);
    for (const [name, target] of outsideFiles) {
      expect(await readFile(target, "utf8")).toBe(`${name} outside\n`);
    }
    for (const name of outsideFiles.keys()) {
      expect((await lstat(repo.path(name))).isSymbolicLink()).toBe(true);
    }
  });

  test("a hand-deleted generated comment makes the directory unowned", async () => {
    const repo = await copyFixture();
    await build(repo.root);
    const installed = repo.path(".agents", "skills", "build-slice", "SKILL.md");
    const edited = (await readFile(installed, "utf8")).replace(
      "<!-- Generated by metafab build from .factory/workflows/build-slice/. Edit the source, then run metafab build. -->\n",
      "",
    );
    await writeFile(installed, edited);

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts.map((problem) => problem.file)).toContain(
      ".agents/skills/build-slice",
    );
    expect(report.changed).toEqual([]);
    expect(await readFile(installed, "utf8")).toBe(edited);
  });
});

describe("removals", () => {
  test("removes and reports a file added by hand inside an owned skill", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    await build(repo.root);

    await writeFile(repo.path(".agents", "skills", "demo", "stale.txt"), "stale\n");
    await mkdir(repo.path(".agents", "skills", "demo", "stale-dir"), { recursive: true });
    await writeFile(
      repo.path(".agents", "skills", "demo", "stale-dir", "inside.txt"),
      "inside\n",
    );

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(report.changed).toContainEqual({
      path: ".agents/skills/demo/stale.txt",
      action: "removed",
    });
    expect(report.changed).toContainEqual({
      path: ".agents/skills/demo/stale-dir",
      action: "removed",
    });
    expect(await pathExists(repo.path(".agents", "skills", "demo", "stale.txt"))).toBe(false);
    expect(await pathExists(repo.path(".agents", "skills", "demo", "stale-dir"))).toBe(false);
    expect(await pathExists(repo.path(".agents", "skills", "demo", "SKILL.md"))).toBe(true);

    const second = await build(repo.root);
    expect(second.report.changed).toEqual([]);
  });

  test("replaces a wrong path type inside an owned skill without crashing", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/skills/demo/notes.txt": "notes\n",
      ".factory/skills/demo/nested/helper.md": "helper\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    await build(repo.root);

    await rm(repo.path(".agents", "skills", "demo", "notes.txt"), { recursive: true });
    await mkdir(repo.path(".agents", "skills", "demo", "notes.txt"), { recursive: true });
    await writeFile(
      repo.path(".agents", "skills", "demo", "notes.txt", "inside.txt"),
      "inside\n",
    );
    await rm(repo.path(".agents", "skills", "demo", "nested"), { recursive: true });
    await writeFile(repo.path(".agents", "skills", "demo", "nested"), "not a directory\n");

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(report.changed).toContainEqual({
      path: ".agents/skills/demo/notes.txt",
      action: "updated",
    });
    expect(
      report.changed.filter((change) => change.path === ".agents/skills/demo/notes.txt"),
    ).toHaveLength(1);
    expect(report.changed).toContainEqual({
      path: ".agents/skills/demo/nested",
      action: "updated",
    });
    expect(
      report.changed.filter((change) => change.path === ".agents/skills/demo/nested"),
    ).toHaveLength(1);
    expect((await stat(repo.path(".agents", "skills", "demo", "notes.txt"))).isFile()).toBe(true);
    expect(await readFile(repo.path(".agents", "skills", "demo", "notes.txt"), "utf8")).toBe(
      "notes\n",
    );
    expect((await stat(repo.path(".agents", "skills", "demo", "nested"))).isDirectory()).toBe(true);
    expect(
      await readFile(repo.path(".agents", "skills", "demo", "nested", "helper.md"), "utf8"),
    ).toBe("helper\n");
  });

  test("renaming a skill removes the old directory without removing the destination", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/old/SKILL.md":
        "---\nname: old\ndescription: Old. Use when testing.\n---\n\n# Old\n",
      ".factory/metafab.yaml": "agents: [claude, codex]\nmetafab-skill: false\n",
    });
    await build(repo.root);

    await rm(repo.path(".factory", "skills", "old"), { recursive: true });
    await mkdir(repo.path(".factory", "skills", "new"), { recursive: true });
    await writeFile(
      repo.path(".factory", "skills", "new", "SKILL.md"),
      "---\nname: new\ndescription: New. Use when testing.\n---\n\n# New\n",
    );

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    for (const destination of [".claude", ".agents"]) {
      expect(plan.removals).not.toContain(destination);
      expect(plan.removals).not.toContain(`${destination}/skills`);
    }
    for (const agent of [".claude", ".agents"]) {
      expect(report.changed).toContainEqual({
        path: `${agent}/skills/old`,
        action: "removed",
      });
      expect(report.changed).toContainEqual({
        path: `${agent}/skills/new/SKILL.md`,
        action: "created",
      });
      expect(
        report.changed.some(
          (change) => change.path === agent || change.path === `${agent}/skills`,
        ),
      ).toBe(false);
      expect(await pathExists(repo.path(agent, "skills", "old"))).toBe(false);
      expect(await pathExists(repo.path(agent, "skills", "new", "SKILL.md"))).toBe(true);
      expect(await pathExists(repo.path(agent, "skills"))).toBe(true);
      expect(await pathExists(repo.path(agent))).toBe(true);
    }
  });

  test("replacing a desired file with a directory reports the path once as updated", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/skills/demo/nested": "old file\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    await build(repo.root);

    await rm(repo.path(".factory", "skills", "demo", "nested"));
    await mkdir(repo.path(".factory", "skills", "demo", "nested"), { recursive: true });
    await writeFile(
      repo.path(".factory", "skills", "demo", "nested", "helper.md"),
      "helper\n",
    );

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(report.changed).toContainEqual({
      path: ".agents/skills/demo/nested",
      action: "updated",
    });
    expect(
      report.changed.filter((change) => change.path === ".agents/skills/demo/nested"),
    ).toHaveLength(1);
    expect(report.changed).toContainEqual({
      path: ".agents/skills/demo/nested/helper.md",
      action: "created",
    });
    expect((await stat(repo.path(".agents", "skills", "demo", "nested"))).isDirectory()).toBe(true);
    expect(
      await readFile(repo.path(".agents", "skills", "demo", "nested", "helper.md"), "utf8"),
    ).toBe("helper\n");
  });

  test("a skill removed from .factory/ removes its installed directories", async () => {
    const repo = await copyFixture();
    await build(repo.root);
    await rm(repo.path(".factory", "skills", "git-conventions"), { recursive: true });
    await rm(repo.path(".factory", "review", "security"), { recursive: true });

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(report.changed).toContainEqual({
      path: ".claude/skills/git-conventions",
      action: "removed",
    });
    expect(report.changed).toContainEqual({
      path: ".agents/skills/security",
      action: "removed",
    });
    expect(await pathExists(repo.path(".claude", "skills", "git-conventions"))).toBe(false);
    expect(await pathExists(repo.path(".agents", "skills", "security"))).toBe(false);
    expect(await pathExists(repo.path(".agents", "skills", "build-slice", "SKILL.md"))).toBe(true);
  });

  test("metafab-skill: false removes the installed built-in skill", async () => {
    const repo = await copyFixture();
    await build(repo.root);
    await setConfig(repo, "agents: [claude, codex]\nmetafab-skill: false\n");

    const { report } = await build(repo.root);

    expect(report.changed).toContainEqual({
      path: ".claude/skills/metafab",
      action: "removed",
    });
    expect(report.changed).toContainEqual({
      path: ".agents/skills/metafab",
      action: "removed",
    });
    expect(await pathExists(repo.path(".claude", "skills", "metafab"))).toBe(false);
    expect(await pathExists(repo.path(".agents", "skills", "metafab"))).toBe(false);
    expect(await pathExists(repo.path(".claude", "skills", "build-slice", "SKILL.md"))).toBe(true);
  });
});

const AUTOMATION =
  '---\nowner: "*"\ntriggers:\n  - schedule: { cron: "0 8 * * 1", tz: Australia/Sydney }\n---\n\nDo the work.\n';

describe("built-in skills", () => {
  test("installs metafab-automations only when the factory has an automation", async () => {
    const without = await makeBuildRepo({
      ".factory/factory.yaml": "format: 2\nname: demo\n",
      ".factory/metafab.yaml": "agents: [codex]\n",
    });

    const first = await build(without.root);

    expect(first.report.changed.some((change) => change.path.includes("metafab-automations"))).toBe(
      false,
    );
    expect(await pathExists(without.path(".agents", "skills", "metafab", "SKILL.md"))).toBe(true);
    expect(await pathExists(without.path(".agents", "skills", "metafab-automations"))).toBe(false);

    const withAutomation = await makeBuildRepo({
      ".factory/factory.yaml": "format: 2\nname: demo\n",
      ".factory/metafab.yaml": "agents: [codex]\n",
      ".factory/automations/intake/automation.md": AUTOMATION,
    });

    const second = await build(withAutomation.root);

    expect(second.report.changed).toContainEqual({
      path: ".agents/skills/metafab-automations/SKILL.md",
      action: "created",
    });
    expect(
      await readFile(withAutomation.path(".agents", "skills", "metafab-automations", "SKILL.md"), "utf8"),
    ).toContain("name: metafab-automations");
    expect(await pathExists(withAutomation.path(".agents", "skills", "metafab", "SKILL.md"))).toBe(
      true,
    );
  });

  test("removes metafab-automations after the last automation is deleted", async () => {
    const repo = await makeBuildRepo({
      ".factory/factory.yaml": "format: 2\nname: demo\n",
      ".factory/metafab.yaml": "agents: [codex]\n",
      ".factory/automations/intake/automation.md": AUTOMATION,
    });
    await build(repo.root);
    await rm(repo.path(".factory", "automations"), { recursive: true });

    const { report } = await build(repo.root);

    expect(report.changed).toContainEqual({
      path: ".agents/skills/metafab-automations",
      action: "removed",
    });
    expect(await pathExists(repo.path(".agents", "skills", "metafab-automations"))).toBe(false);
    expect(await pathExists(repo.path(".agents", "skills", "metafab", "SKILL.md"))).toBe(true);
  });

  test("metafab-skill: false installs neither built-in skill", async () => {
    const repo = await makeBuildRepo({
      ".factory/factory.yaml": "format: 2\nname: demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
      ".factory/automations/intake/automation.md": AUTOMATION,
    });

    const { report } = await build(repo.root);

    expect(report.changed.some((change) => change.path.includes("metafab"))).toBe(false);
    expect(await pathExists(repo.path(".agents", "skills", "metafab"))).toBe(false);
    expect(await pathExists(repo.path(".agents", "skills", "metafab-automations"))).toBe(false);
  });
});

describe("symlinks in installed output", () => {
  test("replaces a dangling symlink at a desired file path without writing outside the repo", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/skills/demo/notes.txt": "notes\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    await build(repo.root);

    const outside = await makeTempDir("metafab-build-outside-");
    const escaped = path.join(outside.root, "escaped.txt");
    const installed = repo.path(".agents", "skills", "demo", "notes.txt");
    await rm(installed);
    await symlink(escaped, installed);

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(await pathExists(escaped)).toBe(false);
    expect((await lstat(installed)).isFile()).toBe(true);
    expect(await readFile(installed, "utf8")).toBe("notes\n");
    expect(report.changed).toContainEqual({
      path: ".agents/skills/demo/notes.txt",
      action: "updated",
    });
  });

  test("treats a symlinked skill directory as a symlink conflict, names it and does not follow it", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    const outsideSkill = path.join(
      outside.root,
      "SKILL.md",
    );
    const outsideContent =
      "---\nname: demo\ndescription: Outside.\n---\n<!-- Generated by metafab build from .factory/skills/demo/. Edit the source, then run metafab build. -->\n";
    await writeFile(outsideSkill, outsideContent);
    await mkdir(repo.path(".agents", "skills"), { recursive: true });
    await symlink(outside.root, repo.path(".agents", "skills", "demo"));

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts.map((problem) => problem.file)).toContain(".agents/skills/demo");
    expect(plan.conflicts[0]?.message).toContain("symbolic link");
    expect(plan.conflicts[0]?.message).not.toContain("Unowned");
    expect(plan.conflicts[0]?.fix).toContain("replace it with a real directory");
    expect(report.changed).toEqual([]);
    expect(await listFiles(outside.root)).toEqual(["SKILL.md"]);
    expect(await readFile(outsideSkill, "utf8")).toBe(outsideContent);
    expect((await lstat(repo.path(".agents", "skills", "demo"))).isSymbolicLink()).toBe(true);
  });

  test("treats a symlinked destination as a conflict and writes nothing through it", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    await mkdir(repo.path(".agents"), { recursive: true });
    await symlink(outside.root, repo.path(".agents", "skills"));

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts.map((problem) => problem.file)).toContain(".agents/skills");
    expect(report.changed).toEqual([]);
    expect(await listFiles(outside.root)).toEqual([]);
  });

  test("treats a symlinked parent above a selected destination as a conflict", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    await symlink(outside.root, repo.path(".agents"));

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts.map((problem) => problem.file)).toContain(".agents");
    const conflict = plan.conflicts.find((problem) => problem.file === ".agents");
    expect(conflict?.message).toContain("symbolic link");
    expect(report.changed).toEqual([]);
    expect(await listFiles(outside.root)).toEqual([]);
    expect((await lstat(repo.path(".agents"))).isSymbolicLink()).toBe(true);
  });

  test("does not delete a removed skill through a symlinked parent", async () => {
    const repo = await makeBuildRepo({
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    const outsideSkill = path.join(outside.root, "skills", "demo", "SKILL.md");
    await mkdir(path.dirname(outsideSkill), { recursive: true });
    await writeFile(
      outsideSkill,
      "---\nname: demo\ndescription: Demo.\n---\n<!-- Generated by metafab build from .factory/skills/demo/. Edit the source, then run metafab build. -->\n",
    );
    await symlink(outside.root, repo.path(".agents"));

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts.map((problem) => problem.file)).toContain(".agents");
    expect(report.changed).toEqual([]);
    expect(await pathExists(outsideSkill)).toBe(true);
    expect(await listFiles(outside.root)).toEqual(["skills/demo/SKILL.md"]);
  });

  test("stops when a deselected destination behind a symlink still holds owned output", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    const outsideSkill = path.join(outside.root, "old", "SKILL.md");
    await mkdir(path.dirname(outsideSkill), { recursive: true });
    await writeFile(
      outsideSkill,
      "---\nname: old\ndescription: Old.\n---\n<!-- Generated by metafab build from .factory/skills/old/. Edit the source, then run metafab build. -->\n",
    );
    await mkdir(repo.path(".agents"), { recursive: true });
    await symlink(outside.root, repo.path(".agents", "skills"));

    const { plan, report } = await build(repo.root);

    expect(plan.warnings).toEqual([]);
    expect(plan.conflicts.map((problem) => problem.file)).toContain(".agents/skills");
    expect(plan.conflicts[0]?.message).toContain("symbolic link");
    expect(plan.conflicts[0]?.message).toContain("owned output");
    expect(plan.conflicts[0]?.fix).toContain("Remove the owned output by hand");
    expect(report.changed).toEqual([]);
    expect(await pathExists(outsideSkill)).toBe(true);
    expect(await pathExists(path.join(outside.root, "demo"))).toBe(false);
    expect((await lstat(repo.path(".agents", "skills"))).isSymbolicLink()).toBe(true);
  });

  test("stops when a deselected destination is behind a symlinked parent that holds owned output", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    const outsideSkill = path.join(outside.root, "skills", "old", "SKILL.md");
    await mkdir(path.dirname(outsideSkill), { recursive: true });
    await writeFile(
      outsideSkill,
      "---\nname: old\ndescription: Old.\n---\n<!-- Generated by metafab build from .factory/skills/old/. Edit the source, then run metafab build. -->\n",
    );
    await symlink(outside.root, repo.path(".agents"));

    const { plan, report } = await build(repo.root);

    expect(plan.warnings).toEqual([]);
    expect(plan.conflicts.map((problem) => problem.file)).toContain(".agents");
    expect(plan.conflicts[0]?.message).toContain("symbolic link");
    expect(plan.conflicts[0]?.message).toContain(".agents/skills");
    expect(plan.conflicts[0]?.message).toContain("owned output");
    expect(await pathExists(outsideSkill)).toBe(true);
    expect(await listFiles(outside.root)).toEqual(["skills/old/SKILL.md"]);
    expect((await lstat(repo.path(".agents"))).isSymbolicLink()).toBe(true);
    expect(report.changed).toEqual([]);
  });

  test("leaves a deselected destination behind a symlink alone when it holds no owned output", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    await writeFile(path.join(outside.root, "notes.txt"), "outside\n");
    await symlink(outside.root, repo.path(".agents"));

    const { plan, report } = await build(repo.root);

    expect(plan.conflicts).toEqual([]);
    expect(plan.warnings).toEqual([]);
    expect(report.changed.some((change) => change.path.startsWith(".agents"))).toBe(false);
    expect((await lstat(repo.path(".agents"))).isSymbolicLink()).toBe(true);
    expect(await listFiles(outside.root)).toEqual(["notes.txt"]);
  });

  test("names a symlinked file inside a selected destination as a symlink, not a directory", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    const outsideFile = path.join(outside.root, "notes.md");
    await writeFile(outsideFile, "outside\n");
    await mkdir(repo.path(".agents", "skills"), { recursive: true });
    await symlink(outsideFile, repo.path(".agents", "skills", "notes.md"));

    const { plan, report } = await build(repo.root);

    const conflict = plan.conflicts.find(
      (problem) => problem.file === ".agents/skills/notes.md",
    );
    expect(conflict?.message).toContain("symbolic link");
    expect(conflict?.message).toContain("not a regular file");
    expect(conflict?.message).not.toContain("not a directory");
    expect(conflict?.fix).toContain("real file");
    expect(report.changed).toEqual([]);
    expect(await readFile(outsideFile, "utf8")).toBe("outside\n");
    expect((await lstat(repo.path(".agents", "skills", "notes.md"))).isSymbolicLink()).toBe(true);
  });
});

describe("compiled files", () => {
  test("writes LF, copies binary bytes and keeps executable bits", async () => {
    const binary = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0xff]);
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\r\nname: demo\r\ndescription: Demo. Use when testing.\r\n---\r\n\r\n# Demo\r\n",
      ".factory/skills/demo/notes.txt": "first\r\nsecond\r\n",
      ".factory/skills/demo/data.bin": binary,
      ".factory/skills/demo/run.sh": "#!/bin/sh\necho hi\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    await chmod(repo.path(".factory", "skills", "demo", "run.sh"), 0o755);

    await build(repo.root);

    const installed = repo.path(".agents", "skills", "demo");
    expect(await readFile(path.join(installed, "notes.txt"), "utf8")).toBe("first\nsecond\n");
    expect(await readFile(path.join(installed, "SKILL.md"), "utf8")).not.toContain("\r");
    expect(await readFile(path.join(installed, "data.bin"))).toEqual(binary);
    if (process.platform !== "win32") {
      expect((await stat(path.join(installed, "run.sh"))).mode & 0o111).not.toBe(0);
    }

    const second = await build(repo.root);
    expect(second.report.changed).toEqual([]);
  });

  test.skipIf(process.platform === "win32")(
    "removes the executable bit when the source loses it",
    async () => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/skills/demo/run.sh": "#!/bin/sh\necho hi\n",
        ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
      });
      const source = repo.path(".factory", "skills", "demo", "run.sh");
      const installed = repo.path(".agents", "skills", "demo", "run.sh");
      await chmod(source, 0o755);
      await build(repo.root);
      expect((await stat(installed)).mode & 0o111).not.toBe(0);

      await chmod(source, 0o644);
      const { plan, report } = await build(repo.root);

      expect(plan.conflicts).toEqual([]);
      expect(report.changed).toContainEqual({
        path: ".agents/skills/demo/run.sh",
        action: "updated",
      });
      expect((await stat(installed)).mode & 0o777).toBe(0o644);

      const second = await build(repo.root);
      expect(second.report.changed).toEqual([]);
    },
  );

  test("copies a supporting file that is not valid UTF-8 byte for byte", async () => {
    const invalid = Buffer.from([0xc3, 0x28, 0xa0, 0xa1]);
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/skills/demo/data.bin": invalid,
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });

    await build(repo.root);

    const installed = repo.path(".agents", "skills", "demo", "data.bin");
    expect(await readFile(installed)).toEqual(invalid);

    const second = await build(repo.root);
    expect(second.report.changed).toEqual([]);
  });
});

describe("root CLAUDE.md", () => {
  test("leaves a file that already imports AGENTS.md unchanged", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
      "CLAUDE.md": "# House rules\n\n@AGENTS.md\n",
    });

    const { plan } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    expect(await readFile(repo.path("CLAUDE.md"), "utf8")).toBe("# House rules\n\n@AGENTS.md\n");
  });

  test("does not create CLAUDE.md when it is missing", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
    });

    await build(repo.root);

    expect(await pathExists(repo.path("CLAUDE.md"))).toBe(false);
  });
});

describe("symlinked root files", () => {
  test.each([
    ["claude and codex", "[claude, codex]", true],
    ["codex only", "[codex]", true],
    ["no targets", "[]", false],
  ])(
    "leaves a CLAUDE.md link to AGENTS.md alone with agents %s",
    async (_label, agents, hasBlock) => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/metafab.yaml": `agents: ${agents}\nmetafab-skill: false\n`,
      });
      await symlink("AGENTS.md", repo.path("CLAUDE.md"));

      const { plan, report } = await build(repo.root);

      expect(plan.errors).toEqual([]);
      expect(plan.conflicts).toEqual([]);
      expect(plan.warnings).toEqual([]);
      expect((await lstat(repo.path("CLAUDE.md"))).isSymbolicLink()).toBe(true);
      expect(await readlink(repo.path("CLAUDE.md"))).toBe("AGENTS.md");

      if (hasBlock) {
        expect(await pathExists(repo.path("AGENTS.md"))).toBe(true);
        const agentsText = await readFile(repo.path("AGENTS.md"), "utf8");
        expect(agentsText).toContain("<!-- factory:start -->");
        expect(agentsText).not.toContain("@AGENTS.md");
        expect(report.changed).toContainEqual({ path: "AGENTS.md", action: "created" });
      } else {
        expect(await pathExists(repo.path("AGENTS.md"))).toBe(false);
        expect(report.changed).toEqual([]);
      }

      const second = await build(repo.root);
      expect(second.plan.conflicts).toEqual([]);
      expect(second.report.changed).toEqual([]);
      expect((await lstat(repo.path("CLAUDE.md"))).isSymbolicLink()).toBe(true);
    },
  );

  test.each(["absolute", "relative"])(
    "leaves a dangling %s CLAUDE.md link to AGENTS.md alone before the block exists",
    async (form) => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
      });
      const link = form === "absolute" ? path.join(repo.root, "AGENTS.md") : "AGENTS.md";
      await symlink(link, repo.path("CLAUDE.md"));

      const { plan, report } = await build(repo.root);

      expect(plan.errors).toEqual([]);
      expect(plan.conflicts).toEqual([]);
      expect((await lstat(repo.path("CLAUDE.md"))).isSymbolicLink()).toBe(true);
      expect(await readlink(repo.path("CLAUDE.md"))).toBe(link);
      expect(report.changed).toContainEqual({ path: "AGENTS.md", action: "created" });

      const second = await build(repo.root);
      expect(second.plan.conflicts).toEqual([]);
      expect(second.report.changed).toEqual([]);
      expect((await lstat(repo.path("CLAUDE.md"))).isSymbolicLink()).toBe(true);
    },
  );

  test("builds cleanly when symlinked root files already have the right content", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    await build(repo.root);
    const agentsText = await readFile(repo.path("AGENTS.md"), "utf8");
    const gitignoreText = await readFile(repo.path(".gitignore"), "utf8");

    const outside = await makeTempDir("metafab-build-outside-");
    const outsideAgents = path.join(outside.root, "AGENTS.md");
    const outsideGitignore = path.join(outside.root, "gitignore");
    await writeFile(outsideAgents, agentsText);
    await writeFile(outsideGitignore, gitignoreText);
    await rm(repo.path("AGENTS.md"));
    await rm(repo.path(".gitignore"));
    await symlink(outsideAgents, repo.path("AGENTS.md"));
    await symlink(outsideGitignore, repo.path(".gitignore"));

    const { plan, report } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    expect(plan.conflicts).toEqual([]);
    expect(report.changed).toEqual([]);
    expect(await readFile(outsideAgents, "utf8")).toBe(agentsText);
    expect(await readFile(outsideGitignore, "utf8")).toBe(gitignoreText);
    expect((await lstat(repo.path("AGENTS.md"))).isSymbolicLink()).toBe(true);
    expect((await lstat(repo.path(".gitignore"))).isSymbolicLink()).toBe(true);
  });

  test.each(["AGENTS.md", "CLAUDE.md", ".gitignore"])(
    "treats an unreadable %s symlink as a conflict, not a crash",
    async (name) => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
      });
      await symlink(name, repo.path(name));

      const { plan, report } = await build(repo.root);

      expect(plan.errors).toEqual([]);
      expect(plan.conflicts.map((problem) => problem.file)).toContain(name);
      expect(plan.conflicts[0]?.message).toContain("symbolic link");
      expect(plan.conflicts[0]?.message).toContain("cannot read");
      expect(report.changed).toEqual([]);
      expect(await pathExists(repo.path(".claude"))).toBe(false);
      expect(await pathExists(repo.path(".agents"))).toBe(false);
      expect((await lstat(repo.path(name))).isSymbolicLink()).toBe(true);
    },
  );

  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "treats a CLAUDE.md link through an untraversable directory as a conflict, not a crash",
    async () => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
      });
      const locked = repo.path("locked");
      await mkdir(locked);
      await symlink("locked/AGENTS.md", repo.path("CLAUDE.md"));
      await chmod(locked, 0o000);

      try {
        const { plan, report } = await build(repo.root);

        expect(plan.errors).toEqual([]);
        expect(plan.conflicts.map((problem) => problem.file)).toContain("CLAUDE.md");
        expect(plan.conflicts[0]?.message).toContain("cannot read");
        expect(report.changed).toEqual([]);
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );

  test("treats a CLAUDE.md link through a symlink loop as a conflict, not a crash", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
    });
    await symlink("loop", repo.path("loop"));
    await symlink("loop/AGENTS.md", repo.path("CLAUDE.md"));

    const { plan, report } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    expect(plan.conflicts.map((problem) => problem.file)).toContain("CLAUDE.md");
    expect(plan.conflicts[0]?.message).toContain("cannot read");
    expect(report.changed).toEqual([]);
  });

  test("a malformed marker block in a symlinked .gitignore is the symlink conflict", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });
    const outside = await makeTempDir("metafab-build-outside-");
    const outsideGitignore = path.join(outside.root, "gitignore");
    await writeFile(outsideGitignore, "# metafab:start\nbody\n");
    await symlink(outsideGitignore, repo.path(".gitignore"));

    const { plan, report } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    expect(plan.conflicts.map((problem) => problem.file)).toContain(".gitignore");
    expect(plan.conflicts[0]?.message).toContain("symbolic link");
    expect(report.changed).toEqual([]);
    expect(await readFile(outsideGitignore, "utf8")).toBe("# metafab:start\nbody\n");
    expect((await lstat(repo.path(".gitignore"))).isSymbolicLink()).toBe(true);
    expect(await pathExists(repo.path(".agents"))).toBe(false);
  });

  test("treats a dangling CLAUDE.md link with a different case as a symlink conflict", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
    });
    await symlink("agents.md", repo.path("CLAUDE.md"));

    const { plan, report } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    expect(plan.conflicts.map((problem) => problem.file)).toContain("CLAUDE.md");
    expect(plan.conflicts[0]?.message).toContain("symbolic link");
    expect(report.changed).toEqual([]);
    expect(await pathExists(repo.path("AGENTS.md"))).toBe(false);
    expect((await lstat(repo.path("CLAUDE.md"))).isSymbolicLink()).toBe(true);
    expect(await readlink(repo.path("CLAUDE.md"))).toBe("agents.md");
  });
});

describe("marker blocks", () => {
  test("appends to existing AGENTS.md text and replaces only the block on the next build", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
      "AGENTS.md": "# User rules\n\nKeep this.\n",
    });

    await build(repo.root);
    const first = await readFile(repo.path("AGENTS.md"), "utf8");
    expect(first.startsWith("# User rules\n\nKeep this.\n\n<!-- factory:start -->")).toBe(true);

    await writeFile(
      repo.path(".factory", "AGENTS.md"),
      "# Changed factory instructions\n",
    );
    await build(repo.root);
    const second = await readFile(repo.path("AGENTS.md"), "utf8");

    expect(second.startsWith("# User rules\n\nKeep this.\n\n<!-- factory:start -->")).toBe(true);
    expect(second).toContain("# Changed factory instructions");
    expect(second).not.toContain("# Demo");
    expect(second.match(/<!-- factory:start -->/g)).toHaveLength(1);
  });

  test("malformed markers stop the build before writing", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\n",
      "AGENTS.md": "<!-- factory:start -->\nbody\n",
    });

    const { plan, report } = await build(repo.root);

    expect(plan.errors).toHaveLength(1);
    expect(plan.errors[0]?.file).toBe("AGENTS.md");
    expect(plan.errors[0]?.message).toContain("without an end marker");
    expect(report.changed).toEqual([]);
    expect(await readFile(repo.path("AGENTS.md"), "utf8")).toBe("<!-- factory:start -->\nbody\n");
    expect(await pathExists(repo.path(".agents"))).toBe(false);
  });

  test("warns when the generated AGENTS.md block exceeds 300 lines", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
      ".factory/AGENTS.md": Array.from({ length: 300 }, (_, index) => `Line ${index + 1}`).join(
        "\n",
      ),
    });

    const { plan } = await build(repo.root);

    expect(plan.warnings).toHaveLength(1);
    expect(plan.warnings[0]?.file).toBe("AGENTS.md");
    expect(plan.warnings[0]?.message).toContain("limit is 300");
  });
});

describe("agents-md setting", () => {
  const WORKFLOW_FACTORY = {
    ".factory/factory.yaml": "format: 1\nname: demo\npipeline:\n  - demo\n",
    ".factory/workflows/demo/SKILL.md":
      "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
  };

  test("keeps the Workflows section by default", async () => {
    const repo = await makeBuildRepo({
      ...WORKFLOW_FACTORY,
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });

    const { plan } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    const block = await readFile(repo.path("AGENTS.md"), "utf8");
    expect(block).toContain("## Workflows");
    expect(block).toContain(
      "| `demo` | `.factory/workflows/demo/SKILL.md` | Demo. Use when testing. |",
    );
  });

  test("workflows: false removes the section and keeps the Pipeline", async () => {
    const repo = await makeBuildRepo({
      ...WORKFLOW_FACTORY,
      ".factory/metafab.yaml":
        "agents: [codex]\nmetafab-skill: false\nagents-md:\n  workflows: false\n",
    });

    const { plan } = await build(repo.root);

    expect(plan.errors).toEqual([]);
    const block = await readFile(repo.path("AGENTS.md"), "utf8");
    expect(block).not.toContain("## Workflows");
    expect(block).not.toContain(".factory/workflows/demo/SKILL.md");
    expect(block).toContain("## Pipeline");
    expect(block).toContain("1. `demo`");
  });

  test("a factory with no workflows gets no Workflows section", async () => {
    const repo = await makeBuildRepo({
      ".factory/skills/demo/SKILL.md":
        "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
      ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
    });

    await build(repo.root);

    const block = await readFile(repo.path("AGENTS.md"), "utf8");
    expect(block).not.toContain("## Workflows");
    expect(block).toContain("## Factory source");
  });
});

const unreadableSkip = process.platform === "win32" || process.getuid?.() === 0;

describe("unreadable installed paths", () => {
  test.skipIf(unreadableSkip)(
    "reports one Cannot read .agents error when only claude is selected",
    async () => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/metafab.yaml": "agents: [claude]\nmetafab-skill: false\n",
      });
      const locked = repo.path(".agents");
      await mkdir(locked, { recursive: true });
      await chmod(locked, 0o000);

      try {
        const { plan, report } = await build(repo.root);

        expect(plan.conflicts).toEqual([]);
        expect(plan.errors).toHaveLength(1);
        expect(plan.errors[0]).toEqual({
          level: "error",
          file: ".agents",
          line: 1,
          message: "Cannot read .agents",
          fix: "Check its permissions",
        });
        expect(report.changed).toEqual([]);
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );

  test.skipIf(unreadableSkip)(
    "reports one Cannot read .agents/skills error, not a stack trace",
    async () => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
      });
      const locked = repo.path(".agents", "skills");
      await mkdir(locked, { recursive: true });
      await chmod(locked, 0o000);

      try {
        const { plan, report } = await build(repo.root);

        expect(plan.conflicts).toEqual([]);
        expect(plan.errors).toHaveLength(1);
        expect(plan.errors[0]).toEqual({
          level: "error",
          file: ".agents/skills",
          line: 1,
          message: "Cannot read .agents/skills",
          fix: "Check its permissions",
        });
        expect(report.changed).toEqual([]);
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );

  test.skipIf(unreadableSkip)(
    "reports one Cannot read .agents/skills/demo error and removes nothing",
    async () => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
      });
      await build(repo.root);
      const locked = repo.path(".agents", "skills", "demo");
      await chmod(locked, 0o000);

      try {
        const { plan, report } = await build(repo.root);

        expect(plan.conflicts).toEqual([]);
        expect(plan.errors).toHaveLength(1);
        expect(plan.errors[0]).toEqual({
          level: "error",
          file: ".agents/skills/demo",
          line: 1,
          message: "Cannot read .agents/skills/demo",
          fix: "Check its permissions",
        });
        expect(plan.removals).toEqual([]);
        expect(report.changed).toEqual([]);
        expect(await pathExists(locked)).toBe(true);
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );

  test.skipIf(unreadableSkip)(
    "does not remove an owned directory in a deselected destination it cannot read",
    async () => {
      const repo = await makeBuildRepo({
        ".factory/skills/demo/SKILL.md":
          "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
        ".factory/metafab.yaml": "agents: [claude, codex]\nmetafab-skill: false\n",
      });
      await build(repo.root);
      await setConfig(repo, "agents: [claude]\nmetafab-skill: false\n");
      const locked = repo.path(".agents", "skills", "demo");
      await chmod(locked, 0o000);

      try {
        const { plan, report } = await build(repo.root);

        expect(plan.conflicts).toEqual([]);
        expect(plan.errors).toHaveLength(1);
        expect(plan.errors[0]?.file).toBe(".agents/skills/demo");
        expect(plan.errors[0]?.message).toBe("Cannot read .agents/skills/demo");
        expect(plan.removals).not.toContain(".agents/skills/demo");
        expect(report.changed).toEqual([]);
        expect(await pathExists(locked)).toBe(true);
      } finally {
        await chmod(locked, 0o755);
      }
    },
  );
});

describe("installed file modes", () => {
  const repoFiles = {
    ".factory/skills/demo/SKILL.md":
      "---\nname: demo\ndescription: Demo. Use when testing.\n---\n\n# Demo\n",
    ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
  };
  const installedPath = ".agents/skills/demo/SKILL.md";

  test.skipIf(process.platform === "win32")(
    "corrects an installed 0666 file and fileMatches reports the installed mode",
    async () => {
      const repo = await makeBuildRepo(repoFiles);
      await build(repo.root);
      const installed = repo.path(".agents", "skills", "demo", "SKILL.md");
      const content = await readFile(installed);
      await chmod(installed, 0o666);

      const match = await fileMatches(repo.root, {
        path: installedPath,
        content,
        mode: 0o644,
      });
      expect(match).toEqual({
        exists: true,
        contentSame: true,
        modeSame: false,
        mode: 0o666,
        same: false,
      });

      const { plan, report } = await build(repo.root);

      expect(plan.errors).toEqual([]);
      expect(plan.conflicts).toEqual([]);
      expect(report.changed).toContainEqual({ path: installedPath, action: "updated" });
      expect((await stat(installed)).mode & 0o777).toBe(0o644);

      const second = await build(repo.root);
      expect(second.report.changed).toEqual([]);
    },
  );

  test.skipIf(process.platform === "win32")(
    "corrects a read-only installed 0444 file",
    async () => {
      const repo = await makeBuildRepo(repoFiles);
      await build(repo.root);
      const installed = repo.path(".agents", "skills", "demo", "SKILL.md");
      await chmod(installed, 0o444);

      const { plan, report } = await build(repo.root);

      expect(plan.errors).toEqual([]);
      expect(plan.conflicts).toEqual([]);
      expect(report.changed).toContainEqual({ path: installedPath, action: "updated" });
      expect((await stat(installed)).mode & 0o777).toBe(0o644);

      const second = await build(repo.root);
      expect(second.report.changed).toEqual([]);
    },
  );
});

describe("planBuild selection", () => {
  const FACTORY = `format: 2
name: demo
env:
  harness:
    description: The agent tool that runs the workflows
    values: [opencode, claude, amp]
    default: claude
`;

  let isolation: Awaited<ReturnType<typeof isolateGitConfig>>;

  beforeEach(async () => {
    isolation = await isolateGitConfig();
  });

  afterEach(() => {
    isolation.restore();
  });

  async function envRepo(): Promise<TempRepo> {
    return track(
      await makeRepo(
        {
          ".factory/factory.yaml": FACTORY,
          ".factory/metafab.yaml": "agents: [codex]\nmetafab-skill: false\n",
        },
        { git: true },
      ),
    );
  }

  test("resolves the selection from the process environment and Git config", async () => {
    const repo = await envRepo();
    await runGit(["config", "factory.env.harness", "amp"], { cwd: repo.root });

    const factory = await loadFactory(repo.root);
    const config = await loadConfig(factory.dir);
    const plan = await planBuild(factory, config, PACKAGE_VERSION);

    expect(plan.selection.variables).toEqual([
      { variable: "harness", values: ["amp"], source: "git", scope: "local" },
    ]);
    expect(plan.selection.selection.get("harness")).toEqual(["amp"]);
    expect(plan.warnings).toEqual([]);
  });

  test("carries a selection the caller already resolved", async () => {
    const repo = await envRepo();
    const factory = await loadFactory(repo.root);
    const config = await loadConfig(factory.dir);

    const plan = await planBuild(factory, config, PACKAGE_VERSION, {
      selection: {
        variables: [{ variable: "harness", values: ["claude"], source: "option" }],
        selection: new Map([["harness", ["claude"]]]),
        warnings: [],
      },
    });

    expect(plan.selection.selection.get("harness")).toEqual(["claude"]);
    expect(plan.selection.variables).toEqual([
      { variable: "harness", values: ["claude"], source: "option" },
    ]);
  });
});
