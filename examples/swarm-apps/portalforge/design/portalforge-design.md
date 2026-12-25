# PortalForge: an API developer portal suite with screen video, screenshots and AI documentation

PortalForge is a suite of four connected tools that share one server, one sign-in, one media library and one project list:

- **PortalForge** (the portal): publishes and documents APIs of every style in one portal: REST (OpenAPI 3.1), SOAP
  (WSDL 1.1/2.0), GraphQL (SDL and introspection) and MCP servers (Model Context Protocol tools, resources and prompts).
  Writers edit pages in a WYSIWYG editor or in markdown, like a docs site generator, and readers try every API live from
  the page.
- **PortalForge Vid**: records the screen and edits screen videos into tutorials: a timeline editor with callouts, zooms,
  cursor effects, captions and narration.
- **PortalForge Img**: captures screenshots and edits them for guides: arrows, boxes, step numbers, blur, crop and a
  searchable library.
- **PortalForge AI**: AI agents, running on a local model or through an API key, that the owner allows to use a client
  application. They test the application, work out what kind of application it is, and produce its documentation: a brief
  overview, a user guide with annotated screenshots, video tutorials, REST API reference docs and a developer portal, all
  published inside PortalForge.

Everything a tool makes lands in the portal: a video from Vid or an image from Img can be dropped into any docs page, and
everything PortalForge AI writes is a normal, editable portal page, API, image or video.


## Tech stack and constraints
- Node.js 22+ server, ES modules, no framework: `node:http`, `node:sqlite` for data, `node:test` for tests. No paid services
  and no API keys in the repository; any outside service (Hugging Face, NVIDIA, OpenRouter, other model providers, the OS
  screen-capture commands, ffmpeg) sits behind an adapter with a fake for tests. Tests never download a model, never call
  a real model API and never need a real screen.
- One server (`node server.mjs --port 4701`) serves the portal at `/`, Vid at `/vid/`, Img at `/img/` and AI at `/ai/`,
  with one suite menu to switch between them and one account system.
- Front end: plain HTML, CSS and JavaScript modules in `public/`, responsive for phone, tablet and desktop, installable PWA.
- Pure logic in `src/` with a test in `tests/` for every module (`node --test`).
- Original name, look and icons for every tool in the suite: do not copy any existing product's branding, layout, artwork,
  icons or trademarks (this includes other screen-recording and screenshot products).
- Secrets: API keys a user enters are stored encrypted on the server (key from an environment variable or a local key file
  outside the project), shown masked, never logged, never sent to the browser after saving, and never shown in captures
  (Img and Vid blur any field the app marks as secret).
- Reuse first: earlier stitaP projects (the cookie company, DineFlow, GridSight and the harness's own tools) already have
  accounts, sessions, payments (UPI test mode), live updates (SSE), GPS tracking, a tutorial recorder and office file readers;
  copy and adapt them before writing new code. For Vid and Img start from the harness's capture tool
  (agent/src/tools/capture.ts: screen_capture, screen_record, camera_capture on macOS, Windows and Linux) and its
  app-tutorial-video skill (agent/skills/media/app-tutorial-video: Playwright-driven recording with cursor, click rings,
  captions, narration, sped-up ranges, and check-video.mjs). For PortalForge AI start from the harness's model provider
  adapters (OpenAI-compatible chat with tool calls) and its browser tools.

## Features
### 1. API catalog and import
- Import an OpenAPI 3.x JSON/YAML (own YAML parser), a WSDL file, a GraphQL SDL or introspection result, or an MCP server
  manifest (tools/list, resources/list, prompts/list JSON). Each import becomes a normalised API model (operations, types,
  examples, auth) stored in SQLite with versions and a changelog diff between versions.
### 2. Reference pages generated from the model
- REST: endpoints by tag, parameters, request/response schemas with nested types, status codes, examples in curl,
  JavaScript, Python. SOAP: services, ports, operations, message parts, a generated SOAP envelope example.
  GraphQL: queries, mutations, subscriptions, types, an explorer with field autocompletion. MCP: tools with JSON Schema
  inputs, resources and prompts.
### 3. Try it console
- REST and SOAP calls sent through the server (a proxy with an allow-list of hosts), GraphQL queries with variables, MCP
  tool calls over HTTP JSON-RPC 2.0. Shows status, headers, timing and pretty bodies. A mock server answers from the
  examples when no live server is set.
### 4. Docs authoring
- Markdown with front matter, sidebars from folder structure, admonitions (note, tip, warning), tabs, code blocks with
  highlighting written in the project, versioned docs, full-text search (own inverted index).
- WYSIWYG editor (contenteditable) that round-trips to the same markdown; drag images in; live preview.
- Insert from the suite: pick an image from Img or a video from Vid in the editor; videos play in the page with captions,
  images open full size; a page shows which suite media it uses and updates when the media is edited again.
- A user guide section type: numbered steps, each with text, an annotated screenshot and an optional short video clip.
- Static export of the whole portal (pages, API reference, images and videos) to plain HTML files.
### 5. Developer accounts
- Sign up, API keys per app (hashed, shown once), usage counts per key, rate-limit settings per plan.
- Roles across the suite: owner (settings, AI agents, model keys), writer (pages, media), reader.

### 6. PortalForge Img: screenshots and image editing
- Capture: full screen, a region or a window (pure command builders per OS, from capture.ts, with tests), a delay timer,
  a scrolling capture of a whole web page (Playwright when present), a capture of a web page at a given URL and size, and
  paste or upload an image.
- Editor on a canvas with layers that stay editable: arrows, lines, boxes, ellipses, highlighter, text callouts, speech
  bubbles, numbered step badges that renumber themselves, blur and pixelate (for secrets), spotlight (dim everything but an
  area), magnifier, crop, resize, rotate, torn-edge and border effects, undo/redo.
- Templates and styles: saved callout styles and a "guide step" preset; batch apply a style or a resize to many images.
- Export PNG, JPEG, WebP and PDF; copy to clipboard; a library with folders, tags, full-text search over titles and notes,
  and "used in" links to the portal pages that show the image.
### 7. PortalForge Vid: screen recording and video editing
- Record: the full screen, a region or a window, optional camera bubble and microphone, pause/resume, countdown, start and
  stop from the web UI; or record a web app in a scripted browser (the app-tutorial-video approach) with cursor, click
  rings and captions drawn in.
- Timeline editor: tracks for video, overlays, audio and captions; cut, split, trim, ripple delete, speed ranges (with a
  "sped up" badge), zoom-and-pan keyframes, cursor highlight and click effects, callout shapes and arrows, text and lower
  thirds, blur regions for secrets, transitions, title and end cards, background music with ducking under narration.
- Captions: import SRT/VTT, edit on the timeline, burn in or ship as a track. Narration from text with the system voice
  (macOS `say`, Windows SAPI, Linux espeak) through an adapter; per-step narration lined up with the step it describes.
- Render with ffmpeg (filter graphs built by pure functions with tests): MP4 H.264, WebM, GIF; 16:9 and 9:16 presets;
  a chapter list from the title cards. Every render is checked (duration matches the timeline, has video and audio,
  expected size, not blank) before it is offered.
- Projects in SQLite with auto-save and templates (tutorial, product demo, bug report, release notes).
### 8. PortalForge AI: settings for models and agents (owner only)
- **Local models**: search Hugging Face for models (text-generation, GGUF files) through the Hub API, show each file's
  size, quantization and the RAM it needs next to this machine's free RAM, and download a chosen file into a local models
  folder only after the owner confirms the exact file and size. Downloads resume, show progress, verify the file size and
  hash, and can be cancelled and deleted. Quantizations below Q4 are hidden by default (a setting can show them). An
  optional Hugging Face token is stored like any other key.
- **Local agent**: run a downloaded model with a local inference server (llama.cpp's `llama-server` or any
  OpenAI-compatible local server the owner points to), CPU-only by default, with a context size and thread count that fit
  in free memory; refuse to start a model whose RAM need is above free RAM. Start, stop, health and tokens/second shown on
  the page.
- **API agents**: add agents that use a provider's API key: NVIDIA (integrate.api.nvidia.com), OpenRouter, and any other
  OpenAI-compatible endpoint (base URL + key + model name), with a "test connection" button that lists models and runs
  a one-line chat. Each agent has a name, a model, a context limit read from the endpoint when it reports one, and a
  monthly token budget.
- Agents are interchangeable: every task in section 9 can run on the local agent or an API agent, chosen per run.
### 9. PortalForge AI: document a client application
- **Permission first**: the owner registers a client application (its URL, optional OpenAPI file, a demo account to sign
  in with) and grants an agent access on a permission page: the hosts it may open, whether it may sign in, and what it may
  do. Default is read-only exploring: the agent never deletes, pays, sends messages, submits real orders or changes
  settings; any such click needs the owner's approval in the run page. Every action the agent takes is in a run log with a
  screenshot, and the owner can stop a run at any time.
- **Explore and test**: the agent drives the client app in a browser (Playwright): visits each page and route, opens
  menus, tabs and dialogs, fills forms with test data, and records the network calls the app makes. It reports what
  worked and what failed (errors, broken links, console errors, failed requests) as a test report.
- **Overview**: from what it saw, the agent writes a brief overview of the application: what kind of application it is,
  who it is for, its main features and screens, and its main user tasks, each backed by the pages it visited.
- **REST API docs**: from the recorded network calls (and the app's OpenAPI file when given), build an OpenAPI 3.1 draft
  (paths, methods, parameters, request and response schemas inferred from real bodies, status codes, auth scheme) and
  import it into the API catalog (section 1) as a new API version, so it gets reference pages and the try-it console.
  Secrets and personal data in recorded bodies are replaced by examples.
- **User guide with images**: for each main user task, a guide page with numbered steps; each step gets a screenshot made
  through Img with the clicked element boxed, a step badge and secrets blurred.
- **Video tutorials**: for a getting-started tour and for each main task, a tutorial script (steps, narration, captions)
  recorded through Vid on the real client app with genuine clicks, narrated, rendered and checked, then placed in its
  guide page.
- **Developer portal**: a generated portal section for the client app: overview, user guide, video tutorials, API
  reference and a changelog, all as normal draft pages a writer reviews and publishes; nothing goes public without a
  writer's publish click.
- Runs are resumable, show progress live (SSE), and record tokens used per agent against its budget.

## Definition of done
- `node --test` passes; `node server.mjs --port 4701` serves the suite (portal, `/vid/`, `/img/`, `/ai/`).
- Portal end-to-end test: imports one API of each of the four styles, renders their reference pages, runs a try-it call
  against the mock server, edits a markdown page in the WYSIWYG editor, inserts an Img image and a Vid video into it, and
  exports the static site.
- Img end-to-end test (no real screen: a test image made with ffmpeg or a Playwright page capture): annotates with an
  arrow, a box, step badges and a blur, exports PNG and PDF, and finds it in the library by tag.
- Vid end-to-end test (no real screen: a test video made with ffmpeg testsrc): cuts, adds a zoom, a sped-up range,
  captions and narration, and renders a valid MP4 and a 9:16 version whose durations match the timeline.
- AI end-to-end test with a small sample client app in `tests/fixtures/sample-app/` (a few pages, a form and a JSON REST
  API) and a fake model adapter that returns scripted tool calls: the agent explores the sample app within its granted
  hosts, refuses a delete click without approval, writes the overview, builds an OpenAPI draft that imports into the
  catalog, makes a guide page with annotated screenshots and records one checked tutorial video, all as draft portal pages.
- Settings tests with fakes: Hugging Face search and a resumable download (fake server), the RAM check refusing a too-big
  model, adding NVIDIA / OpenRouter / custom agents with keys stored encrypted and never returned to the browser.
