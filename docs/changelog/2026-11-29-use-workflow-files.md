---
title: "chore: fab-basic 0.3 keeps its workflows as plain files and this repository updates to it"
date: 2026-11-29
pr: 57
plan: docs/plans/2.025-use-workflow-files.md
---

# Agents read this repository's workflows from `.factory/workflows/`, and the harness skill list holds only `stacked-prs` and `metafab`

fab-basic 0.3 moves its eleven workflows (the nine before, plus `patch` and `qa-branch`) to plain `.factory/workflows/<name>.md` files under `format: 3`. Root `AGENTS.md` now carries one generated Workflows table that names each file and when to use it, instead of fab-basic's hand-written table. 0.3 also brings the new handover: a finished build marks its pull request ready (`handover: ready` in `docs/factory.md`), plus the `patch` and `qa-branch` workflows. This repository now depends on `@seasb/metafab` `^2.1.0`, the first release that reads format 3.
