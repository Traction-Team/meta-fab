---
title: "feat: root agents.md shows the factory layout and a table of its workflows"
date: 2026-11-29
pr: 55
plan: docs/plans/2.023-agents-md-workflows.md
---

# Root `AGENTS.md` tells every agent where each workflow is and when to use it

`metafab build` now writes a **Workflows** section into the factory block of root `AGENTS.md`, after `.factory/AGENTS.md` and before the pipeline. It shows what `.factory/` holds as a short text tree, explains how to read a workflow file in place (in format 2 and 3, with one line per `env` variable listing its values and how to tell them apart), and has a table of every workflow, including skill workflows, with the file to read and when to use it. Because a format 3 workflow file is never installed as a skill, this table is how agents find it. Turn the section off with `agents-md: { workflows: false }` in `.factory/metafab.yaml`.

Every factory with workflows gets the section on its first build with this version, so `check` and the CI recipe's `git diff --exit-code -- AGENTS.md` report a stale block until that build's `AGENTS.md` is committed.

## Still to come

The 2.1.0 release: [Plan 2.024](../plans/2.024-release-2-1-0.md). Removing fab-basic's hand-written workflow table: [Plan 2.025](../plans/2.025-use-workflow-files.md).
