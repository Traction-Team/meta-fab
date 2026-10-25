# Metafab Mark IV: overview

This document says what Mark IV is, why it is smaller than Mark III, and the parts it is built from. It starts from [`../mk3/overview.md`](../mk3/overview.md) and keeps its main idea. It drops the parts that need Metafab to run the work. It brings back two ideas from earlier marks: **stages as filters** from Mark II, and **scorers** from Mark III.

## The change from Mark III

Mark III is a runner. Metafab dispatches every program run, holds items at gates, scores every output, and can rewind an item. To get any value, a team must move all of its work into Metafab.

Mark IV is not a runner. Your agents already run the work, in the harness you already use: Claude Code, Codex, Cursor, opencode, Orca or nodeterm. Mark IV does four things around them:

1. **Describes the factory.** The `.fab/` folder in the repository says how work moves in this project: the **stages** work passes through, the **jobs** that move it from one stage to the next, the **scorers** that judge it, and where people decide.
2. **Installs it into every agent.** The `fab` CLI turns `.fab/` into the files that agents read: skills, `AGENTS.md`, `CLAUDE.md`, and the runtime notes for each harness. Every person on the team, and every agent, works from the same factory.
3. **Shows where the work is.** The **fab monitor** is a small floating window or menu bar app. Its **Pipeline** tab shows each stage as a bar, with one cube for each piece of work in it, so a pile-up is seen at once. Each piece of work shows the agents on it, its scores, and where it came from.
4. **Starts jobs.** The monitor's **Jobs** tab, and the next job at the foot of each opened stage, start a job in the person's own harness. A person who does not write code presses a button and answers a question. The job runs with the team's instructions, not a one-off prompt.

The evidence for this change is the factory in the earlier factory's repository (see [`research/earlier-factory.md`](research/earlier-factory.md)). It has no runner. It is steps written as skills, a table of them in `AGENTS.md`, and a few scripts. That was enough for agents to move work forward on their own, because each step was well defined. Two things were missing: you could not see the factory, and you had to know what to ask for.

## The proposition

Every team that builds with agents already has a factory. Usually it is in people's heads, in prompts that people copy, and in skills on one person's machine. When that person leaves, or a new person joins, the factory goes with them.

Two cases show the gap:

- **A small business, one builder.** A designer who can code a little builds the company's software in Cursor. He chats with the agent, one shot after another, and runs out of credits. He has no structure for planning, building and reviewing, so the results are uneven. With Metafab, he installs a fab that someone else wrote and shared. He then presses buttons: *Log bug*, *Plan feature*, *Build slice*, *Review slice*. Each one starts a well-defined job in Cursor. He gets the structure without having to design it, and he can change it later.
- **A company with many developers.** Each developer uses agents in their own way. Nobody can say where the work is: all in planning, all waiting for review, all waiting to deploy. With one shared fab, every developer's work is in the same stages. The Pipeline tab shows where work piles up, and over time, where the factory is slow. The scores show whether the work is good, and every developer sees every teammate's scores, through the git ledger. With Fab Cloud, they also see each other's agents as they run (see [Storage](#storage)).

Metafab makes the factory a file in the repository. Then:

- Every agent in every harness follows the same process.
- A new team member opens the monitor and sees how work moves, and where it is now.
- A person who does not write code can start work correctly, without knowing which words to type.
- When an agent does a step badly, a scorer shows it, you fix the job, and the fix goes to every agent on the team at the next pull.

The target experience:

1. In a repository, run `fab init`, or `fab init --template <shared fab>`, or ask your agent to "set up a fab for this repo". The agent asks how the team works and writes the stages, jobs and scorers with `fab create` and normal file edits.
2. Run `fab install`. The jobs become skills in every harness, and `AGENTS.md` gets a table of the jobs and a short map of the flow.
3. Commit. Each teammate pulls and runs `fab install`, or a Git hook runs it.
4. Open the monitor. The Pipeline tab already shows the work the repository has: the open intake notes, the approved specs, the plans, the draft PRs, the PRs that wait for review. None of it had to be made by fab, because each stage is a filter.
5. Open *Built branches* and press ▶ *Review slice* at the foot of it. A review job starts in Claude Code (or Codex, Cursor, or an Orca worktree) on the oldest PR that nobody's agent is on.
6. Developers keep working in their agents as before. They say "pull the next chunk" or "here is a bug Kat hit", and the jobs table in `AGENTS.md` sends the agent to the correct job.
7. When a job ends, its output lands in the next stage, and that stage's scorers run. A low score shows as a red mark under the cube, and as a red score ring on the artifact. Edit the job, not only the output. Run `fab install`, commit, and every agent has the fix.

## The bet

The bet from Mark III stays the same: **fix the factory, not the output.** The model is a projector. The frame (the instructions, skills and context in front of it) decides the result. A team that fixes frames improves every future run. A team that only fixes outputs fixes the same defects again and again.

Mark IV adds two bets:

- **Most of a factory is words.** A clear job, in a file that every agent loads, does most of what a runner does. The agent reads which step comes next, what that step makes, and where it must stop for a person. A runner adds dispatch and rewind. Those are useful, but a team gets most of the value before it needs them.
- **Work is already somewhere.** Plans are files, slices are lines in plans, builds are branches and PRs, bugs are tickets. A stage that is a filter over those things works on day one, in a repository with history, for work that no agent touched. A stage that is a status written by Metafab works only for work that went through Metafab.

So Mark IV puts its effort into four things that the earlier factory showed are hard without help:

- **Writing the factory down well**, so that agents can follow it.
- **Keeping every agent and every person on the same version** of it.
- **Seeing where the work is**, and how good it is.
- **Starting it**, for people who do not live in a terminal.

## What Mark IV does not do

- **It does not run the work.** There is no dispatch, no queue, and no automatic start of the next job. An agent that finishes a job says what comes next. A person or the agent starts it.
- **It does not host agents.** Sessions run in the harness you already use. The monitor starts them there and reads their state there.
- **It does not own the work's state.** A stage reads where work is from the files, branches, PRs and tickets. Metafab never writes "this is in review". If the PR is ready and not approved, it is in review. The records that fab writes say which run made which artifact, and what it scored. They link history. They never say where work is.
- **It does not type the flow strictly.** Inputs are questions for people and for the monitor's forms. They are not types that Metafab enforces.
- **It does not rewind.** History is linked where it can be (see [History](#history)). Git is the record.
- **It does not show live state without Fab Cloud.** Scores, links and finished runs go to every teammate through the git ledger, about a minute late. Teammates' agents as they run, and claims on work, need Fab Cloud (see [Storage](#storage)).

## The parts of a fab

| Part | What it is | Where it lives |
| --- | --- | --- |
| **Stage** | A place work waits, as a filter over things that already exist: files, lines in a file, slices in plans, branches, PRs, tickets. Names the job that moves work on | `fab.yaml`, `stages:` |
| **Artifact** | One thing a stage's filter finds: an intake note, an approved spec, a plan PR, a slice, a feature PR. Not declared. Found | Wherever it already is |
| **Job** | Work an agent can do. Moves work from one stage to the next, or starts new work. Instructions an agent follows. Installed as a skill. Mark III called these programs | `.fab/jobs/<name>/SKILL.md` |
| **Scorer** | One question about the artifacts in a stage, answered 0–10 by an agent. Higher is always better | `.fab/scorers/<name>/SKILL.md` |
| **Decision** | A point where a person decides: what is next, approve the plan, merge. Mark III called these gates | `fab.yaml`, `decisions:` |
| **Skill** | Know-how that jobs load: how to write tests here, how the API layer works | `.fab/skills/<name>/SKILL.md` |
| **Rule** | A process rule that every session must follow: branch names, commit titles, "main is production" | `.fab/rules/*.md` |
| **Template** | The shape of an artifact: a plan, a PR body, an intake note | `.fab/templates/*` |
| **Runtime** | What is different in each harness: how to open a worktree session, how to start a sub-agent | `.fab/runtimes/<harness>.md` |

Jobs, scorers and skills are all installed as skills, because that is how the agent tools load know-how. They are kept in separate folders so that `.fab/jobs/` shows how work moves, without the domain know-how in the way.

### Stages

A stage is a filter. It says where to look (`find`) and what must be true (`where`). Anything that matches is in the stage, whoever made it and however.

```yaml
stages:
  - id: intake
    title: Logged ideas
    kind: note
    find: files docs/roadmap/intake/*.md
    where: "status: open"
    next: triage-ideas
    slow-after: 7d
    scored-by: [clear]
  - id: specs
    title: Build specs
    kind: spec
    find: files docs/specs/*.md
    where: "status: approved"
    next: plan-feature
    slow-after: 7d
  - id: ready
    title: Approved plans
    kind: slice
    find: slices in docs/plans/*.md
    where: "status: ready"
    next: pull-work
    scored-by: [edge-cases, product-debt]
  - id: review
    title: Built branches
    kind: pr
    find: prs head:feat/*
    where: ready for review, not merged
    next: review-slice
    waits-for: code owner
    slow-after: 1d
    scored-by: [tech-debt, tests]
  - id: shipped
    title: Release notes
    kind: release
    find: files docs/changelog/*.md
    where: added in the last 7 days
    done: true
```

- **Sources.** `find` names a source and a pattern. The first sources: `files <glob>` (frontmatter in `where`), `lines in <file>`, `slices in <glob>` (headings in plans), `branches <pattern>`, `prs <query>` (GitHub, through `gh`), and `linear <query>`. A source is a small adapter in the CLI, like a harness adapter.
- **Order.** Stages are listed in flow order. That order is the Pipeline tab, top to bottom.
- **`next`** names the job that moves work out of the stage. In the monitor it is the ▶ row at the foot of the opened stage.
- **`waits-for`** names who must act before work can leave the stage. It is drawn on the stage, and the job's text says to stop for them.
- **`slow-after`** is how long an artifact may wait before the monitor marks the stage as slow. It is how bottlenecks show.
- **`scored-by`** lists the scorers that run on artifacts when they enter the stage.
- **`done: true`** marks an end stage. The monitor leaves it out of the in-flight count. Limit it to a time window in `where`.
- **No exclusion clauses.** A stage says what it holds. It does not say "and no later artifact exists". History hides an artifact that has moved on (see [History](#history)).

`fab check` warns when two stages can match the same artifact. Usually that is a mistake (a PR is a draft or it is ready). See the open questions.

### Jobs

A job is a `SKILL.md` with more frontmatter. The body is the instructions. The frontmatter tells three readers what they need: the agent (when to load it), the monitor (where to show it and which questions to ask), and the map (which stages it joins).

```yaml
---
name: review-slice
title: Review slice
description: A second agent reviews the slice's PR against its plan and the rules, then hands it to the code owner.
when: A slice PR is ready for review.
from: review              # the stage it takes work from; empty for a job that starts new work
to: merge                 # the stage its output lands in
takes: one                # one: works on one artifact | all: reads the whole stage (triage-ideas)
decides: done             # or the name of a decision in fab.yaml
worktree: current         # current | new
---

# review-slice

1. Read the PR and the slice in its plan ...
```

A job that starts new work has no `from`. It has `inputs`, which the monitor shows as a form:

```yaml
---
name: file-work
title: File work
to: intake
entries:                  # one job, many buttons
  - { title: Log bug,      fixed: { kind: bug },      ask: What went wrong? }
  - { title: Log idea,     fixed: { kind: idea },     ask: What's the idea? }
  - { title: Log feedback, fixed: { kind: feedback }, ask: What did they say? }
inputs:
  - { name: what, ask: What went wrong?, long: true }
  - { name: where, ask: Where did you see it?, optional: true }
  - { name: reporter, ask: Who found it?, default: $USER }
---
```

Rules for jobs:

- `name`, `description` and `when` are required. `fab install` builds the jobs table in `AGENTS.md` from them, so an agent knows which job fits a request without loading every job.
- `from` and `to` name stages. `fab check` checks that they exist. Metafab does not check that a job really moves work where it says. The stage filters will show it if it does not.
- `takes: one` jobs get the artifact in their opening prompt (`On: feat/context-packs-s2 · #412`). The monitor asks "Which pull request?" and selects the oldest one that nobody's agent is on.
- `takes: all` jobs read the whole `from` stage. They start at once, with no form.
- `inputs` are questions, not types. A job that needs a conversation, not a form, has no inputs, and its instructions say to ask questions first.
- `worktree: new` tells `fab run` and the monitor to start the session in a new worktree and branch. A job whose `to` stage holds PRs gets a branch that the stage filters match (`feat/<artifact>`).

### Scorers

A scorer is a small skill that asks one question about one artifact and answers with a number from 0 to 10. Higher is always better, so "tech debt" is asked as "Does it add little tech debt?".

```yaml
---
name: edge-cases
title: Edge cases
ask: Does the plan name the edge cases, and say what happens in each?
---

# edge-cases

Read the plan. List the inputs and states it touches ...
Score 0–10. Give one line for the score and one line for the biggest gap.
```

- A scorer runs when an artifact enters a stage that lists it in `scored-by`. The job's run ends with `fab score <scorer> --on <ref>`, or the monitor runs it after it sees the job end. It is a short agent run, in the same harness or a cheaper model.
- Scores are kept per artifact and per stage. A plan has an *edge cases* score in *WIP plans*. The slice that comes from it gets its own score in *Approved plans*. The history keeps both.
- The monitor draws scores as a **score ring**, a round bar chart. Each of the stage's scorers owns an equal share of the circle and fills it by its score. The fills are laid end to end, so the arc is the total. The ring is green at 7 or more, amber at 5 or more, and red under 5. A cube whose worst score is under 5 gets a red mark under it.
- A scorer does not stop work. It is information for people and for the next job. A team that wants a gate makes a decision, and the job's text says to stop when a score is low.
- `fab score` writes a score record on the machine and returns at once. `fab sync` sends it to the team, through the git ledger or Fab Cloud. Each record has an anchor, the version of the artifact it scored, so a score on a plan that changed since shows as out of date. See [Storage](#storage).

### History

One piece of work is many artifacts. A plan is a file in `docs/plans/`. Then a branch is opened for it. Then a PR is opened for the branch. Then the PR is merged into main. Each is a different thing, found by a different stage's filter. An artifact's **history** links them into one journey.

History has two uses:

1. **See the whole journey.** Open a merged PR and see the branch, the plan and the spec it came from, with the job, person and scores at each step.
2. **Show each piece of work once.** A plan that has an open PR is not waiting in *Approved plans*. It moved on. The stage must not show it.

#### Each piece of work shows once

**An artifact is hidden from its stage when it has a later artifact in its history.** The work shows only at its newest artifact. The Pipeline tab draws one cube for it, in the furthest stage it has reached.

This rule replaces exclusion clauses in `where`. A stage does not say "no plan links it". It says what it holds, and history removes what moved on.

- **Fan-out.** One plan can make three slices, and each slice a PR. The plan is hidden as soon as one child is in a later stage. Each child then moves on its own. The plan's history shows all of its children.
- **Fan-in.** One PR can build two plans, or a plan can merge two intake notes. Every parent is hidden. History is a graph, not a line, and the artifact sheet draws it that way.
- **Abandoned work comes back.** A later artifact counts unless its source says it was abandoned: a PR closed without a merge, a branch deleted without a merge, a file deleted. If the only PR for a plan is closed, the plan shows again in its own stage.
- **Done work stays done.** A release note leaves the *Release notes* stage after its time window. It still counts as a later artifact, so its PR and plan do not come back.

#### How artifacts are linked

Because stages are filters, an artifact does not need an ID from fab. fab links artifacts from what it can see in the repository. There is no database in the repository, and no person approves links. fab does its best, and shows how it made each link.

| Link | How | Who writes it |
| --- | --- | --- |
| **Agent link** | A `fab link` call an agent made as it worked: the artifacts its session worked from and made. fab adds the session, branch and run | Agents, because the fab block in `AGENTS.md` tells them to |
| **Commit trailer** | `Fab-From: docs/plans/context-packs.md` in a commit message | Jobs, by their template. People can add it too |
| **A link in the artifact** | A PR body that names its plan, a plan that names its spec in frontmatter, a slice heading in a plan, a PR that closes an issue | Templates, and people out of habit |
| **The PR changes it** | The PR's diff edits the plan file, for example to set `status: building` | Jobs that move a plan forward on its branch |
| **Work key** | Names that match: `docs/plans/context-packs.md` → `feat/context-packs-s2` → the PR from that branch → its merge | Naming rules, and `worktree: new` |
| **Found** | The stage filter found it, and nothing links it further back. It was made outside fab | Nobody |

Rules:

- **Links point back.** The newer artifact names the older one. The older one is often done, merged or owned by someone else. The newer one is being made now, by a job fab installed.
- **Stronger links win.** If an artifact has an agent link or a trailer, fab uses that and does not guess from names for that artifact. The work key is for work that fab did not make.
- **The work key** is the file name of a plan or spec, without its folder and extension. fab takes a branch's key by removing its prefix (`feat/`, `fix/`) and a slice suffix (`-s2` goes to `§ S2` of the plan). `fab.yaml` can change these rules under `history:`.
- **Nobody links by hand.** People do not add, approve or fix links. If a person had to link history, they would not use fab. Agents link as they work, and fab finds the rest.

#### Agent links

The fab block in `AGENTS.md` tells every agent to run `fab link <ref>` for each file, plan, branch, PR or ticket it works from or makes, as it goes. There is no start and no end, because in a chat session "done" is seldom clear. An agent calls it often, and a link made again adds nothing. See [`cli.md`](cli.md#links).

fab turns these breadcrumbs into history when it reads them:

1. **A session is one thread.** The artifacts that one session linked belong to the same piece of work. fab finds the session itself, from its process tree, so the agent never passes a session ID.
2. **Stage order gives the direction.** Stages are listed in flow order. If a session linked a plan slice (in *Approved plans*) and a PR (in *Built branches*), the PR was made from the slice. The agent does not need to say which came first. `--from` is needed only when the stages cannot say, for example for two artifacts in the same stage.
3. **Only what a stage finds is a step.** A reference that a stage's filter finds becomes a step in the history. Anything else the agent linked (a doc it read, a script it ran) is kept as context on the run, and stays out of the history. So an agent that links too much does no harm.

The same links also give usage. fab reads the session's transcript later and splits its tokens and cost between the artifacts it linked, by the time between links. So an artifact shows what it cost across every session that worked on it.

#### Cold start, then agent links

On the first `fab install` in a repository with history, fab has no agent links. It links what it can from trailers, links in artifacts, PR diffs and the work key. In most repositories that is enough, because people already name branches after the plan and say in the PR what it builds. What does not link is **Found**, and shows in its own stage. Its history stops there. That is expected for work that started before the fab.

From then on, agents link as they work. Each link is a record. In Git mode it is kept in the ledger, in Git refs outside every branch (see [Storage](#storage)):

- It is not in any branch, so it adds nothing to the tree, to diffs or to PRs.
- fab syncs the ledger itself. It changes no Git config, and `git pull` and `git push` work as before.
- A link names artifacts by their reference (a path, a branch, `#412`), not by commit. A squash merge drops the branch's commits from main, but the link still says what the session worked from and made.

So the history gets better as a team uses fab, with no extra step for anyone, and the cold start still works for a repository that never had it.

#### Scores in history

Scores belong to one artifact in one stage. A plan has its *edge cases* score in *WIP plans*. The PR that comes from it has its own *tech debt* and *tests* scores in *Built branches*. fab does not add them up across a history.

The artifact sheet shows each step's scores in the history. So, for a PR that had many problems, you can look back and see what its plan scored. Over time, this shows which early scores predict later problems, and so which scorer or job to fix.

The monitor's artifact sheet shows the history newest first, with the job, harness, person, scores and kind of link at each step. It reads like a run trace in LangSmith, but for the work, not for one agent.

### Decisions

Decisions are the places where a person keeps control. They are text in `fab.yaml`. The jobs that stop for them name them in `decides:`, and stages name who they wait for in `waits-for:`.

```yaml
decisions:
  triage:       { who: product lead, says: Pick what is next, in the triage-ideas conversation }
  plan:         { who: tech lead,    says: Approve the plan, as a docs PR }
  done:         { who: code owner,   says: Approve the PR }
  merge:        { who: code owner,   says: Merge the PR }
```

Metafab does not enforce them. They are drawn on the stages, and listed in `AGENTS.md`, so that every agent knows where it must stop and every person knows what they own.

### Runtimes

Most of a fab is the same in every harness. Four things are not:

| Operation | Orca | nodeterm | Plain Claude Code, Codex or Cursor |
| --- | --- | --- | --- |
| Open a worktree session | `orca worktree create --agent … --prompt …` | `open-worktree`, then `open-agent --group` | `git worktree add`, then start the session there |
| Start a sub-agent with a chosen model | The Agent tool | The Agent tool, or `open-agent --model` | The Agent tool |
| Wait for another session | `orca terminal wait` | `--after` | Run it in the foreground |
| Set up a new worktree | Orca setup script | worktree setup script | A `post_create` hook, or `fab install` by hand |

Jobs never name a harness. They say "open a worktree session for this slice". The runtime file for the current harness, installed into the session's standing instructions, says how. A new harness is one new file in `.fab/runtimes/`.

## The folder

```
.fab/
  fab.yaml                 name, stages, decisions, install targets, harness defaults
  AGENTS.md                the team's standing instructions; the source of the root AGENTS.md
  jobs/<name>/SKILL.md     how work moves
  scorers/<name>/SKILL.md  how work is judged
  skills/<name>/SKILL.md   know-how the jobs load
  rules/*.md               process rules for every session
  templates/*              plan.md, pr-body.md, intake.md ...
  runtimes/<harness>.md    orca.md, nodeterm.md, claude-code.md, codex.md, cursor.md, opencode.md
  scripts/                 optional project scripts that jobs call, such as next.mjs
```

One more thing can be in the repository but not in the folder: the git ledger, in `refs/fab/ledger/*`, that holds scores, links and finished runs (see [Storage](#storage)). It is not files in any branch. A team on Fab Cloud has no ledger unless it turns on the mirror.

A fab is a normal folder in the repository. It is reviewed in PRs, it has a Git history, and a change to the fab is a commit. **To share a factory, share this folder.** A template is a `.fab/` folder without the project's own skills and rules. `fab init --template` copies it in. The stage filters then find whatever the new repository already has. The person who installs it can change any part of it from then on.

## Install

`fab install` writes the files that each agent tool reads. Nothing outside `.fab/` is edited by hand.

| From | To | Committed? |
| --- | --- | --- |
| `.fab/jobs/*`, `.fab/scorers/*`, `.fab/skills/*` | Symlinks in `.claude/skills/<name>` and `.agents/skills/<name>` (Claude Code, Codex, and harnesses that read the same folders), and `.cursor/rules/` for Cursor | Yes |
| `.fab/AGENTS.md`, plus a jobs table, the stages, the decisions, a short map, and what every agent does in a fab (below) | Root `AGENTS.md`, between `<!-- fab:start -->` and `<!-- fab:end -->` markers. Text outside the markers stays the team's own | Yes |
| Nothing | Root `CLAUDE.md` with `@AGENTS.md`, if it does not exist | Yes |
| `.fab/runtimes/<harness>.md` | `.claude/rules/fab-runtime.md` for Claude Code, and `AGENTS.override.md` for Codex | No, these are local to each worktree |

`fab install` changes no Git config. The ledger is fetched and pushed by `fab sync`, not by `git pull` and `git push`.

The fab block in `AGENTS.md` ends with what every agent does in a fab, whatever job it runs, or if it runs none:

```
As you work, run `fab link <ref>` for each file, plan, branch, PR or ticket
you work from or make. Do it as you go, as often as you like. Do not wait
until the work is done. Add --from <ref> when you make something from
something else. It only writes on this machine.
```

By default the install is committed, because the point is that the whole team has the same factory. `fab install --local` makes every link local and git-excluded, so one person can try a fab without changing the repository for anyone else. The earlier factory used only the local mode. See [`research/earlier-factory.md`](research/earlier-factory.md) for why the default changed.

`fab check` fails when an installed file is out of date with `.fab/`. Run it in the pre-commit hook and in CI.

## Storage

fab keeps two kinds of things for a team. See [`storage.md`](storage.md) for the full design.

- **Records** are scores, history links and finished runs. They never change, and each has an ID that is unique without coordination, so copies from many machines merge with no conflict.
- **Live state** is whose agents run where now, and who has claimed which artifact. It is useless when it is late, so only Fab Cloud has it.

Every fab client writes new records to a spool on the machine and returns at once, so an agent with no network can still score. Every view reads one local index of the records it knows, its own and its teammates'. A **backend** moves records between machines. The team chooses it with `store:` in `fab.yaml`:

- **The git ledger** is free and the default. Each person's clone pushes its records to its own ref, `refs/fab/ledger/<person>/<clone>`, on the team's own remote. A ref has one writer, so a push never conflicts. `fab sync` pushes and fetches the ledger about once a minute. `git pull` and `git push` do not change, and no branch or PR gets fab files.
- **Fab Cloud** is the paid service. It has the same records and commands. It adds sync in seconds, presence (teammates' agents as they run) and claims (who has an artifact for which job). It can also mirror the records into the git ledger, so the team's data stays in its repository.

## The CLI

The `fab` CLI is for people and for agents. Every command has `--json`, and every command works without a terminal for input, so an agent can define and change a fab as easily as a person can. See [`cli.md`](cli.md).

- **Define:** `fab init`, `fab create stage|job|scorer|skill|rule|decision`, `fab list`, `fab show`, `fab map`.
- **Install:** `fab install`, `fab check`, `fab doctor`.
- **Work:** `fab work` runs the stage filters, hides what has moved on, and lists what each stage holds. `fab history <ref>` prints an artifact's history. `fab link` is how agents leave breadcrumbs as they work.
- **Run:** `fab run <job> [--on <ref>]` asks the job's inputs and starts a session in the chosen harness. `fab score <scorer> --on <ref>` scores one artifact.
- **Watch:** `fab status` lists the sessions that run in this fab on this machine, the job each one runs, and the artifact it is on. With Fab Cloud, `--team` adds teammates' sessions.
- **Store:** `fab sync` sends and gets records. `fab store` shows the backend and what waits to be sent. `fab login` signs in to Fab Cloud.

`fab install` also installs a `fab` skill. It tells an agent how to use the CLI, and how to design a fab with a team: ask where work already lives, what stages it passes through, which jobs move it, where people decide, and what goes wrong today.

## The monitor

The fab monitor is a menu bar app with a panel that can float on top of other windows. It is a view over the CLI. It has no logic of its own. See [`monitor.md`](monitor.md).

- **Pipeline.** One row per stage, in flow order. Each row is a bar of isometric cubes, one per artifact, coloured by the agents on it. Open a stage to see its filter, its artifacts with their agents and score rings, and, under a line, its next job as a ▶ row. Open an artifact to see who has agents on it, its scores, and its history.
- **Jobs.** Everything the fab can have an agent do. *Start something* (jobs with no `from`) starts a job at once. *Move work along* lists each job as `from → to`, with how many artifacts wait for it. Click one to open its sheet and start it from there.

### How the monitor knows what runs where

It reads what each harness already writes to disk. See [`research/agent-sessions.md`](research/agent-sessions.md).

- **Sessions that the monitor or `fab run` started** are exact. `fab run` writes a run record before it starts the session: the fab, the job, the artifact it is on, the inputs, the harness and the session ID. It also puts the run ID in the session's name, its branch, and the first line of its prompt.
- **Sessions that call `fab link`** are exact from the first call. fab finds the session from its process tree and makes a run record for it. Since every agent is told to link as it works, most sessions started by hand get here.
- **Sessions a person started by hand that never link** are a best guess. The folder gives the fab. The branch can give the artifact, because the stage filters know which branch a PR is on. The first prompt can name a job. A session with no match is not shown on the Pipeline tab. The monitor does not guess past what it can see.

## Toward Mark III

The parts of Mark IV are the parts a runner needs first: a fab in Git, stages that find the work, scorers that judge it, run records, and an adapter for each harness that can start a session and read its state. If a team later wants Metafab to start the next job on its own (for example, run *Review slice* on every PR that enters *Built branches*), the runner sits on top of these. Dispatch, the autonomy dial and rewind stay in [`../mk3/overview.md`](../mk3/overview.md) for that time.

## Limits and open questions

- **Harness files are internal.** The session files of Claude Code, Codex, Cursor and opencode are not documented APIs. Any update can change them. Keep one small adapter for each harness, and expect to fix it.
- **"Waits for you" is not reliable without hooks.** Claude Code writes a session status to disk. The others do not, so the monitor cannot always see that an agent waits for an answer.
- **Are stages always separate?** *Building* and *Built branches* both filter PRs, and only draft or ready splits them. Some fabs will want one artifact in two stages. `fab check` warns for now.
- **"Being worked" is not a stage.** While a job runs on an artifact, the artifact stays in its `from` stage until the job's output lands. The cube turns green. Is that clear enough?
- **Score a run, or an artifact?** Scores belong to an artifact in a stage. A job could also be scored as a run (how well did *Plan feature* do, over its last 20 runs?). That is the number that says which job to fix.
- **How good is the cold start?** Before there are agent links, history depends on trailers, links in artifacts, PR diffs and the work key. Test it on real repositories (the earlier factory first) and count how much is left as *Found*. A wrong link can hide work that has not moved on.
- **The ledger on hosts.** Some servers refuse a push to an unknown ref, and CI clones do not fetch the ledger. fab still works without it, as on one machine. Test a push to `refs/fab/ledger/*` on GitHub (with rulesets on), GitLab, Bitbucket and a self-hosted server before building on it. See [`storage.md`](storage.md#open-questions) for this and the other storage questions: clean-up, index size, out-of-date scores and signing.
- **Do scores predict?** History keeps each stage's scores, but fab does not compare them. A later view could show, for each scorer on an early stage, how its scores relate to the scores and problems of the work it led to.
- **Filter cost.** `prs` and `linear` sources call an API. `fab work` caches them, and the monitor refreshes them less often than files.
- **Team view.** Teammates' scores and history come through the git ledger. Teammates' agents as they run, and claims, come from Fab Cloud. The prototype previews the Fab Cloud view. Should Git mode show teammates' recent links ("Kat's session linked `#412` 3 minutes ago"), even though it cannot say the session still runs?
- **A plain CLI needs a terminal window.** Orca and nodeterm host their own terminals. For plain Claude Code or Codex, the monitor opens a window in the person's terminal app. Cursor runs in its own window.
- **nodeterm cannot be started from outside.** The monitor can see nodeterm's agents, but it cannot start one there yet.
- **Non-technical people still need a harness**, installed and signed in. A cloud runner could remove this later.
- **Cursor is not researched yet.** Confirm where it keeps agent sessions, whether one can be started from outside with a prompt, and which folders it reads skills and rules from. See [`research/agent-sessions.md`](research/agent-sessions.md).
- **Committed links.** Symlinks in `.claude/skills/` work on macOS and Linux. Windows needs Git's symlink support turned on, or a copy mode.
- **Names.** "Job" replaces "program", because it reads better to people who do not write code. "Fab" is the project's factory, and Metafab is the product. "Stage" and "artifact" stay from Mark II.

## What changed from Mark III

| Mark III | Mark IV |
| --- | --- |
| Metafab runs every program, dispatches work and holds items at gates | Agents run jobs in their own harness. Metafab describes, installs, shows and starts |
| `.metafab/` with `metafab.yaml` as an executable workflow | `.fab/` with `fab.yaml` as a description: stages, decisions, install targets |
| Programs have typed inputs and outputs, connected by wires | Jobs move work from one stage to the next. Inputs are questions for a form |
| Items exist only once Metafab makes them | Stages are filters. Work made before or outside fab shows in its stage |
| Gates hold items until a person or agent decides | Decisions are written down, drawn on the stages, and followed by the jobs' text |
| Scorers mark every output, and can gate | Scorers mark artifacts as they enter a stage. They inform. They do not gate |
| Items move as balls with a full history and can rewind | History links the different artifacts of one piece of work, from agent links, trailers, links in files and names. Each piece of work shows once, at its newest artifact. No rewind |
| A large canvas app is the main view | A small monitor shows where the work is and starts jobs. The repo is the main view |
| The value comes after the team moves its work into Metafab | The value comes on the first `fab install`, in the tools the team already uses |
