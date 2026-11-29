---
description: Builds a small change someone asked for directly, with no plan yet, in this session. It writes a short plan, asks only when the request leaves something open that changes what it would build, and otherwise states the plan and starts without waiting; it branches from the trunk, claims the plan with a draft pull request, makes the change itself, runs the checks, always runs the review-branch workflow in a fresh sub-agent, runs qa-branch when something a user sees or runs changed, records proof, and hands over as build-plan does. Only for changes inside its limits; anything bigger goes to plan-feature. Use it for a direct request to change code that no plan covers yet; a request to change code that no other workflow matches is patch.
---

# patch

A small change still gets a plan, a cold review, a pull request that claims the plan, and proof. What it skips is the overhead that only pays off on bigger work: a separate workspace, task sub-agents and fix sub-agents. You build it yourself, in this session.

**Never** merge the pull request. **Never** skip step 5: a small change reviewed by the session that wrote it is the thing this workflow exists to prevent.

The settings are read from `docs/factory.md`, as `build-plan` reads them.

<!-- factory:import ../partials/sub-agents.md -->

## Limits

Use patch only when every one of these holds. Check them before step 1, and again whenever the change grows:

- One pull request, on its own: no other plan `needs` it, and it stacks on nothing.
- No schema or data migration, no new dependency, no new public command, endpoint or setting.
- No change to authentication, permissions, billing or secrets, and no new write to an outside system.
- At most about five non-test files and 150 changed lines.

When one fails, stop. Say which limit and why in two lines, and offer `plan-feature` (or `file-work` for a bug whose fix is not clear yet). Keep what you have on the branch; the plan that follows can build from it. Continue as a patch only if the person explicitly says to.

## 1. Write the plan

Read enough code to know what changes and where. Then write the plan in the `plans` directory, named as `plan-names` says (with a feature's next code when `features` is set and one fits):

- A bug fix: from `.factory/templates/plan-bug.md`.
- Anything else: from `.factory/templates/plan.md`, with `kind: feature` or `kind: chore`, and only the sections it needs.

The title is the pull request title. `owns` lists the files you expect to change. `proves` names what shows it works: the command or screen and what to see. `reported-by` names who asked, and where. The body is at most three short sections: what the person asked for, in their words; the change; and what must not change. A plan longer than a screen is a sign the change is past the limits.

## 2. Ask if unsure, otherwise start

The person's request is the approval: patch does not wait for a go on its plan.

Ask first only when the request leaves something open that changes what you would build: which behaviour they want, which case it covers, or a choice between two reasonable changes. Ask as few and as specific questions as you can, wait, and update the plan. Do not ask about anything the code can tell you.

When the request is clear, show the plan in at most five lines (the title, what changes, the files, how it will be proved), say in one line that you are starting, and carry on without waiting. If the person replies with a change while you build, change the plan and the branch to match.

Starting without a go changes nothing after it: the cold review and the QA check still happen, and you never merge.

## 3. Branch and claim

```bash
git fetch origin
git branch --show-current && git status --short
gh pr view --json number,state,headRefName    # the starting branch's open pull request, if any
```

If the starting branch has an open pull request, this is not a patch: the change joins that pull request through `build-plan` (or `finish-plan` once it is handed over). Otherwise branch from the trunk and claim at once, so other sessions see the plan and its `owns` while you build:

```bash
git switch -c <type>/<plan-file-stem> origin/<trunk>   # uncommitted edits made on the trunk come along
```

Set the plan to `status: building`, commit it alone as `docs: claim <plan-slug>`, and push with `-u`. Open the draft from `.factory/templates/pr-body.md` with `**Plan:** <plans>/<plan>.md` as the first line, **Requested by** filled, and only **Why** written: `gh pr create --draft --base <trunk> --title "<plan title>" --body-file <body>`. Set `pr: <n>` in the plan, commit, push.

## 4. Build it and run the checks

Make the change yourself. Follow `AGENTS.md`, and change only paths in `owns`; if you need another, add it to `owns` and say why in the pull request. A bug fix gets one regression test that fails without it; otherwise follow `build-plan` step 3's rule for tests. Record every tooling problem you hit, even one you worked around.

Commit with the plan title as the message. Run the checks once: `check-changed` when it is set, `verify` otherwise. Fix what fails yourself and commit again.

## 5. Run the cold review in a sub-agent

Start one **new** review sub-agent with exactly `build-plan` step 5's prompt: `Base: $(git merge-base origin/<trunk> HEAD)`, `Scope: whole branch`, the plan title as the goal, and its `proves` line. Give it nothing else: not the plan, not your reasoning.

Triage its findings as `build-plan` step 6 does. Record the commit as `<pre-fix sha>`, fix accepted BLOCKERs and RISKs yourself, cheap NOTEs too, and run the checks again. Whenever you fixed anything, start one more new review sub-agent on the fix commits only (`Base: <pre-fix sha>`, `Scope: fix commits since <pre-fix sha>`). One fix round; anything left goes at the top of the pull request body.

## 6. Check what a user sees or runs

Run `build-plan` step 7: its skip rules, its prompt to a new `qa-branch` sub-agent, and its triage. Fix accepted findings yourself, in one round, run the checks again, and get a fix-only review sub-agent as step 5 does.

## 7. Prove it, land it and hand over

1. Gather the proof as `build-plan` step 8 says: each claim shown on the running system, not passing tests.
2. Land and write the body as `build-plan` step 9 says: file what you found, write the landing commit, write the body from the diff with **Proof**, **Review** and the QA line filled, push, and `gh pr edit <n> --body-file <body>`.
3. Do `build-plan` step 10: mark it ready unless it is held, watch CI and the remote reviewers, settle their threads, and end on the final brief.

From here the pull request belongs to `finish-plan`: feedback, fixes, review comments and "done" go through it, in this session or any other.

End of patch.
