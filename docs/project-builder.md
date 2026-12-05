# Project builder: from a design document to a working app

The agent can build a whole application for you, one small piece at a time, on a **kanban board**. You give it a
design document; it researches it, plans the work as cards and builds each card. A card is finished only when the
harness itself has checked it: its own test passes, the work is committed, and everything finished before it still
works. A model cannot simply declare a card done.

This guide covers the workflow and the checks. The full list of board, project and folder commands is in
[agent-runtime.md › Projects, working folders and boards](agent-runtime.md#projects-working-folders-and-boards).

- [The workflow at a glance](#the-workflow-at-a-glance)
- [1. Plan: design → draft board](#1-plan-design--draft-board)
- [2. Review and approve](#2-review-and-approve)
- [3. Build: workers run the cards](#3-build-workers-run-the-cards)
- [4. How a card is checked](#4-how-a-card-is-checked)
- [5. Watching, steering and stopping](#5-watching-steering-and-stopping)
- [6. Sharing the work with another model](#6-sharing-the-work-with-another-model)
- [7. Reviews and reuse](#7-reviews-and-reuse)
- [8. Settings](#8-settings)
- [9. Troubleshooting](#9-troubleshooting)

---

## The workflow at a glance

```bash
harness kanban design specs/app.md --project ~/work/app --board "App v1"   # research + plan → draft board
harness kanban approve "App v1"                                           # after your review: cards become ready
harness kanban run                                                        # build ready cards (or "Run workers" in the web UI)
harness kanban list                                                       # progress
```

`harness` here means `node agent/bin/harness.mjs` (or the global command after `cd agent && npm link`). Add
`-p <profile>` to use a profile's model, for example a stronger cloud model for planning.

## 1. Plan: design → draft board

`kanban design` accepts Markdown, text, HTML, PDF, Word/RTF/ODT, a web page or a folder of them. It:

1. **Reads** the document part by part: goals, components, requirements, constraints, open questions.
2. **Researches** the technologies and open questions on the web, official documentation first, and keeps the source
   of every finding.
3. **Looks for prior art**: free-licensed GitHub projects that already do the same thing (never run, only read).
4. **Plans** epics (main features, `MF010`) in build order, each with 2–8 one-day stories (`US0101`, `US0102`, …).
   Every story has a context capsule, steps, a check command, test cases and acceptance criteria.
5. **Checks** each story (at least two steps, testable acceptance, a safe check command, one-day size) and opens every
   reference link. Stories it cannot fix are flagged "⚑ needs review" for you.
6. Creates a **draft board**: every card waits in the backlog, so nothing runs until you approve.

Everything the run produced is kept in `<project>/.stitap/design/<name>-<date>/` (the source spec, research notes,
downloaded PDFs, prior art, the plan and a report). Use `--lean` with slow models and small builds, `--no-research`
to skip the web, and run the same command again to resume an unfinished run.

## 2. Review and approve

Open the web chat's **Kanban** tab: each card shows its story, steps, checks and any flags. From a phone, use
**✅ Review stories**: tick stories to approve them and comment on stories or whole features. **💬 Apply my comments**
has the agent rewrite the commented cards; **▶ Run approved** starts work on the ticked ones.

From the terminal:

```bash
harness kanban show US0101              # one card in full
harness kanban approve "App v1"         # the whole board
harness kanban approve "App v1" US0101 US0102   # only these cards
harness kanban goldfish "App v1"        # optional fresh-eyes review before building (§7)
```

## 3. Build: workers run the cards

```bash
harness kanban run        # works the ready cards of the active board, then exits
harness serve             # the server also runs the workers for the active board, in the background
```

A worker picks the next ready card whose dependencies are done, works on it in the card's folder, runs the card's
check command and commits the work under the card key (`US0101: …`). While a card runs, a git hook refuses commits
that do not start with its key. Each card gets up to 5 attempts; every new attempt gets the previous failure and a
different approach. To keep building until the board is empty, run `kanban run` in a loop or keep `harness serve`
running.

## 4. How a card is checked

When a worker says a card is done, the harness runs these checks in order. The first one that fails sends the card
back with the reason, and the next attempt starts from that reason.

| # | Check | Fails when |
|---|---|---|
| 1 | Dependencies | a card it depends on is not done yet (the card goes back to ready and waits for it) |
| 2 | Model API | the model API refused (rate limit, overload): not counted as an attempt; the card waits 5, 10, 20, then 30 minutes |
| 3 | Worker finished | the worker's session ended in an error |
| 4 | Files | files or exports the card names are missing |
| 5 | Committed | its work is not committed under the card key, or files are left uncommitted |
| 6 | Own check | the card's check command fails, or its test files are missing |
| 7 | **Hollow check** | the check passes but proves nothing (see below) |
| 8 | Verification | an extra verification step for the card fails |
| 9 | **Regression gate** | the checks of cards finished earlier no longer pass |
| 10 | Reuse gate | a new file only repeats what an existing module already does |

**Hollow checks.** A check the card wrote for itself must be able to fail. The harness refuses, for example:

- a health function that always returns true, or a script that only checks that a file exists;
- a JavaScript test whose only assertion checks that a value exists (`assert.ok(server)`), or that has no assertions;
- a check that filters tests by name but only runs other cards' tests;
- three or more routes in the card's files that answer a fixed value whatever the request
  (`add('GET', '/api/me', () => ({ ok: true }))`). These pass a "no 404" test while hiding the real routes.

**Regressions.** When a card's own check passes but breaks earlier cards, its test files are locked
(`.stitap-protected`), so the next attempts fix the code instead of rewriting the test. A card that keeps breaking
earlier cards is split into one **"Restore …" card** per broken check, run in order.

**Housekeeping.** After every attempt, and after every test command, the harness stops processes the worker left
running in the project folder (test servers, test runners), so they do not hold ports and memory.

When every check passes the card becomes **done**. A card that runs out of attempts becomes **blocked**, with the
reason in its comments.

## 5. Watching, steering and stopping

```bash
harness kanban list                         # every card and its status
harness kanban show US0101                  # the card, its attempts, comments and the last check output
harness kanban report                       # board summary
harness kanban comment US0101 "Use the existing auth module in src/auth.ts"   # the next attempt reads it
harness kanban update US0101 --status ready # send a blocked card back to work (after fixing the cause)
harness kanban resume                       # re-queue cards interrupted by a crash or a stop
```

The web UI's **Kanban** tab shows the same board live, with each card's history and the worker's output.

To stop, press Ctrl-C in the terminal running `kanban run` (or stop `harness serve`). The running card is re-queued
by `kanban resume` or the next run.

## 6. Sharing the work with another model

**Hybrid mode** sends small, self-contained cards to the local model and hard ones (UI, security, integrations,
money, cards without a test) to a stronger worker:

```bash
harness kanban hybrid               # proposes the split
harness kanban hybrid --apply       # applies it
harness kanban assign US0101 claude # give one card to an outside worker (or: local, or another agent name)
```

A card assigned to an outside worker is skipped by the local workers, and that worker may commit under the card's
key. When it is finished, `harness kanban done US0101` runs the same checks as above. Details:
[hybrid.md](hybrid.md).

## 7. Reviews and reuse

- **Goldfish review** ([goldfish-review.md](goldfish-review.md)): a fresh-context review of the board, its epics and
  cards by several reviewer personas. It comments on the cards; `--resolve` proposes fixes and `--apply` writes them.
- **Capability wiki** (`harness kanban wiki build`): a short how-to-reuse page for every module in the project,
  written from its code and tests and shown to later cards.
- **Reuse first** ([capabilities.md](capabilities.md)): before building, each card is shown the existing modules and
  earlier example projects that already do part of its job, and is expected to use them.

## 8. Settings

Under `kanban:` in `~/.stitap/config.yaml` (or a profile's `config.yaml`):

| Setting | Default | Meaning |
|---|---|---|
| `workers` | 1 | cards worked at the same time by `kanban run` |
| `max_attempts` | 5 | attempts before a card is blocked |
| `attempt_minutes` | 180 | time budget for one attempt |
| `test_timeout_s` | 600 | time limit for one run of a check command |
| `enforce_commit_keys` | true | commits must start with the running card's key |
| `verify` | true | run the extra verification step |
| `import_draft` | true | `kanban import` creates draft cards that wait for approval |
| `reuse_gate` | warn | `warn`, `block` or `off` for cards that duplicate an existing module |

Change one with `harness config set kanban.workers 2`.

## 9. Troubleshooting

| Symptom | What to do |
|---|---|
| `no ready cards` | Every card is done, blocked or waiting on another card: `harness kanban list`, then read the blocked card's comments |
| A card fails the same way every attempt | Read `kanban show <key>`; add a comment with the missing fact or the file to use, then `kanban update <key> --status ready` |
| `HOLLOW CHECK — the check passed but proves nothing` | The card's test must check real results; the message names the file and the reason |
| `breaks the check of …` | The card's change broke an earlier card; its own test is now locked, so fix the code |
| `waiting … for the model API back-off` | The model API is rate limiting; the card resumes by itself |
| Commits are refused: `commit message must start with the active card key` | A card is running; start your commit message with its key, or assign the card to yourself with `kanban assign <key> <name>` |
| Leftover servers or test runs | The harness stops orphans in the project folder after each attempt; to stop one yourself, name the project folder in the command |
