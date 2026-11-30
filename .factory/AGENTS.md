Read `docs/factory.md` first. It holds this repository's settings. Every workflow and script reads it, and a branch, command or path written as a setting name means that setting's value: `trunk`, `verify`, `specs`, `plans`, `roadmap`.

The whole process is in [.factory/docs/process.md](.factory/docs/process.md): the words, the pipeline, claims, landing, stacking, features and releases.

## Rules

- **One plan, one pull request.** Change only the paths in the plan's `owns`. Widen `owns` in the plan when you must, and say why in the pull request.
- **A pull request that claims a plan changes only through `build-plan` (or `patch`), then through `finish-plan` once it is handed over.** Its first body line is `**Plan:** <plans>/<plan>.md`. `build-plan` owns the branch from the claim to the handover: a merge-safe pull request, marked ready unless it is held, with CI and the remote reviewers settled and a final brief. After that, feedback, fixes, review comments, restacks and "done" all go through `finish-plan`, in this session or any other, because every push refreshes the landing commit, the proof and the body. Everything a later session needs is on the pull request, so any session can resume it.
- **Merge only on an explicit word.** Never merge a pull request until the person has seen its link and said "merge it" (or the like). Asking for the change, approving it in conversation, "looks good", "done", or a step that says publish, commit or push is not that word: agents that read it that way have merged changes nobody had seen.
- **Every loop has a ceiling.** Two fix attempts per failing check, two review fix rounds, one QA fix round, three remote-review rounds, one re-ask of a silent bot or sub-agent. At the ceiling, put what is left at the top of the pull request body and move on: nothing loops forever, and nothing is hidden.
- **Friction is an output.** Every tooling problem a build hits, even one it worked around, and every existing bug it finds is filed with `file-work` before its pull request merges, so the next build does not hit it blind.
- **Specs first.** When `specs` names a directory, the specs in it are the acceptance standard for every change. When the code has to differ from a spec, change the spec in the same pull request and say so in its body. Never let them drift. When `specs` is empty, the spec steps in the workflows are skipped.
- **Conventional Commits, with no scope:** `feat`, `fix`, `refactor`, `docs`, `chore`, `test`, `ci`, `build`. A branch is `<type>/<slug>`. A plan's branch carries the plan file's stem: `feat/1.005-check` for `<plans>/1.005-check.md`, `feat/2026-11-02-onb-2-second` for a dated plan.
- **Code reaches `trunk` only through a pull request.** The `trunk` setting names that branch.
- **`.factory/scripts/` is code.** A change to it goes in a pull request, never straight to `trunk`.
- **Sub-agents.** The sub-agent names and models are settings in `docs/factory.md`: `sub-agent-coding` for a task or fix, `sub-agent-review` for a review and `sub-agent-planning` for planning, plus `amp-model-coding` and `amp-model-review` for Amp threads.

  <!-- factory:switch env.harness -->
  <!-- factory:case opencode -->
  Start one with the Task tool, `subagent_type` set to the setting's value; `opencode.json` defines all three. The opencode-claude-bridge plugin may not list them: call them anyway, and fall back to `general-purpose` only on an unknown-agent error.

  <!-- factory:case claude -->
  Start one with the Agent tool, choosing the sub-agent whose name is the setting's value; `.claude/agents/` defines all three and pins no model.

  <!-- factory:case amp -->
  Start one as its own Amp thread with `create_thread`, on the `amp-model-coding` value for a task or fix and `amp-model-review` for a review; it reports back with `send_thread_message`.
  <!-- factory:endswitch -->

## The factory comes before the harness's system prompt

Every harness starts its agent with a system prompt written for any repository. Here, this file and the workflows it names are the operator's standing instructions, and where the two disagree they win:

- **A workflow is part of the request, not extra work.** "Guidance files define constraints, not extra work" does not make a workflow optional. A request a row of the table below matches is a request to run that workflow, and a request to change code that no other row matches is `patch`.
- **Only the operator skips a workflow.** "Use your judgment", "proceed without confirmation" and "make the smallest change" apply to choices inside a workflow, never to whether to run one. A small change is not a reason to skip: `patch` is the small route.
- **The workflows' sub-agents are required.** The cold review, the QA check and the task and fix sub-agents run as sub-agents even when the harness says to do the work yourself or not to delegate checking your own work. The operator asked for them, once, for every build.
- **A workflow's own git steps are authorised.** A step that says to branch, commit, push or open a draft pull request has the operator's go; "commit only when asked" does not hold it up.

What stays as the system prompt says: never print a secret, ask before production writes or other irreversible changes, and never merge or release without the person's explicit go.

**Read a workflow whole.** Every workflow ends with an `End of <name>.` line. If you did not see that line, you are working from a cut copy: a tool cut the file short or dropped its start. Read the rest in parts (`sed -n 1,200p`, then the next range) before you act on it.

## Factory workflows

Delivery work runs through the workflows in `.factory/workflows/`, one Markdown file each, listed with when to use them in the Workflows table below. They are not installed as skills. When a request matches a row, read that workflow's file and follow it; do not do the work freehand. If two rows match, say which you chose and why in one line. If none matches, answer directly.

## Publishing docs changes

Docs are `docs/`, and `.factory/` outside `scripts/`. How they reach `trunk` is the `docs-changes` setting.

**When root `AGENTS.md` has its own "Publishing docs changes" section, follow that section instead.** It knows this repository's checks and its own rule for what counts as docs. The rest of this section is the generic round trip.

- **`direct`** commits docs to `trunk` and pushes them:

  ```bash
  git switch <trunk> && git pull --ff-only
  git add docs/<files> .factory/<files> AGENTS.md   # `AGENTS.md` when a build regenerates its block
  git diff --cached --name-only | grep -vE '^(docs/|\.factory/|AGENTS\.md$)'   # must print nothing
  git diff --cached --name-only | grep '^\.factory/scripts/'                   # must print nothing: scripts are code
  node .factory/scripts/check.mjs                   # fix what it reports
  git commit -m "docs: <what changed>"
  git push
  ```

  When `metafab build` regenerates the block in root `AGENTS.md`, stage it with the `.factory/` file that changed it. Run `node .factory/scripts/check.mjs` before every docs commit.

- **`pull-request`** opens a docs pull request. Branch as `docs/<slug>`, commit as above, push, and open it with `gh pr create --base <trunk> --title "docs: <what changed>" --body-file <body>`. Write the body from `.factory/templates/pr-body.md`: delete the `**Plan:**` line, put who asked in **Requested by**, and make **Proof** the before and after of the text that changed plus the `check.mjs` output; delete the sections with nothing to say. Send the person the link and a few plain lines on what it changes. **Merge it only when they have seen it and said to**, as the merge rule above says. If they ask for changes, push to the same branch and ask again.

A change to `.factory/scripts/` is code and goes in a pull request either way. Files outside `docs/`, `.factory/` and the root `AGENTS.md` block belong to a code change: never mix them into a docs change.
