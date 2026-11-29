---
title: "fix: check reports a bad link in a workflow.md folder, and the store spec names format 3"
date: 2026-11-29
pr: 58
plan: docs/plans/2.026-fix-2-1-0-leftovers.md
---

# `metafab check` catches a broken link beside a `workflow.md`, as it does beside a `SKILL.md`

In a format 3 factory, a link in a `.factory/workflows/<name>/` folder that holds `workflow.md` is now checked like one in a skill folder: a broken link, or one that leaves `.factory/`, is an error in `metafab check` and stops `metafab build`. Before, it passed silently, and agents reading the workflow in place found a file they could not open. The store spec now says `documents` and scorers need format 2 or later, not exactly format 2. Ships in the next release.
