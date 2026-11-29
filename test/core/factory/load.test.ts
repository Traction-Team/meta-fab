import { chmod, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { planBuild } from "../../../src/core/build/index.js";
import { loadConfig } from "../../../src/core/config/load.js";
import { findSkill, loadFactory, workflows } from "../../../src/core/factory/index.js";
import { makeRepo } from "../../helpers/makeRepo.js";

const FIXTURES = fileURLToPath(new URL("../../fixtures/factories/", import.meta.url));
const AUTOMATION_FIXTURES = fileURLToPath(new URL("../../fixtures/automations/", import.meta.url));

const SKILL = `---
name: demo
description: Demo skill. Use when testing.
---

# Demo

Body.
`;

function workflowFile(description = "Do the thing."): string {
  return `---
description: ${description}
---

# Do the thing

Body.
`;
}

function skillSource(name: string, description = "A skill."): string {
  return `---
name: ${name}
description: ${description}
---

# ${name}
`;
}

/** The plan's discovery fixture: both workflow-file forms, a skill and a pair. */
const WORKFLOW_FILES = {
  ".factory/workflows/a.md": workflowFile("Workflow a."),
  ".factory/workflows/b/workflow.md": workflowFile("Workflow b."),
  ".factory/workflows/b/notes.md": "# Notes\n\nSupporting text.\n",
  ".factory/workflows/c/SKILL.md": skillSource("c"),
  ".factory/workflows/d/workflow.md": workflowFile("Workflow d."),
  ".factory/workflows/d/SKILL.md": skillSource("d"),
};

describe("loadFactory", () => {
  test("an empty .factory is valid and has no skills", async () => {
    const factory = await loadFactory(path.join(FIXTURES, "empty"));

    expect(factory.problems).toEqual([]);
    expect(factory.skills).toEqual([]);
    expect(factory.factoryYaml).toBeUndefined();
    expect(factory.agentsMd).toBeUndefined();
  });

  test("loads the mark4-like factory", async () => {
    const factory = await loadFactory(path.join(FIXTURES, "mark4-like"));

    expect(factory.problems).toEqual([]);
    expect(factory.skills).toHaveLength(8);
    expect(factory.factoryYaml?.name).toBe("mark4");
    expect(factory.factoryYaml?.pipeline).toHaveLength(6);
    expect(factory.agentsMd).toContain("# Mark4 factory");

    const review = findSkill(factory, "review-slice");
    expect(review?.group).toBe("workflows");
    expect(review?.isWorkflow).toBe(true);
    expect(review?.title).toBe("Review slice");

    const security = findSkill(factory, "security");
    expect(security?.group).toBe("review");
    expect(security?.isWorkflow).toBe(false);

    expect(workflows(factory).map((skill) => skill.name)).toEqual([
      "build-slice",
      "file-work",
      "finish-slice",
      "plan-feature",
      "review-slice",
      "triage-ideas",
    ]);
  });

  test("a missing factory.yaml is valid", async () => {
    const repo = await makeRepo({ ".factory/skills/demo/SKILL.md": SKILL });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.problems).toEqual([]);
      expect(factory.factoryYaml).toBeUndefined();
      expect(factory.skills).toHaveLength(1);
    } finally {
      await repo.cleanup();
    }
  });

  test("an empty factory.yaml reports missing format and name", async () => {
    const repo = await makeRepo({ ".factory/factory.yaml": "" });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.factoryYaml).toBeUndefined();
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/factory.yaml",
          line: 1,
          message: 'factory.yaml is missing "format"',
          fix: "Add format: 1",
        },
        {
          level: "error",
          file: ".factory/factory.yaml",
          line: 1,
          message: 'factory.yaml is missing "name"',
          fix: "Add a name field",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });

  test("reports pipeline problems even when factory.yaml is invalid", async () => {
    const repo = await makeRepo({
      ".factory/factory.yaml": "format: 4\nname: mark4\npipeline:\n  - nope\n",
    });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.factoryYaml).toBeUndefined();
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/factory.yaml",
          line: 1,
          message: '"format" must be 1, 2 or 3',
          fix: "Set format: 3 to use workflow files, or format: 2 for env and skills, or format: 1",
        },
        {
          level: "error",
          file: ".factory/factory.yaml",
          line: 4,
          message: 'Pipeline names unknown workflow "nope"',
          fix: "Add it under .factory/workflows/ or remove the entry",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });

  test("reports an unresolved alias as a grammar problem", async () => {
    const repo = await makeRepo({
      ".factory/factory.yaml": "format: 1\nname: mark4\npipeline:\n  - review-slice: *missing\n",
    });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.factoryYaml).toBeUndefined();
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/factory.yaml",
          line: 4,
          message: "Alias *missing has no anchor",
          fix: "Remove the alias or define its anchor before it",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });

  test("reports a factory.yaml that aliases one anchor too often", async () => {
    const aliases = Array.from({ length: 120 }, (_, index) => `  - workflow-${index}: *gate`);
    const repo = await makeRepo({
      ".factory/factory.yaml": [
        "format: 1",
        "name: mark4",
        "pipeline:",
        "  - review-slice: &gate { stop: Wait for approval }",
        ...aliases,
      ].join("\n"),
    });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.factoryYaml).toBeUndefined();
      expect(factory.problems).toHaveLength(1);
      expect(factory.problems[0]).toMatchObject({
        level: "error",
        file: ".factory/factory.yaml",
        line: 104,
        message: "Alias *gate is aliased too many times",
        fix: "Use the anchor fewer times or write the values out",
      });
    } finally {
      await repo.cleanup();
    }
  });

  test("reports a dangling alias in skill frontmatter and skips the skill", async () => {
    const source = "---\nname: demo\ndescription: *missing\n---\n\n# Demo\n";
    const repo = await makeRepo({ ".factory/skills/demo/SKILL.md": source });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.skills).toEqual([]);
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/skills/demo/SKILL.md",
          line: 3,
          message: "Alias *missing has no anchor",
          fix: "Remove the alias or define its anchor before it",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });

  test("reports a self-referencing alias in skill frontmatter and skips the skill", async () => {
    const source = "---\nname: demo\ndescription: Demo.\ntags: &t [*t]\n---\n\n# Demo\n";
    const repo = await makeRepo({ ".factory/skills/demo/SKILL.md": source });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.skills).toEqual([]);
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/skills/demo/SKILL.md",
          line: 4,
          message: "Alias *t refers to itself",
          fix: "Remove the alias or write the values out",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });

  test("reports a SKILL.md directly in .factory", async () => {
    const repo = await makeRepo({ ".factory/SKILL.md": SKILL });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.skills).toEqual([]);
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/SKILL.md",
          line: 1,
          message: "SKILL.md must live inside a skill directory",
          fix: "Move it into a directory such as .factory/skills/<name>/SKILL.md",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });

  test("a CRLF SKILL.md gives the same result as its LF version", async () => {
    const lf = await makeRepo({ ".factory/skills/demo/SKILL.md": SKILL });
    const crlf = await makeRepo({ ".factory/skills/demo/SKILL.md": SKILL.replace(/\n/g, "\r\n") });
    try {
      const lfFactory = await loadFactory(lf.root);
      const crlfFactory = await loadFactory(crlf.root);

      expect(lfFactory.problems).toEqual([]);
      expect(crlfFactory.problems).toEqual([]);
      expect(crlfFactory.skills[0]?.frontmatter).toEqual(lfFactory.skills[0]?.frontmatter);
      expect(crlfFactory.skills[0]?.title).toBe(lfFactory.skills[0]?.title);
      expect(crlfFactory.skills[0]?.frontmatterLines).toEqual(lfFactory.skills[0]?.frontmatterLines);
    } finally {
      await lf.cleanup();
      await crlf.cleanup();
    }
  });

  test("ignores headings inside fenced code blocks when reading the title", async () => {
    const source = [
      "---",
      "name: demo",
      "description: Demo skill.",
      "---",
      "",
      "~~~markdown",
      "# Not the title",
      "~~~",
      "",
      "# Real title",
      "",
    ].join("\n");
    const repo = await makeRepo({ ".factory/skills/demo/SKILL.md": source });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.problems).toEqual([]);
      expect(factory.skills[0]?.title).toBe("Real title");
    } finally {
      await repo.cleanup();
    }
  });

  test("ignores an indented code block when reading the title", async () => {
    const source = [
      "---",
      "name: demo",
      "description: Demo skill.",
      "---",
      "",
      "    ```",
      "",
      "# Real title",
      "",
    ].join("\n");
    const repo = await makeRepo({ ".factory/skills/demo/SKILL.md": source });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.problems).toEqual([]);
      expect(factory.skills[0]?.title).toBe("Real title");
    } finally {
      await repo.cleanup();
    }
  });

  test("preserves unknown frontmatter fields", async () => {
    const source = `---
name: demo
description: Demo skill.
allowed-tools:
  - Read
  - Write
---

# Demo
`;
    const repo = await makeRepo({ ".factory/skills/demo/SKILL.md": source });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.problems).toEqual([]);
      expect(factory.skills[0]?.frontmatter["allowed-tools"]).toEqual(["Read", "Write"]);
    } finally {
      await repo.cleanup();
    }
  });

  test("returns AGENTS.md with LF line endings", async () => {
    const repo = await makeRepo({ ".factory/AGENTS.md": "# Rules\r\nNo secrets.\r\n" });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.agentsMd).toBe("# Rules\nNo secrets.\n");
    } finally {
      await repo.cleanup();
    }
  });
});

const cannotTestPermissions = process.platform === "win32" || process.getuid?.() === 0;

describe("loadFactory filesystem errors", () => {
  test.skipIf(cannotTestPermissions)("reports an unreadable factory.yaml and leaves it unset", async () => {
    const repo = await makeRepo({ ".factory/factory.yaml": "format: 1\nname: demo\n" });
    const file = repo.path(".factory", "factory.yaml");
    try {
      await chmod(file, 0o000);
      const factory = await loadFactory(repo.root);

      expect(factory.factoryYaml).toBeUndefined();
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/factory.yaml",
          line: 1,
          message: "Cannot read file .factory/factory.yaml",
          fix: "Check its permissions or restore the file",
        },
      ]);
    } finally {
      await chmod(file, 0o644);
      await repo.cleanup();
    }
  });

  test.skipIf(cannotTestPermissions)("reports an unreadable AGENTS.md and leaves it unset", async () => {
    const repo = await makeRepo({ ".factory/AGENTS.md": "# Rules\n" });
    const file = repo.path(".factory", "AGENTS.md");
    try {
      await chmod(file, 0o000);
      const factory = await loadFactory(repo.root);

      expect(factory.agentsMd).toBeUndefined();
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/AGENTS.md",
          line: 1,
          message: "Cannot read file .factory/AGENTS.md",
          fix: "Check its permissions or restore the file",
        },
      ]);
    } finally {
      await chmod(file, 0o644);
      await repo.cleanup();
    }
  });

  test.skipIf(cannotTestPermissions)("reports an unreadable skills directory and loads no skills", async () => {
    const repo = await makeRepo({ ".factory/skills/demo/SKILL.md": SKILL });
    const directory = repo.path(".factory", "skills");
    try {
      await chmod(directory, 0o000);
      const factory = await loadFactory(repo.root);

      expect(factory.skills).toEqual([]);
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/skills",
          line: 1,
          message: "Cannot read directory .factory/skills",
          fix: "Check its permissions or restore the directory",
        },
      ]);
    } finally {
      await chmod(directory, 0o755);
      await repo.cleanup();
    }
  });

  test.skipIf(cannotTestPermissions)("reports an unreadable SKILL.md and skips the skill", async () => {
    const repo = await makeRepo({ ".factory/skills/demo/SKILL.md": SKILL });
    const file = repo.path(".factory", "skills", "demo", "SKILL.md");
    try {
      await chmod(file, 0o000);
      const factory = await loadFactory(repo.root);

      expect(factory.skills).toEqual([]);
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/skills/demo/SKILL.md",
          line: 1,
          message: "Cannot read file .factory/skills/demo/SKILL.md",
          fix: "Check its permissions or restore the file",
        },
      ]);
    } finally {
      await chmod(file, 0o644);
      await repo.cleanup();
    }
  });

  test("reports a factory.yaml that is not a regular file", async () => {
    const repo = await makeRepo({});
    const file = repo.path(".factory", "factory.yaml");
    try {
      await mkdir(file, { recursive: true });
      const factory = await loadFactory(repo.root);

      expect(factory.factoryYaml).toBeUndefined();
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/factory.yaml",
          line: 1,
          message: ".factory/factory.yaml is not a regular file",
          fix: "Replace it with a regular file",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });
});

describe("automations", () => {
  test("a format 1 factory keeps skills below automations/ and warns once", async () => {
    const factory = await loadFactory(path.join(AUTOMATION_FIXTURES, "format-1"));

    expect(factory.automations).toBeUndefined();
    expect(factory.skills.map((skill) => skill.name)).toEqual(["foo"]);
    expect(factory.problems).toEqual([
      {
        level: "warning",
        file: ".factory/automations",
        line: 1,
        message: ".factory/automations/ needs format: 2",
        fix: "Set format: 2 in .factory/factory.yaml",
      },
    ]);
  });

  test("a format 1 factory installs a skill below automations/", async () => {
    const factory = await loadFactory(path.join(AUTOMATION_FIXTURES, "format-1"));
    const config = await loadConfig(factory.dir);
    const plan = await planBuild(factory, config, "2.0.0");

    expect(plan.writes.map((write) => write.path)).toEqual(
      expect.arrayContaining([".claude/skills/foo/SKILL.md", ".agents/skills/foo/SKILL.md"]),
    );
  });

  test("a format 2 factory does not discover a skill below automations/", async () => {
    const factory = await loadFactory(path.join(AUTOMATION_FIXTURES, "skill-below"));

    expect(factory.skills).toEqual([]);
    expect(factory.problems.map((problem) => problem.message)).toEqual([
      "SKILL.md is not allowed below .factory/automations/",
    ]);
    expect(factory.automations?.list.map((automation) => automation.name)).toEqual(["intake"]);
  });

  test("a format 1 factory with an empty automations/ gets no warning", async () => {
    const repo = await makeRepo({
      ".factory/factory.yaml": "format: 1\nname: demo\n",
      ".factory/automations/.gitkeep": "",
    });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.problems).toEqual([]);
    } finally {
      await repo.cleanup();
    }
  });
});

describe("workflow files", () => {
  test("a format 3 factory discovers both forms and keeps workflow skills", async () => {
    const repo = await makeRepo({
      ...WORKFLOW_FILES,
      ".factory/factory.yaml": "format: 3\nname: demo\npipeline:\n  - a\n  - b\n  - c\n  - d\n",
    });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.problems).toEqual([]);
      expect(factory.skills.map((skill) => skill.name)).toEqual(["c", "d"]);
      expect(factory.workflows.map((workflow) => workflow.name)).toEqual(["a", "b", "c", "d"]);
      expect(workflows(factory)).toBe(factory.workflows);

      const a = factory.workflows.find((workflow) => workflow.name === "a");
      expect(a?.file).toBe(".factory/workflows/a.md");
      expect(a?.description).toBe("Workflow a.");
      expect(a?.skill).toBeUndefined();

      const b = factory.workflows.find((workflow) => workflow.name === "b");
      expect(b?.file).toBe(".factory/workflows/b/workflow.md");
      expect(b?.description).toBe("Workflow b.");
      expect(b?.skill).toBeUndefined();

      const c = factory.workflows.find((workflow) => workflow.name === "c");
      expect(c?.file).toBe(".factory/workflows/c/SKILL.md");
      expect(c?.skill?.name).toBe("c");

      // `workflow.md` and `SKILL.md` in one folder are one workflow, and the
      // description comes from the file an agent reads.
      const d = factory.workflows.find((workflow) => workflow.name === "d");
      expect(d?.file).toBe(".factory/workflows/d/workflow.md");
      expect(d?.description).toBe("Workflow d.");
      expect(d?.skill?.name).toBe("d");

      // A `.md` file inside a workflow folder is a supporting file.
      expect(factory.workflows.map((workflow) => workflow.file)).not.toContain(
        ".factory/workflows/b/notes.md",
      );
    } finally {
      await repo.cleanup();
    }
  });

  test("pairs a workflow skill with workflow.md only in the same folder", async () => {
    const repo = await makeRepo({
      ".factory/factory.yaml": "format: 3\nname: demo\n",
      ".factory/workflows/group/x/SKILL.md": skillSource("x"),
      ".factory/workflows/x/workflow.md":
        "---\ndescription: Workflow x.\n---\n\n# X\n\n<!-- factory:import ../../partials/missing.md -->\n",
    });
    try {
      const factory = await loadFactory(repo.root);

      const x = factory.workflows.filter((workflow) => workflow.name === "x");
      expect(x.map((workflow) => workflow.file)).toEqual([
        ".factory/workflows/group/x/SKILL.md",
        ".factory/workflows/x/workflow.md",
      ]);
      expect(x[1]?.skill).toBeUndefined();
      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/workflows/group/x/SKILL.md",
          line: 1,
          message: 'Two workflows are named "x"',
          fix: "Keep one of them",
        },
        {
          level: "error",
          file: ".factory/workflows/x/workflow.md",
          line: 1,
          message: 'Two workflows are named "x"',
          fix: "Keep one of them",
        },
        {
          level: "error",
          file: ".factory/workflows/x/workflow.md",
          line: 7,
          message: 'Import "../../partials/missing.md" does not exist',
          fix: "Add the file, or write the path of a file in .factory/",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });

  test("reports workflow file problems with file and line", async () => {
    const repo = await makeRepo({
      ".factory/factory.yaml": "format: 3\nname: demo\n",
      ".factory/workflows/nodesc.md": "# No frontmatter\n\nBody.\n",
      ".factory/workflows/twoline.md": '---\ndescription: "One\\nTwo"\n---\n\n# Two\n',
      ".factory/workflows/README.md": workflowFile("Read me."),
      ".factory/workflows/metafab-x.md": workflowFile("Reserved."),
      ".factory/workflows/e.md": workflowFile("E file."),
      ".factory/workflows/e/workflow.md": workflowFile("E folder."),
      ".factory/workflows/f.md": workflowFile("F file."),
      ".factory/skills/f/SKILL.md": skillSource("f"),
    });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.problems).toEqual([
        {
          level: "error",
          file: ".factory/workflows/README.md",
          line: 1,
          message: 'Workflow name "README" is not a valid workflow name',
          fix: "Rename it to a workflow name, or move it out of .factory/workflows/",
        },
        {
          level: "error",
          file: ".factory/workflows/metafab-x.md",
          line: 1,
          message: 'Workflow name "metafab-x" uses the reserved "metafab" prefix',
          fix: 'Rename the workflow so the name does not start with "metafab"',
        },
        {
          level: "error",
          file: ".factory/workflows/nodesc.md",
          line: 1,
          message: 'The workflow file is missing a "description" field',
          fix: "Add a description field",
        },
        {
          level: "error",
          file: ".factory/workflows/twoline.md",
          line: 2,
          message: '"description" must be a single line',
          fix: "Write the description on one line",
        },
        {
          level: "error",
          file: ".factory/workflows/e/workflow.md",
          line: 1,
          message: 'Two workflows are named "e"',
          fix: "Keep one of them",
        },
        {
          level: "error",
          file: ".factory/workflows/e.md",
          line: 1,
          message: 'Two workflows are named "e"',
          fix: "Keep one of them",
        },
        {
          level: "error",
          file: ".factory/skills/f/SKILL.md",
          line: 2,
          message: 'Duplicate skill name "f"',
          fix: "Rename one of: .factory/workflows/f.md, .factory/skills/f/SKILL.md",
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });

  test("a format 2 factory warns once per workflow file and does not load it", async () => {
    const repo = await makeRepo({
      ...WORKFLOW_FILES,
      ".factory/factory.yaml": "format: 2\nname: demo\npipeline:\n  - a\n",
    });
    try {
      const factory = await loadFactory(repo.root);

      expect(factory.workflows.map((workflow) => workflow.name)).toEqual(["c", "d"]);
      expect(factory.problems).toEqual([
        {
          level: "warning",
          file: ".factory/workflows/a.md",
          line: 1,
          message: ".factory/workflows/a.md is a workflow file, which needs format: 3",
          fix: "Set format: 3 in .factory/factory.yaml, or rename it to .factory/workflows/a/SKILL.md",
        },
        {
          level: "warning",
          file: ".factory/workflows/b/workflow.md",
          line: 1,
          message: ".factory/workflows/b/workflow.md is a workflow file, which needs format: 3",
          fix: "Set format: 3 in .factory/factory.yaml, or rename it to .factory/workflows/b/SKILL.md",
        },
        {
          level: "warning",
          file: ".factory/workflows/d/workflow.md",
          line: 1,
          message: ".factory/workflows/d/workflow.md is a workflow file, which needs format: 3",
          fix: "Set format: 3 in .factory/factory.yaml, or rename it to .factory/workflows/d/SKILL.md",
        },
        {
          level: "error",
          file: ".factory/factory.yaml",
          line: 4,
          message: 'Pipeline names unknown workflow "a"',
          fix: 'Did you mean "c"?',
        },
      ]);
    } finally {
      await repo.cleanup();
    }
  });
});
