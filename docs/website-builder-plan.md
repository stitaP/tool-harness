# Website builder: a tool-led pipeline that a small model can run

*Written 2026-11-17 after the India-toy-crafts build (Flint 40B on TokenWing, 16 GB M4 Mac): about 12 hours of design
runs and 27 kanban cards for one 745-byte page. This plan replaces the "LLM plans, LLM writes HTML" path with a fixed
pipeline in which tools do the building and the model only fills schemas.*

## 1. Why the current path fails

| Step today | What happened | Root cause |
|---|---|---|
| `kanban design` plans the board | 7 design runs; the plan is 27 free-form stories | The planner is the model. On a slow reasoning model every planning call costs minutes and the plan is still generic ("Add shared stylesheet", "Validate pages") |
| Stories point at files | Cards say "read `specs/design.md`" | Facts are not in the card, so every worker re-reads 5–6k tokens (≈5 min at 20 tok/s) before it does anything |
| Workers write HTML/CSS by hand | US0011 took 27 min, US0012 12 min for an empty commit, US0013 bounced on a `grep` with unbalanced quotes | The model wrote the test command and the code. Overlapping cards, 5 "Validate" cards that only re-run the site check, no template |
| Done is judged | A judge model looped; now a deterministic check decides | Fixed this week (quickCheck, state note, write-nudge, malformed-command guard) but these are guard-rails on a bad plan, not a better plan |

The harness **already owns** the pieces a better path needs and did not use them: `site_template` (a catalog of 18
pinned open-source sites, 3 adapted), `page_check` (headless Chromium over every page), `webtest` (Playwright
scenarios), `/pipeline`, the sandboxed browser search. The toy-crafts request was routed to the generic kanban
designer instead, and the catalog has no template for a plain content/informational site (every entry is a
Next/Nuxt application).

## 2. What the research says

Open-source builders that work with weak models all do the same three things:

1. **Start from a working template, never from a blank file.** bolt.diy ships 15+ starter templates and its own FAQ
   says local models "fall short" when asked to write whole apps ([bolt.diy FAQ](https://stackblitz-labs.github.io/bolt.diy/FAQ)).
   Dyad and Open Lovable scaffold a React/Next app, run it in a sandbox and let the model edit, not author
   ([Dyad](https://github.com/dyad-sh/dyad), [Open Lovable tutorial](https://www.firecrawl.dev/blog/open-lovable-tutorial)).
2. **A fixed procedure, not a free plan.** GPT-Pilot: spec written to disk → architect picks and installs the stack →
   tasks → the developer sees only the files of the current task
   ([GPT-Pilot index entry](https://aiagentindex.mit.edu/2024/pythagora-v1-gpt-pilot)). OpenHands' decomposition rule:
   tasks "a single agent can solve in one shot, that can be parallelized, and that can be easily verified"
   ([OpenHands blog](https://openhands.dev/blog/automating-massive-refactors-with-parallel-agents)).
3. **Shrink the harness for the small model.** The CMU paper *Better Harnesses, Smaller Models* (2026): a step-by-step
   procedure in the system prompt, the tool set cut from 40+ MCP tools to seven, an anti-loop hook, task-specific tools
   replacing long-context ones. Result: gemma-4-26b went from 31.4 to 80.2 (the frontier model: 89.7) at 4% of the
   cost, "recovering 89.7% of LLM performance". Sub-agents did not adapt; a harness tuned for one small model does not
   transfer to another ([arXiv 2607.08938](https://arxiv.org/html/2607.08938v1)). A second 2026 study wraps the agent
   in a fixed-state controller with one tool per state, output validation and bounded retry
   ([arXiv 2608.26197](https://arxiv.org/html/2608.26197)).

Two platform facts make "the model fills a schema" cheap and safe:

- **Schema-constrained output.** llama-server takes `response_format: {type: "json_schema", json_schema: …}` and
  converts it to a grammar; the model cannot emit a token that breaks the schema
  ([Liquid AI docs on llama.cpp structured output](https://docs.liquid.ai/deployment/on-device/llama-cpp/structured-output),
  [simplified.guide](https://www.simplified.guide/_export/xhtml/llama-cpp/server-constrain-json-schema)). TokenWing is
  llama.cpp, so Flint gets this for free. No more empty JSON, no more quoting bugs.
- **Content-driven static sites.** Astro content collections take JSON/Markdown entries validated by a Zod schema and
  the build fails on a bad entry ([Astro docs](https://docs.astro.build/core-concepts/collections),
  [astro-zod-to-json-schema](https://npmjs.com/package/astro-zod-to-json-schema) exports that schema for the model).
  The same holds for Hugo and Eleventy data files. 840 open-source themes are indexed at
  [jamstackthemes.dev](https://jamstackthemes.dev/), AstroWind and Starlight are the usual Astro starting points
  ([Vercel's Astro templates](https://vercel.com/templates/astro)).

Checks with machine-readable output, so a tool result becomes the next task: `page_check` (ours), `pa11y-ci --reporter json`
([pa11y-ci](https://www.github.com/pa11y/pa11y-ci)), Lighthouse CI with `staticDistDir`
([lighthouse-ci-action](https://redirect.github.com/treosh/lighthouse-ci-action)), lychee (links) and html-validate.
For component-based React sites later: the shadcn MCP (`npx shadcn@latest mcp init`) and Context7 for current framework
docs ([shadcn MCP guide](https://tokenmix.ai/blog/shadcn-mcp-frontend-component-integration-guide-2026)).

## 3. The design: a state machine, not a planner

```
brief.md ──▶ S0 intake ──▶ S1 scaffold ──▶ S2 research ──▶ S3 fill ──▶ S4 build+check ──▶ S5 deliver
             (1 call,       (tool only)     (tool loop,     (1 call      (tools only;       (tools; deploy
              schema)                        schema)         per file,    problems → S3      needs approval)
                                                             schema)      tasks)
```

Each state has a fixed tool set (never more than seven), a JSON input and output schema, bounded retries, and a
deterministic exit test. The model is called only where marked; every call is schema-constrained. The **kanban board
is generated from the pipeline** (one card per state × file), so the board is the view and the control (approve,
comment, retry, stop), not the planner. Test commands on cards are written by code, not by the model.

| State | Model work | Tools | Exit test |
|---|---|---|---|
| S0 intake | Classify the brief: site kind (content, blog, docs, landing, store, portal, dashboard, app), language, pages wanted, facts needed, research yes/no → `intake.json` | none | schema valid; a catalog template matches the kind |
| S1 scaffold | none | `site_template create` (new content templates below), `site_build` once | build passes on the untouched template; `content-schema.json` and `slots.json` (what content the site needs: pages, sections, nav, images, sources) are produced by the template pack |
| S2 research | For each slot that needs facts: the model writes 1–3 short queries (schema: `{queries: string[]}`), the sandboxed browser searches and extracts, the model distils one page's text into the slot's fields with its source URL (schema from `content-schema.json`) | `web_search`, `web_extract` (seatbelt + sandbrowser, as now), `research_store` | every fact-slot has ≥1 finding with a source, or is marked "unknown" (the page then says so instead of inventing) |
| S3 fill | One call per content file: prompt = that file's schema + its facts + one example entry + the site's style words. Output constrained to the schema. No HTML, no CSS, no tool loop | `site_content write` (validates against the schema before saving; returns field-level errors) | every content file exists and validates |
| S4 build + check | none for the build. For each reported problem one bounded fix call on the one file it names | `site_build` (framework build → JSON errors), `site_check` (= page_check + links + html-validate + pa11y → one `problems.json`), `webtest` scenarios for apps | build exit 0, 0 problems, or problems only in an allow-list |
| S5 deliver | Write the summary (schema) | `webtest` screenshots per page, `git` commit, preview server; `deploy` behind human approval (AGENTS.md) | report.md + screenshots in the project |

Why this is Haiku-executable: no state asks the model to decide *what to do next*; the tool output of S4 is already a
list of tasks (`{file, field, problem}`), S3's prompt holds everything the file needs, and every answer is forced into a
schema. That is the CMU recipe (procedure + narrow tools + loop hooks) applied once, in code, for every model.

### Cost on this hardware (Flint, 20 tok/s reading, 5–15 writing), toy-crafts site, 8 pages

| State | Calls | Tokens in / out per call | Time |
|---|---|---|---|
| S0 | 1 | 1.5k / 0.3k | 2 min |
| S1 | 0 | — | 1 min (Hugo) / 3 min (Astro, npm) |
| S2 | 13 crafts × (1 query call + 1 distil call) | 0.6k / 0.1k ; 2.5k / 0.4k | ≈ 55 min |
| S3 | 8 pages | 2k / 0.8k | 8 × 3 min = 24 min |
| S4 | ≈ 3 fixes | 1.5k / 0.4k | 6 min + checks 1 min |
| S5 | 1 | 1k / 0.3k | 2 min |
| **Total** | **≈ 40 calls** | | **≈ 1 h 30** (vs 12 h+) |

The same site with research turned off (facts supplied in the brief): about 35 minutes.

## 4. Frameworks, builders and how they become tools

| Site kind | Template (pinned, permissive) | Builder | Why |
|---|---|---|---|
| Content / informational, blog, landing | **Hugo** + PaperMod or Hugo-book (single binary, no npm, builds in <1 s, data files in `data/*.json`) | `hugo` | Smallest footprint on a 16 GB machine that also runs the model; the sandbox needs no network |
| Content with components, marketing | **Astro** + AstroWind (Tailwind, content collections with Zod schema) | `astro build` | Schema-validated content, 840 themes to pick from |
| Docs | Astro **Starlight** (already listed as docs-nuxt / docs-next alternatives) | `astro build` | Sidebar, search, versions from Markdown |
| Store, CMS, portal, dashboard, chat | existing catalog (`ecommerce-next`, `cms-strapi`, `website-next`, `dashboard-nuxt`, …) | `next build` / `nuxt build` | Already adapted; content goes in through `strapi_cms` / Payload instead of files |

New tools (all `tier: "slm"`, each returning JSON that names the next piece of work):

- `site_template` gains content packs: each pack ships `content-schema.json` (JSON Schema, exported from the
  theme's Zod/front-matter), `slots.json` (the list of content files the site needs for N pages), an example entry per
  schema, and `check.json` (which checks apply).
- `site_build {dir}` → `{ok, errors: [{file, line, message}]}` for hugo / astro / next / nuxt.
- `site_content {dir, file, data}` → validates against the pack schema, writes the file, returns `{ok}` or
  `{errors: [{field, message}]}`; the model never writes a path it was not given.
- `site_check {dir}` → `page_check` + lychee + html-validate + pa11y-ci + the project's own `tests/check_*.py`,
  merged into `problems.json` with one line per problem: `{page, kind, file, field?, message}`.
- `research_store {slot, finding, source}` → appends to `research.json`; `research_pack {page}` returns that
  page's facts for S3.
- `harness site build <brief.md> --template hugo-content|astro-content|<catalog id> [--no-research] [--pages N]`
  runs the state machine and writes the board; `kanban run` executes it as today.

Checks run in the sandbox (seatbelt, write only to the project), as now. Deploy stays behind human approval.

## 5. Phases

**Phase 1 — content pipeline (the toy-crafts site, proof on Flint).** Add `hugo-content` and `astro-content` packs,
`site_build`, `site_content`, `site_check`, the S0/S1/S3/S4/S5 state machine with schema-constrained calls
(`response_format json_schema` on local servers), board generation from the pipeline. Facts come from the existing
`specs/research-notes.md`. Target: the 8-page site in under 1 h on Flint, every page passing `check_site.py`.

**Phase 2 — research state.** S2 with the sandboxed browser: query schema, per-slot findings with sources, an
auto-generated sources page, "unknown" instead of invention. Target: the same site from the one-line brief in ≈1.5 h.

**Phase 3 — application sites through the same machine.** Route store/CMS/portal briefs to the existing catalog;
content goes through `strapi_cms` / Payload tools; `webtest` scenarios are the S4 checks; the shadcn MCP and
Context7 become on-demand tools for component work.

**Phase 4 — per-model harness tuning.** Record every run's trajectory JSON; an eval set of five briefs; let a strong
model (Fable) adjust each state's prompt, tool subset and retry limits per small model, as the CMU paper does, and
keep the best harness by validation score. Flint, Haiku and Qwen each get their own tuned settings file.

Phase 1 is one to two days of work and reuses `site_template`, `page_check`, `webtest`, the sandbox and the kanban
board. Nothing in it needs a stronger model than the one that failed this week.

## Sources

- [bolt.diy FAQ](https://stackblitz-labs.github.io/bolt.diy/FAQ) · [bolt.diy docs](https://stackblitz-labs.github.io/bolt.diy)
- [Dyad](https://github.com/dyad-sh/dyad) · [Dyad local models](https://www.dyad.sh/blog/local-ai-coding-ollama)
- [Open Lovable tutorial](https://www.firecrawl.dev/blog/open-lovable-tutorial) · [Open Lovable explained](https://www.rapidevelopers.com/md/lovable-issues/open-lovable-explained)
- [GPT-Pilot, MIT AI Agent Index](https://aiagentindex.mit.edu/2024/pythagora-v1-gpt-pilot) · [GPT-Pilot lessons](https://sia.hackernoon.com/after-6-months-of-working-on-a-codegen-dev-tool-gpt-pilot-this-is-what-i-learned)
- [OpenHands: parallel refactors](https://openhands.dev/blog/automating-massive-refactors-with-parallel-agents) · [OO Agents paper on OpenHands presets](https://arxiv.org/pdf/2607.20709)
- [Plandex review](https://dev.co/ai/frameworks/plandex)
- [Better Harnesses, Smaller Models (CMU, 2026)](https://arxiv.org/html/2607.08938v1) · [Deterministic execution constraints (2026)](https://arxiv.org/html/2608.26197) · [Building AI coding agents for the terminal (2026)](https://arxiv.org/html/2603.05344v1)
- [Astro content collections](https://docs.astro.build/core-concepts/collections) · [astro-zod-to-json-schema](https://npmjs.com/package/astro-zod-to-json-schema) · [Jamstack themes](https://jamstackthemes.dev/) · [Vercel Astro templates](https://vercel.com/templates/astro) · [11ty starters](https://11ty.dev/docs/starter)
- [llama.cpp structured output (Liquid AI docs)](https://docs.liquid.ai/deployment/on-device/llama-cpp/structured-output) · [constrain llama-server with JSON schema](https://www.simplified.guide/_export/xhtml/llama-cpp/server-constrain-json-schema)
- [pa11y-ci](https://www.github.com/pa11y/pa11y-ci) · [Lighthouse CI action](https://redirect.github.com/treosh/lighthouse-ci-action) · [shadcn MCP guide](https://tokenmix.ai/blog/shadcn-mcp-frontend-component-integration-guide-2026) · [MCP servers for UI design](https://www.gokhanmeric.com/blog/best-mcp-servers-agent-skills-ui-design-2026/)
