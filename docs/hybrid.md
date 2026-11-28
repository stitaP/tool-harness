# Hybrid mode — the local model does what it can, a frontier model does the rest

The local model (Flint on the Mac) is free to run but slow, and it finishes small, well-specified cards. A frontier model
(Claude) finishes anything, but every token costs money. Hybrid mode splits a board so the frontier model only spends
tokens on the cards the local model would get stuck on.

## How it works

- A card has an optional **assignee**. No assignee, or `local`, means this board's own workers (the local model) take it.
  Any other name — `claude`, a person — is an **external** worker: `kanban run` and the board workers skip the card,
  and that worker does it and closes it with `kanban done KEY` (the same checks run).
- `kanban hybrid` suggests the split from what each card says (`agent/src/kanban/hybrid.ts`). A card goes external when
  it is about security or accounts, user interface, integration across systems, infrastructure, money, or design; when
  it has no test command to aim at; when it has more than four files; or when it already failed the same way twice or
  took three attempts. Everything else — one self-contained module with its own test — stays local.
- A card whose goal names the test file its check runs (`Write tests/x.test.ts …` with `--test "node --test tests/x.test.ts"`)
  is marked as writing its own tests, so it may start before the test file exists (`--writes-tests` sets it by hand).

## Commands

```bash
harness kanban hybrid                 # show the suggested split
harness kanban hybrid --apply         # set the assignees
harness kanban assign US0201 local    # or: claude, or a person's name
harness kanban add "…" --parent MF020 --test "node --test tests/x.test.ts" --goal "… Write tests/x.test.ts …" --assignee claude
harness kanban run                    # works only the local cards
```

`kanban list` shows external cards as `@claude`.

## Example (Crisp & Crumb Team Apps board)

The local model got four pure modules with their own tests (finance summary, support tickets, delivery proof, sales
targets); the frontier model took accounts and permissions (security) and the team apps (user interface), and wired the
local model's modules into them as each one passed its tests.
