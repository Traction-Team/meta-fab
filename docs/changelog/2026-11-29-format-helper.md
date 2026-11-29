---
title: "refactor: one module decides which factory formats metafab reads and what each needs"
date: 2026-11-29
pr: 53
plan: docs/plans/2.021-format-helper.md
---

# Metafab decides which factory formats it reads, and what each format allows, in one place

Nothing changes for users: every `factory.yaml` format check, message and exit code is the same as before. Inside, the known formats (1 and 2) and the first format that has each feature (`env`, `skills`, directives, automations) now live in `src/core/factory/format.ts`, and every check uses it. Adding a format is now one constant and one table entry.

## Still to come

`format: 3` and workflow files in [Plan 2.022](../plans/2.022-workflow-files.md).
