---
description: Builds one plan on the current feature branch, usually as the worker start-plan started in its own workspace, and carries its pull request until it is ready to merge. It claims the plan with a draft pull request, or adds it to the branch's open pull request, delegates implementation tasks to coding sub-agents, runs the checks, always runs the review-branch workflow in a fresh sub-agent and triages its findings, runs qa-branch when something a user sees or runs changed and the app can run, records proof seen on the running system, writes the landing commit and the pull request body from the diff, then marks the pull request ready unless it is held, watches CI and the remote reviewers, settles their threads, and ends with a one-screen brief. On the trunk it does not build; it sends the person to start-plan or patch. Use it for "build <plans>/<plan>.md". It never merges.
---

# build-plan

Manage one plan from the claim to a pull request that is ready to merge. Pass concise reports between sub-agents, not complete transcripts. You own the task order, the checks and the pull request.

You are usually a **worker**: `start-plan` started you with a short brief, in a workspace of its own. Stay thin. Do not read the source, the specs in depth, or the diff in full yourself; the sub-agents hold that context and it ends with them. Read the diff from git only when a later step needs it.

<!-- factory:import ../partials/sub-agents.md -->

The current feature branch is where the plan is built. A plan usually gets its own pull request, but when the branch already has one, the plan joins it. Never build on the trunk.

The run is always: check the branch → claim → task sub-agents → checks → **review sub-agent (`review-branch`)** → handle findings → **QA sub-agent (`qa-branch`)** when step 7 says → proof → land and write the body → **ready**, unless held → CI and remote review → final brief. The review is not optional. Do not write the landing, fill the pull request's **Review** section, or report done until a `review-branch` sub-agent has returned a verdict for this plan's work.

The plan's file name follows `plan-names`: `numbered` (`<round>.<NNN>-<slug>.md`, such as `1.005-check.md`) or `dated` (`YYYY-MM-DD-[<code>-<n>-]<slug>.md`). Its **stem** is the file name without `.md`, and the branch carries it. When `features` is set and the plan belongs to a feature, its code (`<CODE>-<n>`) is in its frontmatter and in the pull request title; use the code to refer to the plan.

**The branch is always merge-safe once it is handed over.** A person may merge it the moment it is ready, so the landing bookkeeping (step 9) goes on the branch before `gh pr ready`, never after.

**Never** merge the pull request: a merge needs the person's explicit word, given after they have seen the link. Do not edit `.factory/`, or a plan the pull request does not list, or the roadmap beyond the landing edits in step 9. Change only paths in the `owns` lists of the plans the pull request lists, those plans, and the spec sections they implement when the code has to differ (say so in the pull request). If the implementation requires another path, add it to `owns` in the plan and explain why in the pull request.

The settings are read from `docs/factory.md`: `trunk`, `setup`, `verify`, `check-changed`, `test-file`, `stacking`, `features`, `dev-server`, `handover`, `review-bots`, `plans`, `roadmap`, `changelog`, the sub-agent keys, `amp-model-coding` and `amp-model-review`.

## 0. Check the branch

Run these in parallel:

```bash
git fetch origin
git branch --show-current && git status --short
gh pr view --json number,state,isDraft,body,baseRefName,headRefName   # the pull request for this branch, if any
node .factory/scripts/next.mjs --json                                  # inFlight shows every open pull request that claims a plan
```

If the body's first line says the branch is **Stacked on** a pull request but `baseRefName` is now `trunk`, the parent has merged: run *Restack after the parent merged* before anything else.

<!-- factory:import ../partials/worker-setup.md -->

`start-plan` proved the trunk green before it started you, so do not run `verify` as a baseline.

Then take the first case that matches:

1. **On the trunk or a detached HEAD: stop.** Do not branch, claim, commit, or build. Tell the person in two or three lines that build-plan builds on a feature branch, and offer `start-plan` (the plan exists and is ready), `patch` (no plan, and a small change inside its limits), or `plan-feature` (no plan yet). Continue only if the person or `start-plan`'s brief explicitly asks to build in this session anyway: create the branch as `start-plan` names it (`git switch -c <type>/<plan-file-stem> origin/<trunk>`) and go to case 3.
2. **Another branch's open pull request claims this plan:** stop. Report the pull request and branch that own it.
3. **On a feature branch with no open pull request:** build here. Claim the plan with a new draft pull request (step 1a).
4. **The pull request already lists this plan and its Review section has a filled verdict** (not the template's `<…>` placeholder): it has been handed over. Any change to it goes through `finish-plan`, in this session or any other.
5. **On a feature branch whose pull request already lists this plan:** resume. Everything this build needs is on the pull request: read its body and build log, and go to the first step not done.
6. **On a feature branch whose open pull request lists other plans:** build here, in that pull request (step 1b). Tell the person in one line, for example "Adding this plan to #12 on `feat/x`. Say *stack it* if you want its own pull request." Do not wait. If they say *stack it*, run `git switch -c <type>/<plan-file-stem>` and claim with step 1a, with `--base <current branch>`.
7. **On a feature branch whose pull request is merged or closed:** stop. Offer `start-plan`.

## 1. Read and claim the plan

Read the whole plan, every spec section it links, and the merged diff (or the branch) of every plan in `needs`. Claim first, before deep reading: the sooner the claim is visible, the smaller the window for a second session to pick the same plan.

**1a. New pull request.**

- Set the plan to `status: building`. Commit as `docs: claim <plan-slug>` and push with `-u`.
- Create the pull request body from `.factory/templates/pr-body.md`. Keep `**Plan:** <plans>/<plan>.md` as the first line: other sessions read it as the claim. Fill **Requested by** from the plan's `reported-by` when it names a person, or delete the line. At claim time there is no code yet: fill only **Why**, and leave the other sections as the template has them. Step 9 writes the rest from the diff.
- `gh pr create --draft --base <trunk> --title "<plan title>" --body-file <body>`. Pass `--base` explicitly: a clone whose `gh` default differs still targets the trunk.
- Set `pr: <n>` in the plan, commit, and push.

**A stacked plan (`stacking` is `on`, and the plan's `needs` is not merged).** Create the branch from `origin/<branch below>` (the plan's `stackedOn`), pass `--base <branch below>`, and put **Stacked on:** on the first body line: `**Plan:** <plans>/<plan>.md · **Stacked on:** #<pr> (`<branch below>`)`. Then link the stack as the `stacked-prs` skill says, and say so in the build log if the host refuses and the pull request stays unlinked. The parent has handed over once its pull request's **Review** section has a filled `Verdict:` line; the parent plan's `status:` does not say, because the landing sets it early. Until then, say in two lines that this plan is claimed and waits, then end the turn: the parent's worker wakes this one (step 9). A plan whose two unmerged needs are on separate branches does not stack: say so and stop.

**1b. Join the open pull request.**

- Record the current commit as `<plan base sha>`. This plan's review starts from it.
- If the pull request is ready for review, return it to draft with `gh pr ready --undo` before pushing any of this plan's work, and say so in one line: reviewers must not review or merge it half built. Step 10 marks it ready again.
- Set the plan to `status: building` and `pr: <n>`, commit as `docs: claim <plan-slug>`, and push.
- Add the plan to the first body line, comma-separated. Keep every plan already there: other sessions read every path on it as a claim. Leave the body's prose alone; step 9 rewrites it for the whole pull request.
- If the title no longer describes the work, rewrite it to cover all its plans and say so in the brief.
- Edit the body with `gh pr view --json body -q .body > <body>`, then `gh pr edit --body-file <body>`.

## 2. Divide the plan into tasks

Use the plan's **Steps** as the starting point. Group them into two to four tasks, in this order where it applies:

1. Shared types, data shapes and utilities, with their tests.
2. Core logic, with its tests and fixtures.
3. The surface a caller uses: a command's arguments, output and exit codes, an endpoint, a screen.
4. Spec and plan updates the build turned out to need.

Add the task list to the pull request's build log before implementation starts. When the pull request carries several plans, start each row with the plan's slug or code.

## 3. Use one sub-agent for each task

Run tasks in order, one `sub-agent-coding` sub-agent each, started as the sub-agents section says. The sub-agent reads the plan sections, specs and source itself, writes the code and tests, and commits. Do not re-read the files it read or restate its work. Give each sub-agent:

- The plan's title, `owns`, and `proves`.
- The plan's opening paragraph, the plan sections the task touches, and the spec sections they link. When `specs` is empty, say so and give no spec sections.
- The task goal and the reports from completed tasks. For a joined plan, a two-line summary of what the branch's other plans changed.
- The requirement to change only paths in `owns` and follow `AGENTS.md`.
- **The rule for tests.** Write a test only for behaviour a caller or user relies on that could plausibly break later, through the surface they use, so it fails when that behaviour breaks and survives a rewrite of the internals. Test each rule once, where it is implemented; a layer that calls it gets at most one case showing it is wired in. Extend an existing test file before starting a new one. No test that asserts calls to mocks of the unit's own collaborators, snapshots output it just produced, restates a constant, or checks only that code runs. A test is never the proof that the plan works: step 8 gathers that from the running system.
- The requirement to run the checks: `check-changed` when it is set, so only the changed scope is checked, and the `verify` command otherwise. If it wrote or changed a test file and `test-file` is set, run that file with its path in place of `<path>`. Redirect a long check's output to a file and read the file, rather than piping it into `tail` or `head`, so a slow check does not look like a hang.
- The requirement to create a short commit, and to push only when the sub-agents section says it must. Never `--no-verify`: fix what the hook reports.
- That it is already a sub-agent: it does the work itself and dispatches no sub-agent of its own. Its role ends at the commit and the report; it does not edit the pull request or review.

Require a report of fewer than 20 lines: what it built, which files changed, each test file it added or changed and the rule it guards, what it could not complete, any existing bug it found outside the task, and every **tooling problem** it hit. A tooling problem is anything that failed or needed a workaround for a reason other than the code being written: a check that failed because of the environment, a command that needed an extra flag, a flaky test, a CI step, or a workflow instruction that did not work as written. Record it even when the workaround worked: the next build will hit it too. Give the same instruction to every fix sub-agent, and note the tooling problems you hit yourself. Each goes under *Found while building*.

Add one build-log row per report, and tick the plan's **Steps** checkboxes it completed.

## 4. Run the checks

After the final task, run the checks once: `check-changed` when it is set, and the `verify` command otherwise, against the pull request's base, so the branch's plans pass together. If it fails, give the output to a new fix sub-agent. Do not fix it directly. If two fix attempts fail for the same problem, stop fixing it, put the problem at the top of the pull request body, and go on to step 5.

## 5. Run the cold review in a sub-agent

Start this step as soon as step 4 ends, including when step 4 stopped on a failure: the developer needs the review either way.

Start one **new** review sub-agent, as the sub-agents section says. Do not review the branch yourself, and do not reuse a task or fix sub-agent: they know why the code is the way it is. Give it only this prompt:

```text
Read `.factory/workflows/review-branch.md` and follow it. Return its report as your final message.

Branch: <branch>. Worktree: <absolute path>. Base: <review base>.
Scope: whole branch | fix commits since <sha>.
Goal: <the plan title and the first sentence of its opening paragraph>.
Specs: <the spec files and sections the plan links>.
Proves: <the plan's proves line>.
```

When `specs` is empty, leave the `Specs:` line out. The review base is `git merge-base <pull request base> HEAD` for step 1a, so the reviewer does not read commits the base gained since the branch was cut, and `<plan base sha>` for step 1b. The scope is `whole branch` for the first review of a plan's work and `fix commits since <pre-fix sha>` for every re-review after a fix round.

**Do not give the reviewer the plan, your reasoning, or implementation difficulties.** It judges the branch from its diff and the short goal alone.

If the report does not end with a `VERDICT:` line, start a new reviewer once more. If that also fails, put "cold review did not complete" at the top of the pull request body and continue to step 6.

## 6. Handle the review

1. **Triage.** Read each finding against the code it names. Accept it if the failure can happen. Decline it if it has no concrete failure, is out of the plan's scope, or contradicts a plan decision or the spec; write a one-line reason a reviewer can check. A finding that names redundant tests the branch added needs no failure: accept it when they repeat a rule another test already guards. Decline a BLOCKER only if you can show the failure cannot happen, never because it is inconvenient.
2. **Clean report.** If nothing is accepted, go to step 7.
3. **Fix.** Record the current commit as `<pre-fix sha>`. Give every accepted BLOCKER and RISK to **one** new fix sub-agent, with the finding IDs and text exactly as written, the files, the plan's `owns`, and the step 3 rules. Require a report listing each finding ID as *fixed* with its commit, or *not fixed* and why. Cheap accepted NOTEs go to the same sub-agent; others go under *Not done here*.
4. **Re-check.** Run the checks again, under the same two-attempt limit.
5. **Re-review.** Start another **new** `review-branch` sub-agent with `Base: <pre-fix sha>` and `Scope: fix commits since <pre-fix sha>`. Triage it the same way.
6. **Limit.** At most two fix-and-re-review rounds. Then put every unresolved BLOCKER at the top of the pull request body and set the verdict from the last review.
7. **Record.** Fill the **Review** section: one line per review (`kind · base · verdict · counts`), the **Verdict** line, each fixed finding with its commit, each declined finding with its reason. One verdict per plan when the pull request carries several. A fix-only `merge` says the fix commits are clean, not the branch: it gets its own line and never becomes the branch verdict. Add a build-log row per round.

## 7. Check what a user sees or runs

Run this after step 6. Decide from this plan's own diff (`git diff <review base>...HEAD --name-only`):

- **Skip** when nothing a user sees or runs changed: internal code with no visible effect, tests, docs, the factory. Write one build-log line and the QA line `skipped: <why>`, and go to step 8.
- **Skip, could not run** when something visible changed but `dev-server` is empty and the change cannot be exercised from a command either. The QA line is `could not run: no dev-server`, and the screen goes under **Try it**.
- **Otherwise** start one **new** sub-agent on the review role, as the sub-agents section says, with only this prompt:

```text
Read `.factory/workflows/qa-branch.md` and follow it. Return its report as your final message.

Branch: <branch>. Worktree: <absolute path>. Base: <review base>.
Goal: <the plan title and the first sentence of its opening paragraph>.
Surfaces: <the screens, commands or endpoints the diff changes, with the states the plan names>.
Report file: <a fresh path in the session's temp directory>.
```

Give it no plan reasoning and no build history, as in step 5. If its final message has no `QA:` line, read the report file first; ask the same sub-agent once more only when the file holds no report either. A report that never arrives is a tooling problem, and the QA line is `could not run`.

Triage its findings as step 6 triages a review. One new fix sub-agent gets every accepted BROKEN and UNPOLISHED finding; then the checks, a fix-only `review-branch` sub-agent on the fix commits, and one more `qa-branch` pass over what the fix touched. **One fix round is the limit**: whatever survives goes under **Worth a look**. Something QA saw that was wrong before this branch goes under *Found while building* as an existing bug. QA never blocks the handover on its own: a pass that could not run is recorded and reported, not waited on.

Copy its `QA:` line into **Review**, under the Verdict line.

## 8. Record proof

Proof is evidence that the plan's objective is met, seen on the running system, that a reviewer can check from the pull request alone. Passing tests are not proof: they check the code against what the builder expected, so they are recorded under **Checks**.

1. **List the claims.** From the plan's opening paragraph and `proves` line, write down each thing that is true after this pull request that was not before, in the words a user or operator would use. Usually two to five. Include the one thing the plan says must not change, when it names one.
2. **Show each claim with the strongest evidence it allows**, in this order:
   - **On screen:** screenshots of the flow doing it, in the state the claim is about (step 7's are the first source; "Screenshots" below says how to attach them).
   - **A real run:** the real command, request or job against seeded or local data, with its trimmed output.
   - **Data:** the state before and after, from the same run.
   - **Before and after:** for a bug or a change in behaviour, the same check on the base and on the branch, so the difference is visible.
   - **Tests, last:** only when the behaviour cannot be observed any other way (a race, a failure path that cannot be triggered by hand). Name the test, say what it pins down, and say why nothing stronger was possible.
3. **Run it yourself, or give it to one evidence sub-agent** with the claims and where to save each file. Open every screenshot and read every output it returns: you are the one vouching for it. A capture that does not plainly show the claim is not proof of it.
4. **Record it** in the **Proof** section: each claim, then its evidence. A claim you could not show says so in one line, with the reason, and becomes a step under **Try it**. **Never write that something works unless you saw it work.** Use only test, seeded or local data: never put a customer's details in a pull request.
5. **Run the checks line.** Run the plan's `proves` command when step 2 did not already run it, and put its output and the step 4 result under **Checks**. Do not state that a check passed unless you ran it.

Stop every dev server or stack this build started, yours and any a sub-agent left running.

## 9. Land, and write the pull request body

Check first: if **Review** has no verdict from a `review-branch` sub-agent for this plan, go back to step 5.

**File what the build found.** Record each *Tooling problem* and *Existing bug* under *Found while building* with `file-work`: a new intake note, or a sighting of the note that covers it. Do not file *Not done here*.

**Write the landing bookkeeping**, so that a merge at any moment leaves the trunk correct. Do each step for every plan the `**Plan:**` line lists:

- Set the plan to `status: merged` and check that `pr:` names this pull request. Tick its **Steps** checkboxes that were done. (`next.mjs` reads the claim from the open pull request, so the plan stays in flight until the merge.)
- In the roadmap, tick the plan's checkbox. Do not add lines or reorder: only `prioritise-roadmap` does that. Move each open question the build answered from **Open questions** to **Decisions** with today's date and this pull request.
- When `features` is set and the plan has a code, run `node .factory/scripts/feature.mjs <CODE> --write`, keep the feature doc's dated status line true, and move each *Not done here* item to its *Follow-ups, not yet planned* as an unchecked `- [ ]` line naming this pull request.
- Write one changelog entry from `.factory/templates/changelog.md`: `<changelog>/YYYY-MM-DD-<pr-slug>.md`. Say what a user can do now that they could not before.

Run `node .factory/scripts/check.mjs`, commit as `docs: land <plan-slug>`, and push.

**Write the body** from `git diff <pull request base>...HEAD`, as "Writing the pull request body" below says, keeping the first lines (`**Plan:**`, **Requested by**, any `**Held as draft:**`) as they are. Fill **Proof** from step 8 and **Review** from steps 6 and 7, then the build record. Reread it as the reviewer will: could they tell the work is done from the Proof section alone? Then `gh pr edit <n> --body-file <body>`.

Leave the workspace clean: `git status --porcelain` must print nothing.

**Wake the plans stacked on this one**, at this first handover only: `gh pr list --base <this branch> --state open --json number,headRefName`. Tell each one's session once, in one message, that this draft is pushed and it can catch up and continue with `build-plan`; never resend on silence. One you cannot reach is named in the brief for the person to resume.

## 10. Ready for review, then CI and the remote review

<!-- factory:import ../partials/handover.md -->

## Catching up with the base

A branch in a stack catches up by rebasing; a branch on its own merges `origin/<trunk>` and is never rebased. The `stacked-prs` skill has the commands. If `git rev-parse --is-shallow-repository` prints `true`, run `git fetch --unshallow origin` first. A conflict in the roadmap is usually another plan's tick on a neighbouring line: keep both. After catching up, `git diff origin/<base>...HEAD --stat` must show only this branch's own work. If it shows the base's files, stop and tell the developer.

## Writing the pull request body

The reader is a developer who has not read the plan, the roadmap or the build log, and who has to decide from the diff whether this is safe to merge. Everything above the build record is for that reader; the build record is the factory's own, collapsed so it does not get in the way.

**Write from the finished diff, not from the plan.** The plan says what was intended; the reviewer reviews what was built. Read `git diff --stat` and the main files first, then write. If the build differs from the plan, describe the build.

- **Why.** The problem today, for whom, and what it causes, in product terms. Do not describe the fix here.
- **What this does.** One or two sentences on the change as a whole and where it lives, then one bullet per aspect, each starting with a bold label, with the concrete names, numbers and commands a reviewer needs. Group by what the change does, not by build task.
- **What changes for you.** What a developer, user or operator notices after the merge, and what stays the same.
- **Proof.** Step 8's claims, each with its evidence. Never just "tests pass".
- **Worth a look.** Where the reviewer should spend attention: the risky or surprising change and why it is safe, config or migration needs, what you were unsure of, and what is safe to skim.
- **Before merge.** One-time steps a person must do, each naming who. Delete it when there are none.
- **Try it.** Numbered steps with exact commands, each saying what you should see, including the checks you could not run yourself.

Rules for all of it:

- **No plan vocabulary**: no task numbers, decision IDs, section marks, plan slugs or "the plan". Use the names the code uses. The plan is linked on the first line; a plan's code or number is fine in the title.
- **Plain and concrete**: short sentences, real names, paths, commands and numbers. No hedging, no praise of the change.
- **Short**: leave out what the diff already says plainly.
- **One story for several plans**: one Why and one What this does for the whole pull request.

Check before handing over: could a developer who knows the codebase but not this work review it from this body alone? If not, rewrite.

### Screenshots

Use one image per changed screen or state, and for a flow one per step, each captioned with the screen and the state. A screen that exists on the base shows its before and after.

<!-- factory:import ../partials/pr-images.md -->

## Restack after the parent merged

Use this on a stacked branch whose parent pull request has merged, before anything else. The `stacked-prs` skill has the steps; restack from the bottom of the stack up, and name any pull request stacked on this one, which can then restack in turn.

End of build-plan.
