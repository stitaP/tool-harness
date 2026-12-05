# stitaP Tool Harness

**An AI agent that does real work on your own computer, tuned to get reliable results from small local models.**

You chat with it and it runs commands, edits files, tests its work and keeps going until the job is done. Give it a
design document and it builds the whole application card by card, and the harness itself checks every card before it
counts as done. It also builds websites and stores from maintained open-source templates, and comes with 367 ready-made
tools for finance, analytics, documents, browsers and more. It runs on a laptop with a 4 GB model file, or on any model
server or cloud API you already use.

```bash
git clone https://github.com/stitaP/tool-harness.git && cd tool-harness
./start.sh            # Windows: .\start.ps1  — checks your machine, then opens the web chat at http://127.0.0.1:7420
```

New here? **[Getting started](docs/getting-started.md)** walks you through prerequisites, choosing a model and your
first tasks.

---

## Contents

- [Getting started](#getting-started)
- [What you can do with it](#what-you-can-do-with-it)
- [Status of each part](#status-of-each-part)
- [Repository layout](#repository-layout)
- [Documentation](#documentation)
- [Development and tests](#development-and-tests)
- [License](#license)

## Getting started

**1. Prerequisites:** Node.js 20.3+ (22 LTS recommended) and git. For a model file on your own machine, also
[llama.cpp](https://github.com/ggml-org/llama.cpp).

| System | Install |
|---|---|
| macOS | `brew install node git llama.cpp` |
| Windows (PowerShell) | `winget install OpenJS.NodeJS.LTS` · `winget install Git.Git` · `winget install llama.cpp` |
| Linux | Node.js 22 from [nodejs.org](https://nodejs.org/en/download), `git`, llama.cpp ([options](docs/install-local.md#4-linux-desktop)) |

**2. Check your machine:**

```bash
./start.sh check      # ✔ fine · ! optional or needs a choice · ✖ must be fixed
```

**3. Choose a model**, one of:

```bash
./start.sh --model ~/models/Qwen3-4B-Instruct-2507-Q4_0.gguf   # a model file (download command in the guide)
./start.sh setup                                               # Ollama, LM Studio, OpenAI, Anthropic, a company gateway…
```

**4. Start:** `./start.sh`. The web chat opens at **http://127.0.0.1:7420**; Ctrl-C stops it.
Choose a project folder with **📁**, then type a task such as
`Create a small Express app with a /health route and a test, then run the test`.

The start script builds the agent when its sources change, finds model files in `~/models`, and offers the setup
wizard when no model is answering. `./start.sh --help` lists every option; `npm start` and `npm run check` do the same.

## What you can do with it

### Chat with an agent that does the work

A long-lived agent with a web chat, a terminal chat and one-shot commands. It runs real commands, reads and edits
files, searches the web, drives a browser, reads documents and keeps working toward a stated goal (`/goal`) until it is
verified. It has memory, skills, checkpoints you can roll back (`/rollback`), and approvals for dangerous commands.
It works with models from 4B parameters upward and repairs the tool-call mistakes small models make.
→ [agent-runtime.md](docs/agent-runtime.md)

### Build an application from a design document

`harness kanban design spec.md` researches your design and plans it as epics and one-day stories on a draft board.
You review and approve; workers build each card. A card is done only when its own test passes, its work is committed,
and every earlier card's test still passes. Checks that prove nothing (a test asserting only that a server exists, or
routes that return a fixed answer) are refused. → [project-builder.md](docs/project-builder.md)

### Long builds from many spec documents

`/pipeline start docs/phase-*.md` works through spec documents one after another, unattended. A document is done when
its own test passes and earlier documents' tests and pages still work.
→ [agent-runtime.md › Keep working until done](docs/agent-runtime.md#keep-working-until-done)

### Websites, stores and portals

Ask for a site and the agent starts from a maintained MIT/Apache template instead of writing one from scratch:
e-commerce (Next.js + Payload CMS, or a Nuxt storefront), Strapi CMS, a lending portal on Apache Fineract with WhatsApp
updates, docs portals, dashboards and more. `harness site build` writes a content site with a local model, one checked
page at a time, and `harness site research` adds facts with verified sources.
→ [site-templates.md](docs/site-templates.md)

### 367 ready-made tools

Deterministic tools for finance (EMI, loans, GST), analytics, documents and OCR, browser automation, CFD, code
generation and more. The agent finds them with `tool_search`; your own TypeScript code can call the same library
directly. → [tool-store.md](docs/tool-store.md) · [tool-catalog.md](docs/tool-catalog.md) ·
[tool-library.md](docs/tool-library.md)

### Run unattended and connect to other tools

Schedules (`harness cron add "weekdays at 9:00" "…"`), a Telegram/Discord/Slack/webhook gateway, an MCP server for
Claude Desktop, Cursor and VS Code, MCP clients for other servers, and an OpenAI-compatible API at `/v1`.
→ [agent-runtime.md §4–5](docs/agent-runtime.md#4-automation)

### Install it anywhere

From this repository with Node.js; `pip install stitap-harness` for machines with only Python
([python/README.md](python/README.md)); a single executable with Node built in for machines where nothing may be
installed; or as a service on a Linux server. → [install-local.md](docs/install-local.md)

### Local models and speed experiments

`bench/moe-stream` streams the experts of mixture-of-experts models from the SSD, so models larger than RAM run on a
16 GB Mac and serve the agent over an OpenAI-compatible API. → [bench/moe-stream/README.md](bench/moe-stream/README.md)

### Worked examples

[examples/](examples/README.md) holds projects the harness built end to end from a design document, such as a cookie
company's owner console, team apps and shop.

The multi-model **agent swarm** is documented separately in [docs/swarm.md](docs/swarm.md).

## Status of each part

| Part | Folder | Status |
|---|---|---|
| Agent runtime, project builder, pipelines, site builder | `agent/` | **Ready.** Compiled code is committed; `./start.sh` runs it |
| Tool library (367 tools, chains, guardrails) | `src/lib/` | **Ready** as TypeScript source to use in your own code |
| Python package | `python/` | **Ready.** `pip install stitap-harness`; tests pass with `python3 -m pytest python/tests` |
| MoE streaming engine | `bench/moe-stream/` | **Experimental** (Apple Silicon, MLX) |
| Web app: tool store, playground, docs pages | `src/pages/`, `src/convex/` | **Builds and runs.** `npm install && npm run dev` serves http://localhost:5173 (`npm run build` writes `dist/`). The tool store, docs and playground need no backend. Sign-in, the dashboard, settings and `/api` need a Convex deployment: run `npx convex dev` once (free Convex account), which writes `VITE_CONVEX_URL` to `.env.local`; without it those pages say so |
| Vectra capture: desktop app, browser extension, Rust capture engine | `desktop/`, `extension/`, `engines/` | **Source not in this repository.** Each folder holds only its design notes; the capture and video TypeScript code is in `src/lib/capture/` and `src/lib/video/` |

## Repository layout

```
start.sh, start.ps1   one-command start for macOS/Linux and Windows (logic in agent/scripts/start.mjs)
agent/                the agent runtime: CLI (harness), web chat, tools, kanban, pipelines, site builder
  bin/harness.mjs       entry point          src/  TypeScript sources      dist/  compiled (committed)
  scripts/              start.mjs, start-local.mjs (llama.cpp launcher), bundle and executable builds
  skills/  templates/  store/  ui/  test/
src/lib/              tool library: registry and 367 tools, chains, inference routing, guardrails
src/pages/ src/convex/  web app and its Convex backend (see Status)
python/               pip package: launcher, SDK and a pure-Python lite engine
bench/                model speed experiments (moe-stream)
examples/             projects built end to end by the harness
docs/                 guides and reference (index: docs/README.md)
desktop/ extension/ engines/   design notes for the Vectra capture products
```

## Documentation

**[docs/README.md](docs/README.md)** lists every guide. The ones most people need:

| Guide | For |
|---|---|
| [getting-started.md](docs/getting-started.md) | First run, choosing a model, first tasks, troubleshooting |
| [agent-runtime.md](docs/agent-runtime.md) | Everything the agent does: commands, tools, memory, skills, automation, integrations, security |
| [project-builder.md](docs/project-builder.md) | Building an app from a design document on a kanban board |
| [site-templates.md](docs/site-templates.md) | Websites, stores, CMS and lending portals |
| [install-local.md](docs/install-local.md) | Local models on macOS, Windows, Linux and servers; running as a service |
| [tool-library.md](docs/tool-library.md) | Using the 367 tools and small models from TypeScript |

## Development and tests

```bash
npm install              # build tools (TypeScript)
npm run agent:build      # compile agent/src → agent/dist
npm test                 # the agent's test suite (node --test)
python3 -m pytest python/tests
```

`npm run agent:test:store` tests the Tool Store executors. Details: [docs/testing.md](docs/testing.md).
Contributor guidelines for agents working on this repository: [AGENTS.md](AGENTS.md).

## License

**PolyForm Noncommercial License 1.0.0**, see [LICENSE](LICENSE).

You may use, modify and share this tool harness freely for **noncommercial purposes**: personal projects, research,
education, and use by charities, public institutions and other noncommercial organizations. **Commercial use is not
permitted** under this license. To use stitaP commercially, contact the maintainers through the
[stitaP organization](https://github.com/stitaP) to discuss a separate license.
