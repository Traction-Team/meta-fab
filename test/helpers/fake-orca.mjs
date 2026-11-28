#!/usr/bin/env node
// A stand-in for the `orca` CLI, answering in the shapes Orca 1.4.272 reports:
// a list under `result.automations`, `name` rather than `title`, `workspaceId`
// null for a worktree and `<repoId>::<path>` for the main checkout,
// `workspaceMode` of `new_per_run` or `existing`, `setupDecision`, a numeric
// `createdAt`, and errors on stdout with stderr empty. Every call reads and
// writes the JSON file named by FAKE_ORCA_STATE, so a test can inspect the
// automations and every argument list Metafab passed. It refuses a call that is
// not local and JSON, the way the sync promises every call is. A state file
// with `failCreate: "repo_not_found"` makes every create fail as Orca does for
// a repository that was never added with `orca repo add`.
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const statePath = process.env.FAKE_ORCA_STATE;

function errorAnswer(code, message) {
  return { id: "fake-orca", ok: false, error: { code, message }, _meta: {} };
}

if (statePath === undefined || statePath === "") {
  process.stdout.write(
    `${JSON.stringify(errorAnswer("fake_orca_misconfigured", "FAKE_ORCA_STATE is not set"))}\n`,
  );
  process.exit(1);
}

let state;
try {
  state = JSON.parse(readFileSync(statePath, "utf8"));
} catch {
  state = {};
}
state.automations ??= [];
state.calls ??= [];
state.nextId ??= 1;
state.calls.push({
  args,
  environment: process.env.ORCA_ENVIRONMENT ?? null,
  pairingCode: process.env.ORCA_PAIRING_CODE ?? null,
});

function save() {
  writeFileSync(statePath, JSON.stringify(state, null, 2));
}

function fail(code, message) {
  save();
  process.stdout.write(`${JSON.stringify(errorAnswer(code, message), null, 2)}\n`);
  process.exit(1);
}

function value(flag) {
  const at = args.indexOf(flag);
  return at === -1 ? undefined : args[at + 1];
}

function pathOf(selector) {
  if (selector === undefined) return undefined;
  return selector.startsWith("path:") ? selector.slice("path:".length) : selector;
}

if (value("--environment") !== "local") {
  fail("bad_arguments", "every call must pass --environment local");
}
if (!args.includes("--json")) fail("bad_arguments", "every call must pass --json");

if (args[0] !== "automations") fail("unknown_command", `unknown command ${args[0] ?? ""}`);
const verb = args[1];

if (verb === "list") {
  save();
  process.stdout.write(
    `${JSON.stringify(
      { id: "fake-list", ok: true, result: { automations: state.automations }, _meta: {} },
      null,
      2,
    )}\n`,
  );
  process.exit(0);
}

if (verb === "create") {
  const repo = value("--repo");
  const workspace = value("--workspace");
  const path = pathOf(repo ?? workspace);
  const worktree = repo !== undefined;

  if (state.failCreate !== undefined) {
    fail(
      state.failCreate,
      `The repository at ${path ?? ""} is not registered with Orca. Add it with: orca repo add ${path ?? ""}`,
    );
  }

  const createdAt = Date.UTC(2026, 0, 1) + state.automations.length * 1000;
  state.automations.push({
    id: `auto-${state.nextId}`,
    name: value("--name"),
    prompt: value("--prompt"),
    rrule: value("--trigger"),
    timezone: value("--timezone"),
    agentId: value("--provider"),
    enabled: args.includes("--enabled"),
    createdAt,
    runContext: { path },
    workspaceId: worktree ? null : `repo-1::${path}`,
    workspaceMode: worktree ? "new_per_run" : "existing",
    baseBranch: value("--base-branch"),
    setupDecision: value("--setup") === "run" ? "run" : "skip",
    reuseSession: !args.includes("--fresh-session"),
  });
  state.nextId += 1;
  save();
  process.stdout.write(`${JSON.stringify({ id: "fake-create", ok: true, result: {}, _meta: {} })}\n`);
  process.exit(0);
}

if (verb === "edit") {
  const automation = state.automations.find((entry) => entry.id === args[2]);
  if (automation === undefined) fail("automation_not_found", `no automation ${args[2] ?? ""}`);

  if (args.includes("--enabled")) automation.enabled = true;
  if (args.includes("--disabled")) automation.enabled = false;
  if (args.includes("--fresh-session")) automation.reuseSession = false;

  for (const [flag, key] of [
    ["--prompt", "prompt"],
    ["--trigger", "rrule"],
    ["--timezone", "timezone"],
    ["--provider", "agentId"],
    ["--base-branch", "baseBranch"],
  ]) {
    const next = value(flag);
    if (next !== undefined) automation[key] = next;
  }

  const workspace = value("--workspace");
  if (workspace !== undefined) {
    const path = pathOf(workspace);
    automation.workspaceId = `repo-1::${path}`;
    automation.workspaceMode = "existing";
    automation.runContext = { path };
  }

  const setup = value("--setup");
  if (setup !== undefined) automation.setupDecision = setup === "run" ? "run" : "skip";

  save();
  process.stdout.write(`${JSON.stringify({ id: "fake-edit", ok: true, result: {}, _meta: {} })}\n`);
  process.exit(0);
}

if (verb === "remove") {
  state.automations = state.automations.filter((entry) => entry.id !== args[2]);
  save();
  process.stdout.write(`${JSON.stringify({ id: "fake-remove", ok: true, result: {}, _meta: {} })}\n`);
  process.exit(0);
}

fail("unknown_command", `unknown automations command ${verb ?? ""}`);
