---
description: Carries a plan's pull request after build-plan or patch handed it over, in any session. It applies feedback and fixes through sub-agents, answers review comments from people, settles remote review-bot threads, restacks a stacked branch whose parent merged, and ends every round the same way, with the checks, a scoped re-review, the proof and the body rewritten for what changed, the landing kept true, and a one-screen brief. For a held draft, "done" marks it ready, watches CI and the remote reviewers and ends on the final brief. Use it for testing feedback, "update the PR", review comments, "looks good", "done", "land it", "restack", or a review bot's comments. It never merges.
---

# finish-plan

The developer decides when the plan's pull request is complete, and a person merges it. Manage everything around those two decisions. Give each fix to a sub-agent with a precise brief. Do not make fixes directly in this session.

This workflow runs in any session, not only the one that built the plan. Everything it needs is on the pull request: if this session did not build it, read the body, its build log and the plans its `**Plan:**` line lists first.

<!-- factory:import ../partials/sub-agents.md -->

**Never** merge the pull request: only the person's explicit word, given after they saw the link, merges it, and approving the change in conversation is not that word. **Never** resolve a thread a person started.

**Keep the branch merge-safe.** The landing commit is already on the branch, so a person may merge at any time. After every change you push, the landing bookkeeping and the body must still be true.

Run `gh pr view --json number,isDraft,state,reviewDecision,reviews,body`. Use the result and the person's request to select the section below.

The settings are read from `docs/factory.md`: `trunk`, `verify`, `check-changed`, `stacking`, `review-bots`, `handover`, `dev-server`, `features`, `plans`, `roadmap`, `changelog`, the sub-agent keys, `amp-model-coding` and `amp-model-review`.

## Every round ends the same way

Record the commit the round starts from as `<round sha>`. After the round's fixes, and before you report:

1. Run the checks (`check-changed`, or `verify`). Skip them when the round changed only files under `docs/` or `.factory/`.
2. If a fix changed behaviour, start a new `review-branch` sub-agent with `build-plan` step 5's prompt, `Base: <round sha>` and `Scope: fix commits since <round sha>`, and handle its report as `build-plan` step 6 does. Record it in **Review** on its own line.
3. If the round changed something a user sees or runs, run `build-plan` step 7's QA pass again on what it touched.
4. If the round changed behaviour, gather the proof again for each claim it touched, as `build-plan` step 8 says, and replace the old evidence in **Proof**.
5. If the round changed what the pull request does, rewrite the sections above the build record from the diff, as `build-plan`'s "Writing the pull request body" says.
6. **Keep the landing current**, for every plan the `**Plan:**` line lists: the plan says `status: merged`, `pr:` names this pull request and its done **Steps** are ticked; its roadmap box is ticked and every open question the round answered is under **Decisions**; the feature table is current (`node .factory/scripts/feature.mjs <CODE> --write`); the changelog entry still says what is true. If the branch has no `docs: land <plan-slug>` commit, write the landing now exactly as `build-plan` step 9 does. Run `node .factory/scripts/check.mjs`, commit any change as `docs: update landing for <plan-slug>`.
7. File every tooling problem and existing bug the round turned up with `file-work`, as `build-plan` step 9 says.
8. Push, and check `git status --porcelain` prints nothing.
9. **If the pull request is ready**, the push needs CI and the remote reviewers again: post the `review-bots` comment when it is set, then do items 5 to 8 of "Hold it, or mark it ready" in section D: watch CI, the remote review, the people's side, and the final brief. A draft ends with the brief instead, its status kept (`Draft, held: …`).

## A. Feedback

Use this section when the developer tests the pull request, asks for changes, or says "update the PR".

1. If the developer has not seen a brief in this session, send the current one first, as "The brief" in section D says.
2. Send each in-scope feedback point to a fix sub-agent with the feedback, the files, the `owns` of the plans the pull request lists, and `build-plan` step 3's rules.
3. Out-of-scope feedback goes under *Not done here*; send it to `file-work` only if it is an existing bug or a tooling problem, or the developer asks.
4. End the round as above. Repeat until the developer approves.

## B. Review comments from people

Use this section when the pull request has comments from people. Comments from review bots go through "Remote review" in section D.

1. Read every unresolved thread with `gh api repos/{owner}/{repo}/pulls/<n>/comments` and `gh pr view <n> --comments`.
2. Classify each as **fix**, **decline**, or **question** for the developer. A decline needs a one-line reason a reviewer can assess.
3. Give all fixes to one fix sub-agent, naming the threads it must address.
4. End the round as above.
5. Draft one reply per thread: what changed and the commit, or why nothing changed. Show them to the developer, and post them only when the developer says so.

## C. Restack after the parent merged

Use this when `stacking` is on and the branch's parent pull request merged: the host has retargeted this pull request to the trunk, and its branch still carries the parent's commits. Restack from the bottom of the stack up: a branch stacked on this one waits until this one is done.

1. Follow the `stacked-prs` skill's restack steps.
2. Update the body's first line to `**Stacked on:** none`.
3. End the round as above, with the checks against `origin/<trunk>`. Name any pull request stacked on this one, which can now restack in turn.

When `stacking` is off, this section never applies.

## D. Done

Use this when the developer says the work is complete ("looks good", "done", "land it"), or asks to send a held draft for review.

- **A held draft:** "done" releases a hold that `handover`, the plan or the developer set; remove any `**Held as draft:**` line. A hold the build set (an unfixed BLOCKER or BROKEN finding, a failing check) is released only by fixing it through section A, or by the developer saying explicitly to send it anyway, which the brief records under **Open items**. Once nothing holds it, follow "Hold it, or mark it ready" below from item 1.
- **Already ready:** catch up with the base; if that brought in commits, end the round as above. Otherwise check that the remote review has nothing open on the head commit and send the final brief.

End with the final brief. If the roadmap or the feature has more plans, run `node .factory/scripts/next.mjs` and name the next ready ones. If a pull request is stacked on this one, say it can restack once this merges.

"Catching up with the base" below is `build-plan`'s section of that name.

<!-- factory:import ../partials/handover.md -->

End of finish-plan.
