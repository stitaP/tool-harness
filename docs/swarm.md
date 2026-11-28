# Agent swarm: several models build one app at the same time

`harness kanban swarm` runs the active kanban board with a team of AI agents instead of one model. Each agent is a
different model, with its own API key and its own strengths. A Manager hands every ready card to the agent best suited
to it, and up to 30 cards are built at the same moment, each in its own git worktree. A card only counts as done when its
own tests pass and the tests of every finished card still pass, the same gate a single agent has.

## How it works

1. **Agents.** Each agent is an entry under `agents:` in the profile's `config.yaml` with a `swarm:` block. The entry sets:
   - the model, its base URL and the name of the env variable that holds its key;
   - `strengths`: what the agent is good at (`ui`, `backend`, `ml`, `tests`, `docs`, `research`, `general`);
   - `max_parallel`: how many cards it may build at once.
2. **Health probe.** At start the swarm sends each agent a short request. An agent that does not answer in time is
   benched for the run (its lane shows *benched*).
3. **Manager.** Every round it does three things:
   - reads each ready card and sorts it into a kind (ui, backend, ml, tests, docs, research or general) from its title
     and summary;
   - gives the card to the healthy agent with that strength and the most free room;
   - when an agent's cards fail on model errors three times in a row, benches that agent and moves its cards to others.
4. **Workers.** Each card runs as a session on its agent's model and key (`applyAgent`), in its own git worktree, and is
   merged when done. The board checks never change:
   - the dependency order between cards;
   - the card's own definition-of-done test, plus the tests of every finished card;
   - the reuse gate (ready tools from earlier projects first).
5. **Limits.**
   - `kanban.workers` sets the total number of cards at once; the harness never runs more than 30.
   - Each agent stays within its own `max_parallel`.
   - Providers limit requests per account, so start with fewer agents and raise the number once they run cleanly.
6. **Timeline.** Every probe, assignment, start, tool call, finish and bench goes to `<project>/.stitap/swarm.jsonl`. The
   timeline holds card keys, titles, tool names and file paths, never keys or prompts. The live view and the videos read it.

## Same rules as one agent, one shared wiki

A swarm agent works a card exactly as a single agent does:
- **Same prompt.** It sees the same READY TOOLS from earlier projects and the same capability wiki pages.
- **Same checks.** It passes the same reuse gate (REUSE MISSING) and the same done checks.
- **Same index.** Every profile and every agent reads and writes one capability index (`capabilities.global_path`), so a
  module one agent finishes is a ready tool for every later card, whichever agent or app takes it.

When a card is done, its modules go into the index with the agent that built them (`origin.by: worker:<agent>`), and a wiki
page is written for each. A card built in a worktree gets its pages after its work is merged into the main checkout,
because before the merge the page's source file does not exist there yet.

The swarm also records itself in the same wiki (`~/.stitap/wiki/` next to the module pages). These pages come from the
timeline and the board, not from a model, and are rewritten every round in which a card finishes:

| page | what it holds |
|---|---|
| `swarm/<app>.md` | agents and models, who built which card and in how many minutes, retries, open cards, benched agents, the modules recorded for reuse |
| `agents/<agent>.md` | the agent's track record by kind of card (done, failed, success rate, typical minutes) across every app |
| `agents/records.json` | the same numbers, which the Manager reads |

When several agents have room for a card, the Manager prefers the one with the better record for that kind of card. A
failure caused by a model outage does not count against the agent's record.

## Config

```yaml
kanban:
  workers: 16          # total cards at once (hard cap 30)
  worktrees: true      # each card in its own git worktree
agents:
  nemotron:
    model: { provider: openai, base_url: "https://integrate.api.nvidia.com/v1", name: nvidia/nemotron-3-ultra-550b-a55b, api_key_env: NV_KEY_NEMOTRON }
    swarm: { strengths: [backend, ml, research], max_parallel: 3, manager: true }
  minimax:
    model: { provider: openai, base_url: "https://integrate.api.nvidia.com/v1", name: minimaxai/minimax-m3.1-flash, api_key_env: NV_KEY_MINIMAX }
    swarm: { strengths: [ui, general, tests], max_parallel: 4 }
```

- Keys go in the profile's `.env` (`~/.stitap/profiles/<name>/.env`), never in `config.yaml` or the repository.
- An agent with `enabled: false` stays out of the swarm.

## Commands

```bash
harness -p swarm kanban swarm --probe                 # check every agent's endpoint, then stop
harness -p swarm kanban swarm                         # run the board with the swarm until it is finished
harness -p swarm kanban swarm --minutes 120 --max 20  # stop starting new cards after 2 h; at most 20 cards at once
touch <project>/STOP                                  # finish the running cards, start no new ones
harness -p swarm kanban swarm build apps/a apps/b …   # several apps one after another: design → approve → swarm → videos
touch apps/STOP-ALL                                   # stop before the next app
harness -p swarm kanban swarm video <project>         # record the videos of a finished build again
```

`kanban swarm build` takes app folders that each hold a design doc in `design/*.md`. For each folder it:
1. drafts the board (an unfinished draft resumes where it stopped);
2. approves the board and makes it the active one;
3. runs the swarm on it;
4. records the 16:9 and 9:16 videos;
5. marks the app `.stitap/swarm-done`, so a rerun skips it.

While a swarm runs it holds the harness's background-ticker lock. A `harness serve` on the same profile therefore only
watches the board; it does not start or re-queue cards.

## Watching and recording

The live view is part of the harness web UI: run `harness -p swarm serve` and open `/swarm` (add `?board=<name>` for a
board that is not the active one). The event stream needs the UI's token.

For a timeline without a running harness, or to make a video:

```bash
node media/swarm/view.mjs <project>                       # standalone live view: http://127.0.0.1:4790/
node media/swarm/view.mjs <project> --replay 120          # replay the timeline 120x faster
node media/swarm/record.mjs <project> --app "GridSight"   # narrated 1080p video of the build (time-lapse)
VERTICAL=1 node media/swarm/record.mjs <project>          # 9:16 reel for LinkedIn and phones
```

The live view shows:
- one lane per agent, with the cards it is building and the file it is writing or the test it is running right now;
- the Manager's latest assignment;
- an activity feed;
- a mosaic of every card on the board, which fills in green as cards pass their tests.
