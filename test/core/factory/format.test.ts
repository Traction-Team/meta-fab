import { describe, expect, test } from "vitest";
import { FORMAT_FEATURES, formatListText, isFactoryFormat, supportsFeature } from "../../../src/core/factory/format.js";
import type { FormatFeature } from "../../../src/core/factory/format.js";

const FEATURES = Object.keys(FORMAT_FEATURES) as FormatFeature[];

describe("isFactoryFormat", () => {
  test("accepts the known formats", () => {
    for (const value of [1, 2, 3]) expect(isFactoryFormat(value)).toBe(true);
  });

  test("refuses anything else", () => {
    for (const value of [0, 4, "2", 2.5]) expect(isFactoryFormat(value)).toBe(false);
  });
});

describe("supportsFeature", () => {
  test("no feature is in format 1", () => {
    for (const feature of FEATURES) expect(supportsFeature(1, feature)).toBe(false);
  });

  test("format 2 has every feature except workflow files", () => {
    for (const feature of FEATURES) {
      expect(supportsFeature(2, feature)).toBe(feature !== "workflowFiles");
    }
  });

  test("format 3 has every feature", () => {
    for (const feature of FEATURES) expect(supportsFeature(3, feature)).toBe(true);
  });

  test("a missing format reads as format 1", () => {
    expect(supportsFeature(undefined, "env")).toBe(false);
  });
});

describe("formatListText", () => {
  test("lists the formats for a message", () => {
    expect(formatListText()).toBe("1, 2 or 3");
  });
});
