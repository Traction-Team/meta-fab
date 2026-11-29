---
title: "feat: a workflow can be a plain markdown file that agents read from .factory/"
date: 2026-11-29
pr: 54
plan: docs/plans/2.022-workflow-files.md
---

# A workflow can be a plain Markdown file that agents read in place, without becoming a skill

With `format: 3` in `.factory/factory.yaml`, a workflow can be `.factory/workflows/<name>.md` or `.factory/workflows/<name>/workflow.md`. Its frontmatter holds only `description`. `metafab build` never installs it, so it stays out of every harness's skill list; `check` validates its name, description and directives, and the pipeline can name it. `metafab create workflows/<name>` writes the plain file in format 3, and `--skill` writes `<name>/SKILL.md` as before. Every `SKILL.md`, including one below `workflows/`, still installs as a skill, and format 1 and 2 factories build exactly as before; a workflow file there gets a warning that it needs `format: 3`. Metafab 2.0 refuses a format 3 factory, so it needs the 2.1 release.

## Still to come

The workflow table in root `AGENTS.md` that tells agents where each workflow is: [Plan 2.023](../plans/2.023-agents-md-workflows.md). The 2.1.0 release: [Plan 2.024](../plans/2.024-release-2-1-0.md).
