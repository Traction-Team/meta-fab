**Plan:** <plans>/<plan>.md[, <plans>/<plan joined later>.md] · **Stacked on:** none | #<pr> (`<branch>`) · delete the line when no plan claims the pull request (a docs-only change, a hotfix)
**Requested by:** <the person who asked, by name, and where: a conversation, an issue, a pull request> · always when no plan names who asked; delete the line otherwise

<!--
Every pull request uses this template except a release, which uses release-body.md. Written for a developer who has not read the plan and is about to review the diff: build-plan's "Writing the pull request body" says how. Write everything above the build record from the finished diff, not from the plan, before the pull request is handed over. Delete every comment and any section this pull request does not need.
-->

## Why

What is wrong or missing today, for whom, and what it causes. Two to four sentences in product terms.

## What this does

One or two sentences on the change as a whole: the new thing, and where it lives (`path/to/entry.ts`).

- **<aspect>:** how it behaves, with the numbers and names a reviewer needs.
- **<aspect>:** …

## What changes for you

What a developer, user or operator notices after this merges, and what stays the same. "Nothing, unless …" is a good answer.

## Proof

<!--
Evidence, seen on the running system, that this pull request does what it says, so a reviewer can trust it without running it. One entry per claim, in the words a user or operator would use, each with the strongest evidence it allows, in this order: on screen (screenshots of each step or state, captioned), a real run (the real command, request or job and its trimmed output), data (the state before and after), a before and after comparison (the same check on the base and on the branch), and tests last, only when nothing stronger is possible, saying why. Passing tests are checks, not proof: they go in the build record. A claim that could not be shown says why and is a step under Try it. Images: build-plan's "Screenshots" says how to attach them.
-->

**<claim: what is true now that was not before>**

![<the screen and the state it shows>](<path/to/local.png>)

```
$ <the real command or request>
<output, trimmed to the lines that show it>
```

**<claim>** — not shown: <why>; see Try it step <n>.

## Worth a look

- **<the risky or surprising change>** in `<file>`: what it does, and why it is safe.
- Config, migration or infrastructure changes, and what they need (a container recreate, a backfill, a switch turned on).
- What the builder was unsure of.
- Where most of the diff is, and what is safe to skim.

## Before merge

- [ ] <a one-time step a person must do, and who>. Delete this section when there is none.

## Try it

1. <command or step>, and what you should see.
2. …

<details>
<summary>Build record: checks, cold review, build log</summary>

### Checks

<!-- The real output of the checks: `check-changed` or `verify`, and the plan's `proves` command where the Proof section did not already run it. Never write that a check passed without running it. -->

```
$ <command>
<output, trimmed to what shows the result>
```

### Review

<kind · base · verdict · counts, one line per review: `whole branch · origin/main · merge · 0 blockers, 2 risks, 1 note`, `fix only · <sha> · merge · 0 blockers`>
Verdict: <merge | merge after the blockers | block>
QA: <pass | issues | could not run>[ · could not run: <what> (<what covered it instead>)] | skipped: <why, such as "nothing a user sees or runs changed">

<!-- The Verdict line quotes the latest whole-branch review: a fix-only `merge` says the fix commits are clean, not the branch. The QA line is the last line of the qa-branch report, copied as it stands. With several plans, one Verdict and one QA line per plan, under the plan's slug. -->

- Fixed: <one line per blocker or accepted risk the fixer closed, with its commit>
- Declined: <finding> — <why it is not a defect here>

### Build log

| Task | Built | Notes |
|---|---|---|
| 1. <layer> | <files> | <what it could not do, what it found out of scope> |

### Found while building

**Tooling problems.** What failed or needed a workaround for a reason other than this code, even when the workaround worked: the command, the error, the workaround, how often. Each is filed as a `kind: tooling` intake note, or a sighting of the note that covers it, before the pull request merges.

- <none>

**Existing bugs.** Defects outside this work that a user or operator can hit. Each is filed as a `kind: bug` intake note, or a sighting, before the pull request merges.

- <none>

**Not done here.** Edges of this work left for later: tests, polish, a workaround to remove, the next step. Not filed to intake; for a plan with a code they go to the feature doc's *Follow-ups, not yet planned* as unchecked `- [ ]` lines naming this pull request.

- <none>

</details>
