---
title: check reports no problem for a broken link in a workflow.md folder
kind: bug
status: new
filed: 2026-11-29
reported-by: Amp thread T-01a224f1-7b7a-7591-895f-821ab5ff49cf, after the 2.1.0 release, 29 Nov
source: https://ampcode.com/threads/T-01a224f1-7b7a-7591-895f-821ab5ff49cf
links: [docs/plans/2.026-fix-2-1-0-leftovers.md]
---

# check reports no problem for a broken link in a workflow.md folder

## What happened, or what is wanted

In a format 3 factory, a dangling link beside `.factory/workflows/<name>/workflow.md` passes `metafab check`, while the same link beside a `SKILL.md` is an error. Expected: the same error for both. Also, `docs/specs/store.md` still says `documents` and scorers need `format: 2`, though 2.1.0 added format 3.

## What we know

`environmentProblems` in `src/core/env/validate.ts` drops the `problems` of its `collectSkillFiles` walk over a `workflow.md` folder. Bug plan: [2.026](../plans/2.026-fix-2-1-0-leftovers.md).
