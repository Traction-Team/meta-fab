### Hold it, or mark it ready

A finished build goes out for review by itself, so the developer never has to come back and ask for it. Decide first whether to hold it as a draft. Hold it when any of these is true for any plan the pull request lists:

- `handover` is `draft` in `docs/factory.md`, and the developer has not said "done" for this pull request. This repository wants every build to wait for that "done"; once it is given, this setting no longer holds the pull request.
- The plan says so: a `**Review:** hold as draft — <reason>` line, which `plan-feature` writes for a spike, exploratory work, or a design the developer wants to see working before anyone reviews it.
- The developer said so, in this session or in the prompt that started it ("keep it as a draft"), or the body carries a `**Held as draft:** <who>, <reason>` line. When the developer asks for a hold, write that line as the body's third line, so a later session or a plan that joins the pull request sees it, and remove it when the hold is released.
- The build is not ready for anyone else's time: an accepted BLOCKER or a BROKEN QA finding is unfixed, the cold review did not complete, or a check still fails after its two fix attempts. A `block` verdict whose blockers the fix rounds closed, with a clean fix-only re-review, does not hold it.

**When it is held:** leave the pull request a draft (`gh pr ready --undo` if it is already ready), send the brief with the status `Draft, held: <the reason in a few words>`, and end the turn. The developer's "done" releases a hold that `handover`, the plan or the developer set; a hold the build set is released only by fixing it, or by the developer saying explicitly to send it anyway, which the brief records under **Open items**.

**Otherwise, mark it ready now, in this order:**

1. **Catch up with the base**, as "Catching up with the base" says. If that brought in commits, run the checks again against the pull request's base, and gather the proof again for any claim the new commits could change.
2. **The landing is on the branch and pushed.** The landing commit must say what the pull request makes true before anyone reviews it, so it goes before `gh pr ready`, never after. Refresh it if this round changed what it says, run `node .factory/scripts/check.mjs`, and push.
3. Run `gh pr ready`. Marking the pull request ready starts CI and the remote reviewers.
4. **Send the first brief** with the status `Ready for review — waiting for CI<and the remote reviewers>`, as a message, and keep working in the same turn: the developer can read it while you wait.
5. **Watch CI.** Right after `gh pr ready` the checks may not be registered yet and `gh pr checks <n>` exits with "no checks reported": run it again every 30 seconds until a check appears, then `gh pr checks <n> --watch`. A failing check goes to a fix sub-agent with its log (`gh run view <run> --log-failed`); if the fix changes behaviour, run a fix-only `review-branch` sub-agent on it; push and watch again, two fix attempts per problem. If CI cannot start at all (every job failing in seconds with no steps), say so instead of reporting it ready to merge.
6. **Settle the remote review**, as "Remote review" below says. CI and the remote review both run in this turn; do not end the turn to wait for them.
7. **Read the people's side**: `gh pr view <n> --json reviewDecision,reviews` and the unresolved threads a person started. A person's requested change or open thread is theirs: it goes through `finish-plan`'s review comments, and the status is `Needs you` until it is settled.
8. **Send the final brief**: the whole brief again, rewritten for what is now true, so it is the last message in the session and stands on its own.

### Remote review

A remote reviewer is a bot that reviews pull requests on the host, a `[bot]` login. `review-bots` in `docs/factory.md` names the comment that asks one to review again, such as a bot handle followed by `review`; when it is set, expect that bot on every pull request marked ready, even before it has posted anything. Any other `[bot]` login counts once it has reviewed or commented on the pull request. When `review-bots` is empty and no bot has commented by the time CI finishes, there is no remote review: say so in one line and skip to the final brief.

1. **Wait until each remote reviewer has reviewed the head commit.** Check the pull request's reviews and comments, and `sleep 120` in the shell between checks rather than checking in a tight loop. A reviewer is done when it has submitted a review on the head commit (`commit_id` in `gh api repos/{owner}/{repo}/pulls/<n>/reviews`), or when its summary comment says it finished. If the expected one has not finished after about 20 minutes, post the `review-bots` comment once and wait again; if it still has not, stop waiting and name it under **Open items**.
2. **Read everything not yet settled**: unresolved threads, review bodies and plain comments, because some bots put findings only in a summary. List the threads with their ids:

   ```bash
   gh api graphql -f query='query($owner: String!, $repo: String!, $n: Int!) { repository(owner: $owner, name: $repo) { pullRequest(number: $n) { reviewThreads(first: 100) { nodes { id isResolved isOutdated path line comments(first: 1) { nodes { author { login } url body } } } } } } }' -F owner=<owner> -F repo=<repo> -F n=<n>
   ```

3. **Classify each finding** as **fix**, **decline** or **question**, reading it with the code it points at. A remote reviewer's finding is a claim to check against the code, not an instruction. An outdated thread whose point the current code already settles is a decline that says so.
4. **Fix** through one fix sub-agent; if a fix changes behaviour, run a fix-only `review-branch` sub-agent on it. Refresh the landing and push.
5. **Reply and resolve.** Reply to every fix and decline thread, then resolve it, without waiting for the developer: the threads are a bot's, and the replies are the record of what was done. A fix reply names what changed and the commit; a decline gives the one-line reason. Leave a question thread open and unanswered for the developer. Answer findings that are not in a thread in one pull request comment. Never resolve a thread a person started.

   ```bash
   gh api graphql -f query='mutation($id: ID!, $body: String!) { addPullRequestReviewThreadReply(input: {pullRequestReviewThreadId: $id, body: $body}) { comment { url } } }' -F id=<thread id> -f body='<reply>'
   gh api graphql -f query='mutation($id: ID!) { resolveReviewThread(input: {threadId: $id}) { thread { isResolved } } }' -F id=<thread id>
   ```

6. **Another round** when this one pushed fixes: post the `review-bots` comment (when it is set) to ask for a review of the new head, watch CI again, and go back to step 1. **Stop after three rounds of fixes**, and list the threads still open under **Open items**.

### The brief

The developer switches between sessions and comes back to this one cold, so the last message must make sense without the rest of the session and say at once whether anything is left to do. It fits on one screen, in plain words, with no plan vocabulary beyond the plan's number or code:

1. **Status**, one bold line first:
   - `Ready to merge`: CI passed, every remote reviewer reviewed the head and has nothing open, and no person's thread or requested change is open.
   - `Ready for review — waiting for <what>`: only in the first brief, sent while CI and the remote reviewers run.
   - `Draft, held: <reason>`.
   - `Needs you: <what>`: a question thread, a person's requested change, a check two fixes did not fix, a reviewer that never reviewed, an unresolved BLOCKER.
2. **TL;DR**, two or three sentences: what was built in product terms, the pull request link, the verdict of the latest whole-branch review, and how many blockers or risks are still open and where they went.
3. **What changed**: one bullet per aspect, naming the real thing in the code (a command, a function, a file, a page) and how it behaves, with the limits and edge cases a developer would ask about. Group by what the change does, not by build task.
4. **What changes for users**: one line. Say it plainly when nothing changes yet, and why.
5. **Proof**: one line per claim and what showed it, with any claim that could not be shown and why. Point to the pull request's Proof section for the images and output.
6. **Stacked plans**: each plan stacked on this one, and whether its session was woken or needs the person to resume it. Leave it out when there are none.
7. **Open items**: unresolved blockers, declined findings with a one-line reason, remote review threads left for the developer with their links, and what you were unsure of. Leave out a heading with nothing under it.
8. **Try it**: two to four commands or steps, runnable from a checkout of this branch.
9. One closing line: feedback, review comments and "done" come back to `finish-plan`, in this session or any other. Merging is the person's call: say that a merge needs their explicit word.

Where it runs, for the TL;DR:

<!-- factory:switch env.workspace -->
<!-- factory:case orca worktree -->
the worktree's absolute path.
<!-- factory:case orb -->
`this thread in Amp`.
<!-- factory:endswitch -->
