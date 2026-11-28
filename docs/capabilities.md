# Capabilities — reuse before rebuilding

The harness's job is to put **ready tools** in front of the model and let the model configure them, not to have it
rebuild them. On the cookie board the workers made 3,221 tool calls: 83% `terminal`, one `tool_search`, one
`use_tool`, while the Tool Store had `maps.geofence`, `maps.route`, `ecom.create_order`, `payment.verify` … for the very
cards that wrote them again. A small model does not go looking for tools, so the harness finds them for it.

Code: `agent/src/kanban/capabilities.ts` (matcher, index, harvest), `agent/src/tools/capability.ts` (the `capability`
and `adopt` tools), wired into `agent/src/kanban/board.ts`.

## What counts as a capability

| Kind | Source | How the worker uses it |
|---|---|---|
| `store` | the Tool Store (367 tools) | `use_tool({"name": "store:maps.geofence", "arguments": {…}})` |
| `pack` | `harness/packs/<name>/README.md` in the project | configure the pack (versions, settings, its check); never write a replacement |
| `module` | code the project already has (git-tracked, not tests) | `import { … } from "…"`, or `capability call <file> <fn> [args]` |
| `package` | open-source packages adopted with `adopt` | `import … from "<name>"` |

## The five pieces

1. **Matcher** (`matchCapabilities`). Before every attempt the board matches the card against all capabilities and keeps
   the result on the card (`card.reuse`). Plain keyword scoring, no embedding model, so it runs the same on a phone, a
   laptop or a cloud runner:
   - a shared word counts by where it is (name 5, keywords 2, summary 1) × how rare it is among all capabilities;
   - the card's **title** counts double: it says what the card is about;
   - a Tool Store tool found by one word must be found by a rare title word ("geofences" → `maps.geofence`), so tools
     that share passing words ("operational", "daily") stay out;
   - at most 3 per kind and 6 in all (`kanban.reuse_max`).
2. **Configure-first prompt**. The card prompt gets a `READY TOOLS` block with exactly how to use each one, and the
   worker is told to say which ready tool it used, or why none fit. A narrow card tool list gets `use_tool` /
   `tool_search` (when a store tool matched) and `capability`.
3. **Reuse gate**. The card doctor warns when a file the card must create is already covered by a strong match. At
   completion, a new file that re-exports two or more names of an existing module is reported (`kanban.reuse_gate:
   warn`, the default), sent back (`block`) or ignored (`off`).
4. **`adopt` tool** (reuse others' work like a person does): `search` npm or GitHub (or look up a PyPI name),
   `check` the licence against the allowed list (MIT, Apache-2.0, BSD, ISC, MPL-2.0 … — `capabilities.licenses`),
   `plan` the exact pinned install command (the agent runs it with the terminal tool, which asks for approval), then
   `record` the package.
5. **Capability index — the memory that makes new tools from finished work**. When a card is done, every code file it
   built that exports something is recorded with its summary (the file's top comment), exports, the card's check and the
   card key. Later cards find it as a READY TOOL, and `capability call` runs any exported function by name in a
   subprocess (through the terminal tool, so sandbox and approvals apply) — the module becomes a tool without anyone
   writing a wrapper. Uses are counted, so often-used capabilities rank first on a tie.

## Example projects: learning from finished work

Every project in the harness's `examples/` folder (and any folder listed in `capabilities.examples`) is a source of
ready tools. Each of its code modules and service packs is offered to cards of *other* projects as
`example:<project>/<file>` or `example-pack:<project>/<pack>`, with the card that built it and that card's check (from
the example's own `.stitap/capabilities.json`). The READY TOOLS block tells the worker to copy the file or pack folder
and adapt names and settings, instead of writing a new one. A taxi-fleet card about live tracking gets the cookie
company's `tracking.ts` (Traccar positions, knots converted to km/h) and its `fleet-traccar` pack; a card about reading
the UTR from a payment screenshot gets the OCR service and the claim desk.

Matching counts the whole top comment of a file (not only its first sentence) and short exact words: acronyms in prose
(UTR, OCR, UPI, QR, GST) and short words in paths and names (`utr-ocr/ocr.py`, `upiDirect.ts`).

To add an example: copy a finished project (its git-tracked files, with real names and private details replaced) into
`examples/<name>/`. Set `capabilities.use_examples: false` to turn the source off.

## Where the memory lives

- **Project index**: `<project>/.stitap/capabilities.json` — this project's modules and packages.
- **Shared index**: the profile's `capabilities.json`, or `capabilities.global_path` in the config. Point it into a git
  repository to share capabilities between machines and projects (the agentic-OS case): it is a small, sorted,
  line-diffable JSON file, written atomically. Modules from other projects appear as "copy or vendor <path>".

Both are plain JSON with no model or database behind them, so a phone or a small cloud runner can read and use them.

## Commands

```bash
harness kanban match US0185          # the ready tools matched to a card (and stores them on it)
harness kanban caps --cwd . geofence # how many capabilities, and a search
harness kanban reuse                 # the board's reuse rate: terminal vs ready-tool calls per card
```

Agent tools: `capability` (search / show / call / record) and `adopt` (search / check / plan / record).

## Settings

```yaml
kanban:
  reuse: true            # match ready tools before every attempt
  reuse_max: 6           # at most this many in a card prompt
  reuse_gate: warn       # warn | block | off
capabilities:
  global_path: ~/agentic-os/capabilities.json   # optional: a git-synced shared index
  examples: [~/work/finished-projects]   # optional: more example-project folders (examples/ is always read)
  use_examples: true
  licenses: [MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC]   # optional: narrow the adopt allow-list
```

## Reuse is required (2026-11-26)

The owner's rule: every project builds on what earlier projects built.

- **Design:** `kanban design` gives each epic the tested modules from the shared index and the example projects that match it ("OWN EARLIER PROJECTS"). Stories then start by copying and adapting them.
- **Cards:** a card whose READY TOOLS hold a strong copy-from module (from an example project or another project, score ≥ `kanban.reuse_min_score`, default 18, with 4 or more matched words) gets a REUSE REQUIRED line in its prompt.
- **Check:** the card's check fails with REUSE MISSING while none of its changed files imports that module or shares at least a fifth of its meaningful lines.
  - `kanban.reuse_required: warn` only comments; `off` disables the check.
  - A card file that starts with `NO REUSE: <reason>` (at least 6 words) opts out, and the reason is logged on the card.
- **Shared index:** set `capabilities.global_path: ~/.stitap/capabilities.json` in every profile, so all profiles and projects share one index.

## Capability wiki (2026-11-27)

Each reusable module gets one short page written by the model from its code, its test and the card that built it.
- **Sections:** WHAT, USE (exact signatures and one example call), ADAPT (what to change for a new project), CHECK, and GOTCHAS (lessons from the card's failures).
- **Where pages live:** next to the shared index, in `~/.stitap/wiki/`.
- **Page checks:**
  - every function a page's USE section names must exist in the source, or the page is rewritten once and then dropped;
  - a page whose source file changed (sha1 in its header) is not shown until it is rebuilt.
- **In card prompts:** pages for the top three matched modules follow READY TOOLS, so the worker reads about 300 tokens instead of the whole file.
- **In matching:** a module with a page matches on the page's words, not only its file name and top comment.
- **When pages are written:** after every finished card (harvest), in the background.
- **Commands:**
  - backfill: `harness kanban wiki build [--only part,of,id] [--max N] [--force]`
  - read a page: `kanban wiki show <module>`
  - list missing or stale pages: `kanban wiki check`
- **Turning it off:** `kanban.wiki: false`.
