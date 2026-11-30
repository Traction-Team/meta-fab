import { describe, expect, test } from "vitest";
import {
  parseFactoryYaml,
  rule1WorkflowDescription,
  rule5NameFormat,
  rule10ReservedPrefix,
  validateFactory,
} from "../../../src/core/factory/index.js";
import type { Factory, Skill, Workflow } from "../../../src/core/factory/index.js";

const FILE = ".factory/factory.yaml";

function parse(text: string) {
  return parseFactoryYaml(text, FILE);
}

function skill(name: string): Skill {
  return {
    name,
    relDir: `skills/${name}`,
    group: "skills",
    isWorkflow: false,
    frontmatter: { name, description: "Demo skill." },
    frontmatterLines: { start: 1, end: 3 },
  };
}

describe("pipeline entries", () => {
  test("parses a string entry and a mapping entry", () => {
    const result = parse(
      "format: 1\nname: mark4\npipeline:\n  - build-slice\n  - review-slice: { stop: The owner approves }\n",
    );

    expect(result.problems).toEqual([]);
    expect(result.yaml?.pipeline).toEqual([
      { workflow: "build-slice", line: 4 },
      { workflow: "review-slice", stop: "The owner approves", line: 5 },
    ]);
  });

  test("accepts an empty option mapping", () => {
    const result = parse("format: 1\nname: mark4\npipeline:\n  - review-slice: {}\n");

    expect(result.problems).toEqual([]);
    expect(result.yaml?.pipeline).toEqual([{ workflow: "review-slice", line: 4 }]);
  });

  test("rejects an empty entry", () => {
    const result = parse("format: 1\nname: mark4\npipeline:\n  - {}\n");

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 4,
        message: "Pipeline entry must name a workflow",
        fix: "Use - <workflow>",
      },
    ]);
    expect(result.yaml?.pipeline).toEqual([]);
  });

  test("rejects an empty stop text", () => {
    const result = parse('format: 1\nname: mark4\npipeline:\n  - review-slice: { stop: "" }\n');

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 4,
        message: 'Pipeline option "stop" must be a non-empty string',
        fix: "Write a one-line stop instruction",
      },
    ]);
    expect(result.yaml?.pipeline).toEqual([{ workflow: "review-slice", line: 4 }]);
  });

  test("rejects a multi-line stop text", () => {
    const result = parse(
      'format: 1\nname: mark4\npipeline:\n  - review-slice: { stop: "Line one\\nLine two" }\n',
    );

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 4,
        message: 'Pipeline option "stop" must be a single line',
        fix: "Write the stop instruction on one line",
      },
    ]);
  });

  test("rejects two workflow keys in one entry", () => {
    const result = parse(
      "format: 1\nname: mark4\npipeline:\n  - review-slice:\n      stop: One\n    build-slice: {}\n",
    );

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 4,
        message: "Pipeline entry must contain exactly one workflow",
        fix: "Use one workflow per entry",
      },
    ]);
  });

  test("keeps valid entries when another entry is invalid", () => {
    const result = parse("format: 1\nname: mark4\npipeline:\n  - {}\n  - build-slice\n");

    expect(result.yaml?.pipeline).toEqual([{ workflow: "build-slice", line: 5 }]);
  });
});

describe("YAML aliases", () => {
  test("resolves a shared options mapping", () => {
    const result = parse(
      "format: 1\nname: mark4\npipeline:\n  - review-slice: &gate { stop: Wait for approval }\n  - finish-slice: *gate\n",
    );

    expect(result.problems).toEqual([]);
    expect(result.yaml?.pipeline).toEqual([
      { workflow: "review-slice", stop: "Wait for approval", line: 4 },
      { workflow: "finish-slice", stop: "Wait for approval", line: 5 },
    ]);
  });

  test("resolves a scalar anchor in an option value", () => {
    const result = parse(
      "format: 1\nname: mark4\npipeline:\n  - review-slice: { stop: &s Wait }\n  - finish-slice: { stop: *s }\n",
    );

    expect(result.problems).toEqual([]);
    expect(result.yaml?.pipeline).toEqual([
      { workflow: "review-slice", stop: "Wait", line: 4 },
      { workflow: "finish-slice", stop: "Wait", line: 5 },
    ]);
  });

  test("reports an anchored unknown field, not the aliased entry", () => {
    const result = parse(
      "format: 1\nname: mark4\nx-build: &build { stop: Wait }\npipeline:\n  - review-slice: *build\n",
    );

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 3,
        message: 'Unknown field "x-build" in factory.yaml',
        fix: "Remove the field or use a known name (format, name, description, pipeline, requires, env, skills), or upgrade @seasb/metafab if the factory was written for a newer version",
      },
    ]);
    expect(result.problems.some((problem) => problem.message.includes("must be a workflow name"))).toBe(
      false,
    );
  });

  test("reports an alias with no anchor as a grammar problem", () => {
    const result = parse("format: 1\nname: mark4\npipeline:\n  - review-slice: *missing\n");

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 4,
        message: "Alias *missing has no anchor",
        fix: "Remove the alias or define its anchor before it",
      },
    ]);
    expect(result.yaml).toBeUndefined();
  });
});

describe("format", () => {
  test.each([
    ["1", 1],
    ["01", 1],
    ["+1", 1],
    ["0x1", 1],
    ["0o1", 1],
    ["2", 2],
    ["02", 2],
    ["+2", 2],
    ["0x2", 2],
    ["0o2", 2],
    ["3", 3],
  ])("accepts the YAML 1.2 integer literal %s as format %i", (literal, format) => {
    const result = parse(`format: ${literal}\nname: mark4\n`);

    expect(result.problems).toEqual([]);
    expect(result.yaml?.format).toBe(format);
  });

  test.each(["1.0", "1.00", "1e0", "2.0", "3.0", '"2"', "4"])("rejects the format %s", (literal) => {
    const result = parse(`format: ${literal}\nname: mark4\n`);

    expect(result.yaml).toBeUndefined();
    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 1,
        message: '"format" must be 1, 2 or 3',
        fix: "Set format: 3 to use workflow files, or format: 2 for env and skills, or format: 1",
      },
    ]);
  });

  test("a missing format with env and skills reports only the missing format", () => {
    const result = parse("name: mark4\nenv: {}\nskills: {}\n");

    expect(result.yaml).toBeUndefined();
    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 1,
        message: 'factory.yaml is missing "format"',
        fix: "Add format: 1",
      },
    ]);
  });

  test("an unknown format with env and skills reports only rule 7", () => {
    const result = parse("format: 99\nname: mark4\nenv: {}\nskills: {}\n");

    expect(result.yaml).toBeUndefined();
    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 1,
        message: '"format" must be 1, 2 or 3',
        fix: "Set format: 3 to use workflow files, or format: 2 for env and skills, or format: 1",
      },
    ]);
  });

  test("format 1 with env and skills reports both needs format 2 errors", () => {
    const result = parse("format: 1\nname: mark4\nenv: {}\nskills: {}\n");

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 3,
        message: '"env" needs format: 2',
        fix: "Set format: 2",
      },
      {
        level: "error",
        file: FILE,
        line: 4,
        message: '"skills" needs format: 2',
        fix: "Set format: 2",
      },
    ]);
  });
});

describe("factory.yaml keys", () => {
  test("reports a non-string pipeline option key", () => {
    const result = parse("format: 1\nname: mark4\npipeline:\n  - build-slice: { 1: x }\n");

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 4,
        message: "Pipeline option names must be strings",
        fix: 'Remove the option or use the "stop" option',
      },
    ]);
  });

  test("reports a non-string top-level key", () => {
    const result = parse("? [a]\n: b\nformat: 1\nname: mark4\n");

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 1,
        message: "factory.yaml field names must be strings",
        fix: "Use a string field name",
      },
    ]);
    expect(result.yaml?.name).toBe("mark4");
  });
});

describe("fallback fixes", () => {
  test.each(["zzz", "documents"])("reports an unknown field %s without a suggestion", (key) => {
    const result = parse(`format: 1\nname: mark4\n${key}: 1\n`);

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 3,
        message: `Unknown field "${key}" in factory.yaml`,
        fix: "Remove the field or use a known name (format, name, description, pipeline, requires, env, skills), or upgrade @seasb/metafab if the factory was written for a newer version",
      },
    ]);
  });

  test("a likely typo keeps only its did-you-mean fix", () => {
    const result = parse("format: 1\nname: mark4\nformatt: 1\n");

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 3,
        message: 'Unknown field "formatt" in factory.yaml',
        fix: 'Did you mean "format"?',
      },
    ]);
  });

  test("reports an unknown pipeline option without a suggestion", () => {
    const result = parse("format: 1\nname: mark4\npipeline:\n  - review-slice: { zzz: 1 }\n");

    expect(result.problems).toEqual([
      {
        level: "error",
        file: FILE,
        line: 4,
        message: 'Unknown pipeline option "zzz"',
        fix: 'Remove the option or use the "stop" option',
      },
    ]);
  });
});

describe("rule 5", () => {
  test.each(["valid-name", "a", "a1-b2", "a".repeat(64)])("accepts %s", (name) => {
    expect(rule5NameFormat(skill(name))).toEqual([]);
  });

  test.each(["-leading", "trailing-", "double--hyphen", "Bad_Name", "a".repeat(65)])(
    "rejects %s",
    (name) => {
      expect(rule5NameFormat(skill(name))).toHaveLength(1);
    },
  );
});

describe("rule 10", () => {
  test("rejects a name that starts with metafab", () => {
    expect(rule10ReservedPrefix(skill("metafab-extra"))).toHaveLength(1);
    expect(rule10ReservedPrefix(skill("metafab"))).toHaveLength(1);
  });

  test("accepts other names", () => {
    expect(rule10ReservedPrefix(skill("meta-fab"))).toEqual([]);
  });
});

describe("validateFactory", () => {
  test("a missing name does not cascade into later rules", () => {
    const factory: Factory = {
      root: "/tmp/demo",
      dir: "/tmp/demo/.factory",
      skills: [
        {
          name: "demo",
          relDir: "skills/demo",
          group: "skills",
          isWorkflow: false,
          frontmatter: { description: "Demo skill." },
          frontmatterLines: { start: 1, end: 3 },
        },
      ],
      workflows: [],
      problems: [],
    };

    const problems = validateFactory(factory);

    expect(problems).toHaveLength(1);
    expect(problems[0]?.message).toBe('SKILL.md is missing a "name" field');
  });
});

describe("rule 1 for a workflow file", () => {
  const workflow = (overrides: Partial<Workflow>): Workflow => ({
    name: "demo",
    file: ".factory/workflows/demo.md",
    ...overrides,
  });

  test.each([
    ["empty", { description: "", descriptionLine: 2 }],
    ["not a string", { descriptionLine: 2 }],
  ])("reports a %s description on its line", (_label, overrides) => {
    expect(rule1WorkflowDescription(workflow(overrides))).toEqual([
      {
        level: "error",
        file: ".factory/workflows/demo.md",
        line: 2,
        message: '"description" must be a non-empty string',
        fix: "Write a one-line description",
      },
    ]);
  });

  test("reports a missing description on line 1", () => {
    expect(rule1WorkflowDescription(workflow({}))).toEqual([
      {
        level: "error",
        file: ".factory/workflows/demo.md",
        line: 1,
        message: 'The workflow file is missing a "description" field',
        fix: "Add a description field",
      },
    ]);
  });
});
