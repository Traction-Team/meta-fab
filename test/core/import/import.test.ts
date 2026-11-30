import { chmod, mkdir, mkdtemp, readdir, readFile, readlink, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, test } from "vitest";
import { listFiles, pathExists } from "../../../src/util/fs.js";
import { makeRepo, writeRepoFiles } from "../../helpers/makeRepo.js";
import type { RepoFiles, TempRepo } from "../../helpers/makeRepo.js";
import { runCli } from "../../helpers/runCli.js";
import type { RunCliResult } from "../../helpers/runCli.js";
import { runGitIn } from "../sources/git-fixture.js";
import { isolateGitConfig } from "../hooks/helpers.js";

const repos: TempRepo[] = [];

afterEach(async () => {
  await Promise.all(repos.splice(0).map((repo) => repo.cleanup()));
});

async function repoWith(files: RepoFiles = {}, git = true): Promise<TempRepo> {
  const repo = await makeRepo(files, { git });
  repos.push(repo);
  return repo;
}

function skill(name: string, body = `Use ${name} when the task needs it.`): string {
  return `---\nname: ${name}\ndescription: Use ${name} when the task needs it.\n---\n\n# ${name}\n\n${body}\n`;
}

function fabFiles(body = "Fab body."): RepoFiles {
  return {
    ".factory/factory.yaml": "format: 1\nname: demo-fab\n\npipeline:\n  - sample-workflow\n",
    ".factory/AGENTS.md": "# Demo fab agents\n",
    ".factory/workflows/sample-workflow/SKILL.md": skill("sample-workflow"),
    ".factory/skills/guide/SKILL.md": skill("guide", body),
    ".factory/metafab.yaml": "publish:\n  name: fab-demo\n",
    ".factory/README.md": "# The fab README lives at the fab root\n",
  };
}

async function makeFab(files: RepoFiles): Promise<TempRepo> {
  return repoWith(files, false);
}

async function snapshot(root: string): Promise<Record<string, string>> {
  const files = await listFiles(root, {
    ignore: (relativePath) => relativePath === ".git" || relativePath.startsWith(".git/"),
  });
  const entries: Record<string, string> = {};
  for (const file of files) {
    entries[file] = await readFile(path.join(root, ...file.split("/")), "utf8");
  }
  return entries;
}

function parseJson(result: RunCliResult): Record<string, unknown> {
  return JSON.parse(result.stdout) as Record<string, unknown>;
}

/**
 * Commit everything in a fresh repository. The identity is repository-local
 * because a CI runner has no global one to fall back on.
 */
async function commitInitial(root: string): Promise<void> {
  await runGitIn(root, ["config", "user.name", "Metafab Test"]);
  await runGitIn(root, ["config", "user.email", "metafab@example.com"]);
  await runGitIn(root, ["add", "-A"]);
  await runGitIn(root, ["commit", "-qm", "initial"]);
}

/**
 * Point `TMPDIR` at a fresh directory for one call. `os.tmpdir()` reads it each
 * time, so a fetch's `mkdtemp` lands there, and any directory it forgets stays
 * behind for the assertion.
 */
async function withScratchTemp<T>(run: (scratch: string) => Promise<T>): Promise<T> {
  const scratch = await mkdtemp(path.join(tmpdir(), "metafab-import-scratch-"));
  const previous = { tmpdir: process.env.TMPDIR, temp: process.env.TEMP };
  process.env.TMPDIR = scratch;
  process.env.TEMP = scratch;
  try {
    return await run(scratch);
  } finally {
    if (previous.tmpdir === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previous.tmpdir;
    if (previous.temp === undefined) delete process.env.TEMP;
    else process.env.TEMP = previous.temp;
    await rm(scratch, { recursive: true, force: true });
  }
}

describe("metafab import", () => {
  test("copies a fab from a local path into an empty repository", async () => {
    const repo = await repoWith();
    const fab = await makeFab(fabFiles());

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(0);
    const config = await readFile(repo.path(".factory", "metafab.yaml"), "utf8");
    expect(config).toContain("agents: [claude]");
    expect(config).toContain(`source: ${fab.root}`);
    expect(config).not.toContain("publish");

    expect(await readFile(repo.path(".gitattributes"), "utf8")).toBe(
      [
        ".factory/** text=auto eol=lf",
        ".claude/skills/** text=auto eol=lf",
        ".agents/skills/** text=auto eol=lf",
        "",
      ].join("\n"),
    );
    expect(await readFile(repo.path(".factory", "factory.yaml"), "utf8")).toBe(
      "format: 1\nname: demo-fab\n\npipeline:\n  - sample-workflow\n",
    );
    expect(await readFile(repo.path(".factory", "workflows", "sample-workflow", "SKILL.md"), "utf8")).toBe(
      skill("sample-workflow"),
    );
    expect(await readFile(repo.path(".factory", "skills", "guide", "SKILL.md"), "utf8")).toBe(
      skill("guide", "Fab body."),
    );
    expect(await readFile(repo.path(".gitignore"), "utf8")).toContain(
      "# metafab:start\n.claude/skills/\n# metafab:end\n",
    );
    expect(await pathExists(repo.path(".claude", "skills", "guide", "SKILL.md"))).toBe(true);
    expect(await pathExists(repo.path(".claude", "skills", "metafab", "SKILL.md"))).toBe(true);

    // The fab's own metafab.yaml and README never travel.
    expect(await pathExists(repo.path(".factory", "README.md"))).toBe(false);

    expect(result.stdout).toContain(`Imported ${fab.root}`);
    expect(result.stdout).toContain("Workflows");
    expect(result.stdout).toContain("Skills");
    // A first import has no local-only factory files to keep.
    expect(result.stdout).not.toContain("Local files kept");
    expect(result.stdout).toContain("Nothing was committed. Review the changes with git diff.");
  });

  test.skipIf(process.platform === "win32")(
    "reports a foreign Git hook warning from the closing build",
    async () => {
      const isolation = await isolateGitConfig();
      try {
        const repo = await repoWith();
        const foreign = "#!/bin/sh\necho foreign\n";
        await writeRepoFiles(repo.root, {
          ".factory/metafab.yaml": "agents: [claude]\ngit-hooks: true\n",
          ".git/hooks/post-merge": foreign,
        });
        const fab = await makeFab(fabFiles());

        const result = await runCli(["import", fab.root, "--agents", "claude", "--json"], {
          cwd: repo.root,
        });

        expect(result.code).toBe(0);
        const problems = parseJson(result).problems as { message: string }[];
        expect(
          problems.some(
            (problem) =>
              problem.message === ".git/hooks/post-merge exists and was not written by Metafab",
          ),
        ).toBe(true);
        expect(await readFile(repo.path(".git", "hooks", "post-merge"), "utf8")).toBe(foreign);
      } finally {
        isolation.restore();
        await rm(isolation.dir, { recursive: true, force: true });
      }
    },
  );

  test.skipIf(process.platform === "win32")(
    "prints the Git hook lines the closing build creates and reports them in JSON",
    async () => {
      const isolation = await isolateGitConfig();
      try {
        const setup = async (): Promise<{ repo: TempRepo; fab: TempRepo }> => {
          const repo = await repoWith();
          await writeRepoFiles(repo.root, {
            ".factory/metafab.yaml": "agents: [claude]\ngit-hooks: true\n",
          });
          return { repo, fab: await makeFab(fabFiles()) };
        };

        const text = await setup();
        const printed = await runCli(["import", text.fab.root, "--agents", "claude"], {
          cwd: text.repo.root,
        });

        expect(printed.code).toBe(0);
        for (const hook of ["post-checkout", "post-merge", "post-rewrite"]) {
          expect(printed.stdout).toContain(`+ git hook ${hook}`);
        }

        const json = await setup();
        const reported = await runCli(
          ["import", json.fab.root, "--agents", "claude", "--json"],
          { cwd: json.repo.root },
        );

        expect(reported.code).toBe(0);
        expect(parseJson(reported).hooks).toEqual([
          { hook: "post-checkout", action: "created" },
          { hook: "post-merge", action: "created" },
          { hook: "post-rewrite", action: "created" },
        ]);
      } finally {
        isolation.restore();
        await rm(isolation.dir, { recursive: true, force: true });
      }
    },
  );

  test("creates no factory.yaml placeholder when the fab has none", async () => {
    const repo = await repoWith();
    const fab = await makeFab({
      ".factory/AGENTS.md": "# Lean fab\n",
      ".factory/skills/guide/SKILL.md": skill("guide"),
    });

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(0);
    expect(await pathExists(repo.path(".factory", "factory.yaml"))).toBe(false);
    expect(await pathExists(repo.path(".factory", "AGENTS.md"))).toBe(true);
    expect(await readFile(repo.path(".factory", "metafab.yaml"), "utf8")).toContain("upstream:");
    expect(await pathExists(repo.path(".gitattributes"))).toBe(true);
    expect(await pathExists(repo.path(".claude", "skills", "guide", "SKILL.md"))).toBe(true);
  });

  test("a differing local file stops the import and lists every conflict", async () => {
    const repo = await repoWith({
      ".factory/factory.yaml": "format: 1\nname: local\n",
      ".factory/skills/guide/SKILL.md": skill("guide", "Local body."),
    });
    const fab = await makeFab(fabFiles("Fab body."));
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stdout).toContain("Import stopped because the incoming fab would replace local files.");
    expect(result.stderr).toContain(".factory/skills/guide/SKILL.md");
    expect(result.stderr).toContain(".factory/factory.yaml");
    expect(await snapshot(repo.root)).toEqual(before);
  });

  test("--force replaces differing local files", async () => {
    const repo = await repoWith({
      ".factory/skills/guide/SKILL.md": skill("guide", "Local body."),
    });
    const fab = await makeFab(fabFiles("Fab body."));

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    expect(await readFile(repo.path(".factory", "skills", "guide", "SKILL.md"), "utf8")).toBe(
      skill("guide", "Fab body."),
    );
  });

  test("an identical local file is not a conflict, even with different line endings", async () => {
    const repo = await repoWith({
      ".factory/skills/guide/SKILL.md": skill("guide", "Fab body.").replace(/\n/g, "\r\n"),
    });
    const fab = await makeFab(fabFiles());

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(0);
  });

  test("an existing upstream stops the import", async () => {
    const repo = await repoWith({
      ".factory/metafab.yaml": [
        "upstream:",
        '  source: "@seasb/fab-mark4"',
        "  requested: ^1.2.0",
        "  version: 1.2.0",
        "",
      ].join("\n"),
    });
    const fab = await makeFab(fabFiles());
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stdout).toBe("This factory already has an upstream\n");
    expect(result.stderr).toContain(".factory/metafab.yaml: error: This factory already has an upstream");
    expect(result.stderr).toContain("fix: Use metafab update or metafab detach");
    expect(await snapshot(repo.root)).toEqual(before);
  });

  test("--json returns the review as structured data", async () => {
    const repo = await repoWith();
    const fab = await makeFab(fabFiles());

    const result = await runCli(["import", fab.root, "--agents", "claude", "--json"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    const payload = parseJson(result);
    expect(payload.ok).toBe(true);
    expect(payload.command).toBe("import");
    expect(payload.exitCode).toBe(0);
    expect(payload.summary).toBeUndefined();
    expect(payload.upstream).toEqual({
      kind: "unversioned",
      source: fab.root,
    });
    const review = payload.review as { title: string; groups: { key: string }[]; footer: string };
    expect(review.title).toBe(`Imported ${fab.root}`);
    expect(review.groups.map((group) => group.key)).toContain("workflows");
    expect(review.groups.map((group) => group.key)).toContain("skills");
    expect(review.footer).toBe("Nothing was committed. Review the changes with git diff.");
  });

  test("an invalid fab leaves git status clean", async () => {
    const repo = await repoWith({ "README.md": "# Repository\n" });
    await commitInitial(repo.root);

    const fab = await makeFab({
      ".factory/skills/broken/SKILL.md": "# Broken\n",
    });

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(4);
    expect(await runGitIn(repo.root, ["status", "--porcelain"])).toBe("");
    expect(await pathExists(repo.path(".factory"))).toBe(false);
  });

  test("a failing fetch leaves git status clean", async () => {
    const repo = await repoWith({ "README.md": "# Repository\n" });
    await commitInitial(repo.root);

    const result = await runCli(
      ["import", path.join(repo.root, "missing-fab"), "--agents", "claude"],
      { cwd: repo.root },
    );

    expect(result.code).toBe(3);
    expect(await runGitIn(repo.root, ["status", "--porcelain"])).toBe("");
  });

  test("import without a source fails", async () => {
    const repo = await repoWith();

    const result = await runCli(["import", "--json"], { cwd: repo.root });

    expect(result.code).toBe(1);
    const payload = parseJson(result);
    expect(payload.problems).toEqual([
      {
        level: "error",
        file: "metafab",
        message: "The import command requires a source.",
        fix: "Run metafab import <source>",
      },
    ]);
  });
});

describe("adoption during import", () => {
  test("requires --adopt without a terminal and changes nothing", async () => {
    const repo = await repoWith({ ".claude/skills/release/SKILL.md": skill("release") });
    const fab = await makeFab(fabFiles());
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude", "--json"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(2);
    const required = parseJson(result).required as Record<string, unknown>[];
    expect(required[0]!.flag).toBe("--adopt");
    expect(required[0]!.moves).toEqual([
      {
        name: "release",
        from: [".claude/skills/release"],
        to: ".factory/skills/release",
      },
    ]);
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await pathExists(repo.path(".factory"))).toBe(false);
  });

  test("--adopt moves an existing skill and builds it beside the fab", async () => {
    const repo = await repoWith({ ".claude/skills/release/SKILL.md": skill("release") });
    const fab = await makeFab(fabFiles());

    const result = await runCli(["import", fab.root, "--agents", "claude", "--adopt"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    expect(await readFile(repo.path(".factory", "skills", "release", "SKILL.md"), "utf8")).toBe(
      skill("release"),
    );
    expect(await pathExists(repo.path(".claude", "skills", "release", "SKILL.md"))).toBe(true);
    // An adopted skill is listed as added, not as a local file kept.
    expect(result.stdout).not.toContain("Local files kept");
  });

  test("refuses an incoming workflow name before any write", async () => {
    const repo = await repoWith({ ".claude/skills/x/SKILL.md": skill("x") });
    const fab = await makeFab({
      ".factory/factory.yaml": "format: 3\nname: demo-fab\n",
      ".factory/workflows/x.md": "---\ndescription: Workflow x.\n---\n\n# X\n",
    });
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude", "--adopt"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain('Skill "x" already exists in the incoming fab');
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await pathExists(repo.path(".factory"))).toBe(false);
  });

  test("an adopted skill that overlaps the fab follows the conflict rule", async () => {
    const repo = await repoWith({
      ".claude/skills/release/SKILL.md": skill("release", "Adopted body."),
    });
    const fab = await makeFab({
      ...fabFiles(),
      ".factory/skills/release/SKILL.md": skill("release", "Fab body."),
    });
    const before = await snapshot(repo.root);

    const stopped = await runCli(["import", fab.root, "--agents", "claude", "--adopt"], {
      cwd: repo.root,
    });

    expect(stopped.code).toBe(5);
    expect(stopped.stderr).toContain(".claude/skills/release/SKILL.md");
    expect(await snapshot(repo.root)).toEqual(before);

    const forced = await runCli(
      ["import", fab.root, "--agents", "claude", "--adopt", "--force"],
      { cwd: repo.root },
    );

    expect(forced.code).toBe(0);
    expect(await readFile(repo.path(".factory", "skills", "release", "SKILL.md"), "utf8")).toBe(
      skill("release", "Fab body."),
    );
    // The adopted copy moved into the factory and was then replaced by the fab.
    expect(await readFile(repo.path(".claude", "skills", "release", "SKILL.md"), "utf8")).toContain(
      "Generated by metafab build",
    );
  });

  test("an adopted skill identical to the fab needs no --force", async () => {
    const repo = await repoWith({ ".claude/skills/release/SKILL.md": skill("release") });
    const fab = await makeFab({
      ...fabFiles(),
      ".factory/skills/release/SKILL.md": skill("release"),
    });

    const result = await runCli(["import", fab.root, "--agents", "claude", "--adopt"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    expect(await readFile(repo.path(".factory", "skills", "release", "SKILL.md"), "utf8")).toBe(
      skill("release"),
    );
  });
});

describe("local files kept, not in the fab", () => {
  /** A factory with a README, a skill and an AGENTS.md the fab does not have. */
  async function repoWithLocalOnlyFiles(): Promise<TempRepo> {
    return repoWith({
      ".factory/README.md": "# Local factory README\n",
      ".factory/skills/local/SKILL.md": skill("local"),
      ".factory/AGENTS.md": "# Local agents\n",
    });
  }

  test("--force lists the local factory files the fab does not have", async () => {
    const repo = await repoWithLocalOnlyFiles();
    const fab = await makeFab(fabFiles());

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    const rendered = result.stdout.split("\n");
    const heading = rendered.indexOf("Local files kept, not in the fab");
    expect(heading).toBeGreaterThan(-1);
    expect(rendered.slice(heading + 1, heading + 3)).toEqual([
      "  README.md",
      "  skills/local/SKILL.md",
    ]);
    // The fab replaced AGENTS.md, and metafab.yaml is configuration.
    expect(rendered).not.toContain("  AGENTS.md");
    expect(rendered).not.toContain("  metafab.yaml");
  });

  test("--json returns the kept group as bare paths", async () => {
    const repo = await repoWithLocalOnlyFiles();
    const fab = await makeFab(fabFiles());

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force", "--json"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    const review = parseJson(result).review as {
      groups: { key: string; heading: string; entries: { path: string }[] }[];
    };
    expect(review.groups.find((group) => group.key === "kept")).toEqual({
      key: "kept",
      heading: "Local files kept, not in the fab",
      entries: [{ path: "README.md" }, { path: "skills/local/SKILL.md" }],
    });
  });

  test("--force does not list a local file the fab's file replaced", async () => {
    const repo = await repoWith({ ".factory/templates/x/local.md": "local\n" });
    const fab = await makeFab({ ...fabFiles(), ".factory/templates/x": "fab\n" });

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    // The fab's file replaced the local directory, so its file no longer exists:
    // the change list reports the removal, and the kept list names nothing.
    expect(await readFile(repo.path(".factory", "templates", "x"), "utf8")).toBe("fab\n");
    expect(result.stdout).not.toContain("Local files kept");
  });
});

describe("temporary fetch directories", () => {
  test("a successful import from a local path removes its fetch directory", async () => {
    const repo = await repoWith();
    const fab = await makeFab(fabFiles());

    const result = await withScratchTemp(async (scratch) => {
      const run = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });
      expect(await readdir(scratch)).toEqual([]);
      return run;
    });

    expect(result.code).toBe(0);
  });

  test("a file conflict stops the import and removes its fetch directory", async () => {
    const repo = await repoWith({
      ".factory/skills/guide/SKILL.md": skill("guide", "Local body."),
    });
    const fab = await makeFab(fabFiles("Fab body."));

    const result = await withScratchTemp(async (scratch) => {
      const run = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });
      expect(await readdir(scratch)).toEqual([]);
      return run;
    });

    expect(result.code).toBe(5);
  });

  test("exit 2 for adoption consent removes its fetch directory", async () => {
    const repo = await repoWith({ ".claude/skills/release/SKILL.md": skill("release") });
    const fab = await makeFab(fabFiles());

    const result = await withScratchTemp(async (scratch) => {
      const run = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });
      expect(await readdir(scratch)).toEqual([]);
      return run;
    });

    expect(result.code).toBe(2);
  });
});

describe("import into an existing factory", () => {
  test("keeps local files the fab does not carry and records the upstream", async () => {
    const repo = await repoWith({
      ".factory/factory.yaml": "format: 1\nname: local\n",
      ".factory/local-note.md": "Local note\n",
    });
    const fab = await makeFab(fabFiles());

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    expect(await readFile(repo.path(".factory", "local-note.md"), "utf8")).toBe("Local note\n");
    expect(await readFile(repo.path(".factory", "factory.yaml"), "utf8")).toContain("name: demo-fab");
  });
});

describe("copying a fab", () => {
  test("keeps file modes and symlinks", async () => {
    const repo = await repoWith();
    const fab = await makeFab(fabFiles());
    await writeRepoFiles(fab.root, {
      ".factory/scripts/run.sh": "#!/bin/sh\necho run\n",
      ".factory/notes.md": "notes\n",
    });
    await chmod(fab.path(".factory", "scripts", "run.sh"), 0o755);
    await symlink("notes.md", fab.path(".factory", "notes-link.md"));

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(0);
    // Windows has no executable bit: file modes are not meaningful there, so
    // only content and links are compared.
    if (process.platform !== "win32") {
      expect((await stat(repo.path(".factory", "scripts", "run.sh"))).mode & 0o111).not.toBe(0);
    }
    expect(await readlink(repo.path(".factory", "notes-link.md"))).toBe("notes.md");
  });
});

describe("preflight before writing", () => {
  test("a directory named metafab.yaml gives the import fix line and writes nothing", async () => {
    const repo = await repoWith({ ".factory/factory.yaml": "format: 1\nname: demo\n" });
    await mkdir(repo.path(".factory", "metafab.yaml"));
    await writeRepoFiles(repo.root, { ".factory/metafab.yaml/keep.txt": "" });
    const fab = await makeFab(fabFiles());
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Cannot read file .factory/metafab.yaml");
    expect(result.stderr).toContain("Restore the file, then run metafab import again");
    expect(await snapshot(repo.root)).toEqual(before);
  });

  test("an incoming symlink over a local file or directory is a conflict", async () => {
    const repo = await repoWith({
      ".factory/notes-link.md/keep.txt": "keep\n",
      ".factory/notes-file.md": "local file\n",
    });
    const fab = await makeFab(fabFiles());
    await writeRepoFiles(fab.root, { ".factory/notes.md": "notes\n" });
    await symlink("notes.md", fab.path(".factory", "notes-link.md"));
    await symlink("notes.md", fab.path(".factory", "notes-file.md"));
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain("would replace .factory/notes-link.md with a different kind of entry");
    expect(result.stderr).toContain(".factory/notes-file.md");
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await readFile(repo.path(".factory", "notes-link.md", "keep.txt"), "utf8")).toBe("keep\n");
  });

  test("an incoming file over an empty local directory is a conflict", async () => {
    const repo = await repoWith();
    await mkdir(repo.path(".factory", "templates", "empty"), { recursive: true });
    const fab = await makeFab({ ...fabFiles(), ".factory/templates/empty": "fab file\n" });
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain("would replace .factory/templates/empty with a different kind of entry");
    expect((await stat(repo.path(".factory", "templates", "empty"))).isDirectory()).toBe(true);
    expect(await snapshot(repo.root)).toEqual(before);
  });

  test("a case-only path clash is a conflict, even with identical content", async () => {
    const repo = await repoWith({
      ".factory/templates/note.md": "local\n",
      ".factory/skills/Guide/SKILL.md": skill("guide"),
    });
    const fab = await makeFab({
      ...fabFiles(),
      ".factory/templates/Note.md": "fab\n",
    });
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain(".factory/templates/note.md");
    expect(result.stderr).toContain(".factory/skills/Guide/SKILL.md");
    expect(result.stderr).toContain(
      "The incoming fab writes templates/Note.md, which differs only in case from .factory/templates/note.md",
    );
    expect(result.stderr).toContain(
      "fix: Keep the local file, or run metafab import --force to replace it",
    );
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await readFile(repo.path(".factory", "templates", "note.md"), "utf8")).toBe("local\n");
  });

  test("a case-only directory clash is a conflict, even when the local directory is empty", async () => {
    const repo = await repoWith();
    await mkdir(repo.path(".factory", "Templates"), { recursive: true });
    const fab = await makeFab({ ...fabFiles(), ".factory/templates/note.md": "fab\n" });
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain(".factory/Templates");
    expect(result.stderr).toContain("differs only in case");
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await readdir(repo.path(".factory"))).toEqual(["Templates"]);
  });

  test("a case-only directory clash keeps a non-empty local directory", async () => {
    const repo = await repoWith({ ".factory/Templates/keep.md": "keep\n" });
    const fab = await makeFab({ ...fabFiles(), ".factory/templates/note.md": "fab\n" });
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain(".factory/Templates");
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await readdir(repo.path(".factory"))).toEqual(["Templates"]);
    expect(await readdir(repo.path(".factory", "Templates"))).toEqual(["keep.md"]);
  });

  test("a nested case-only directory clash is a conflict", async () => {
    const repo = await repoWith();
    await mkdir(repo.path(".factory", "skills", "Demo"), { recursive: true });
    const fab = await makeFab({ ...fabFiles(), ".factory/skills/demo/refs/x.md": "x\n" });
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain(".factory/skills/Demo");
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await readdir(repo.path(".factory", "skills"))).toEqual(["Demo"]);
  });

  test("an incoming path under a local directory with the same spelling imports", async () => {
    const repo = await repoWith({ ".factory/templates/keep.md": "keep\n" });
    const fab = await makeFab({ ...fabFiles(), ".factory/templates/note.md": "fab\n" });

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(0);
    expect(await readFile(repo.path(".factory", "templates", "keep.md"), "utf8")).toBe("keep\n");
    expect(await readFile(repo.path(".factory", "templates", "note.md"), "utf8")).toBe("fab\n");
  });

  test("--force imports a case-only directory clash the way it does a case-only file clash", async () => {
    const repo = await repoWith();
    await mkdir(repo.path(".factory", "Templates"), { recursive: true });
    const fab = await makeFab({ ...fabFiles(), ".factory/templates/note.md": "fab\n" });

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    // --force realigns the local directory to the fab's spelling before the
    // copy, so the result is the same on every filesystem.
    expect((await readdir(repo.path(".factory"))).filter((name) => name.toLowerCase() === "templates")).toEqual([
      "templates",
    ]);
    expect(await readFile(repo.path(".factory", "templates", "note.md"), "utf8")).toBe("fab\n");
  });

  test("a case-only directory clash with three incoming files gives one problem", async () => {
    const repo = await repoWith();
    await mkdir(repo.path(".factory", "Templates"), { recursive: true });
    const fab = await makeFab({
      ...fabFiles(),
      ".factory/templates/one.md": "one\n",
      ".factory/templates/two.md": "two\n",
      ".factory/templates/three.md": "three\n",
    });

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain(
      "The incoming fab writes templates, which differs only in case from .factory/Templates",
    );
    expect(result.stderr).not.toContain("templates/one.md, which differs only in case");
    expect((result.stderr.match(/differs only in case/g) ?? []).length).toBe(1);
  });

  test.skipIf(process.platform === "darwin" || process.platform === "win32")(
    "two local entries that fold to one incoming path are refused, even with --force",
    async () => {
      const repo = await repoWith({
        ".factory/Skills/one.md": "one\n",
        ".factory/skills/two.md": "two\n",
      });
      const fab = await makeFab({ ...fabFiles(), ".factory/SKILLS/a.md": "a\n" });
      const before = await snapshot(repo.root);

      const result = await runCli(
        ["import", fab.root, "--agents", "claude", "--force"],
        { cwd: repo.root },
      );

      expect(result.code).toBe(5);
      expect(result.stderr).toContain(
        "The incoming fab writes SKILLS, but these local entries differ only in case: .factory/Skills, .factory/skills",
      );
      expect(result.stderr).toContain(
        "fix: Move all but one of the local entries away, then run metafab import again",
      );
      expect(result.stderr).not.toContain("SKILLS/a.md, but these local entries");
      expect(await snapshot(repo.root)).toEqual(before);
      expect(await pathExists(repo.path(".factory", "SKILLS"))).toBe(false);
    },
  );

  test("an incoming ancestor that is a local file is a conflict", async () => {
    const repo = await repoWith({ ".factory/templates": "local file\n" });
    const fab = await makeFab({ ...fabFiles(), ".factory/templates/note.md": "fab\n" });
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain("would replace .factory/templates with a different kind of entry");
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await readFile(repo.path(".factory", "templates"), "utf8")).toBe("local file\n");
  });

  test("a case-only clash with an incoming empty directory is a conflict", async () => {
    const repo = await repoWith();
    await mkdir(repo.path(".factory", "Templates"), { recursive: true });
    const fab = await makeFab(fabFiles());
    await mkdir(fab.path(".factory", "templates"), { recursive: true });
    const before = await snapshot(repo.root);

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain(".factory/Templates");
    expect(await snapshot(repo.root)).toEqual(before);
    expect(await readdir(repo.path(".factory"))).toEqual(["Templates"]);
  });

  test("a build conflict stops the import before any write", async () => {
    const repo = await repoWith({ "README.md": "# Repository\n" });
    await writeRepoFiles(repo.root, { "gitignore.txt": "" });
    await symlink("gitignore.txt", repo.path(".gitignore"));
    await commitInitial(repo.root);
    const fab = await makeFab(fabFiles());

    const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

    expect(result.code).toBe(5);
    expect(result.stderr).toContain(".gitignore");
    expect(await pathExists(repo.path(".factory"))).toBe(false);
    expect(await runGitIn(repo.root, ["status", "--porcelain"])).toBe("");
  });

  test("a global --json before the command runs import in JSON mode", async () => {
    const repo = await repoWith();
    const fab = await makeFab(fabFiles());

    const result = await runCli(["--json", "import", fab.root], { cwd: repo.root });

    expect(result.code).toBe(0);
    const payload = parseJson(result);
    expect(payload.command).toBe("import");
    expect(payload.upstream).toEqual({ kind: "unversioned", source: fab.root });
    expect(payload.review).toBeDefined();
    // JSON mode is non-interactive: no target prompt waited for input.
    expect(await pathExists(repo.path(".claude", "skills", "guide", "SKILL.md"))).toBe(true);
    expect(await pathExists(repo.path(".agents", "skills", "guide", "SKILL.md"))).toBe(true);
  });
});

describe("import --force realignment", () => {
  test("renames a case-only directory and keeps a local-only file inside it", async () => {
    const repo = await repoWith({
      ".factory/Skills/guide/SKILL.md": skill("guide", "Local body."),
      ".factory/Skills/local-only.md": "local only\n",
    });
    const fab = await makeFab(fabFiles("Fab body."));

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    expect((await readdir(repo.path(".factory"))).filter((name) => name.toLowerCase() === "skills")).toEqual([
      "skills",
    ]);
    expect(await readFile(repo.path(".factory", "skills", "guide", "SKILL.md"), "utf8")).toBe(
      skill("guide", "Fab body."),
    );
    expect(await readFile(repo.path(".factory", "skills", "local-only.md"), "utf8")).toBe(
      "local only\n",
    );
    // The kept list is read after the realignment, so it names the new spelling.
    const rendered = result.stdout.split("\n");
    const heading = rendered.indexOf("Local files kept, not in the fab");
    expect(rendered.slice(heading + 1, heading + 2)).toEqual(["  skills/local-only.md"]);
  });

  test("renames a case-only skill directory to the fab's spelling", async () => {
    const repo = await repoWith({
      ".factory/skills/Plan/SKILL.md": skill("plan", "Local body."),
    });
    const fab = await makeFab({
      ...fabFiles(),
      ".factory/skills/plan/SKILL.md": skill("plan", "Fab body."),
    });

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    expect(await readdir(repo.path(".factory", "skills"))).toContain("plan");
    expect(await readdir(repo.path(".factory", "skills"))).not.toContain("Plan");
    expect(await readFile(repo.path(".factory", "skills", "plan", "SKILL.md"), "utf8")).toBe(
      skill("plan", "Fab body."),
    );
  });

  test("replaces a local file where the fab has a directory", async () => {
    const repo = await repoWith({ ".factory/skills": "local file\n" });
    const fab = await makeFab({ ...fabFiles(), ".factory/skills/extra.md": "extra\n" });

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    expect((await stat(repo.path(".factory", "skills"))).isDirectory()).toBe(true);
    expect(await readFile(repo.path(".factory", "skills", "extra.md"), "utf8")).toBe("extra\n");
    expect(await readFile(repo.path(".factory", "skills", "guide", "SKILL.md"), "utf8")).toBe(
      skill("guide", "Fab body."),
    );
  });

  test("a declined import renames nothing", async () => {
    const repo = await repoWith({
      ".factory/skills/Plan/SKILL.md": skill("plan", "Local body."),
      ".claude/skills/release/SKILL.md": skill("release"),
    });
    const fab = await makeFab({
      ...fabFiles(),
      ".factory/skills/plan/SKILL.md": skill("plan", "Fab body."),
    });

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
      tty: true,
      stdin: Readable.from(["n\n"]),
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Adoption declined");
    expect(await readdir(repo.path(".factory", "skills"))).toEqual(["Plan"]);
    expect(await readFile(repo.path(".factory", "skills", "Plan", "SKILL.md"), "utf8")).toBe(
      skill("plan", "Local body."),
    );
  });

  test("renames an empty local directory to the fab's spelling of an empty directory", async () => {
    const repo = await repoWith();
    await mkdir(repo.path(".factory", "docs"), { recursive: true });
    const fab = await makeFab(fabFiles());
    await mkdir(fab.path(".factory", "Docs"), { recursive: true });

    const result = await runCli(["import", fab.root, "--agents", "claude", "--force"], {
      cwd: repo.root,
    });

    expect(result.code).toBe(0);
    expect((await readdir(repo.path(".factory"))).filter((name) => name.toLowerCase() === "docs")).toEqual([
      "Docs",
    ]);
  });

  test.skipIf(process.platform === "win32")(
    "a dangling .gitattributes link is refused before any write",
    async () => {
      const repo = await repoWith();
      await symlink("missing-attributes", repo.path(".gitattributes"));
      const fab = await makeFab(fabFiles());
      const before = await snapshot(repo.root);

      const result = await runCli(["import", fab.root, "--agents", "claude"], { cwd: repo.root });

      expect(result.code).toBe(1);
      expect(result.stderr).toContain(
        ".gitattributes is a symbolic link, so metafab import will not write through it",
      );
      expect(result.stderr).toContain("Replace it with a regular file, then run metafab import again");
      expect(await snapshot(repo.root)).toEqual(before);
      expect(await pathExists(repo.path(".factory"))).toBe(false);
      expect(await pathExists(repo.path("missing-attributes"))).toBe(false);
    },
  );
});
