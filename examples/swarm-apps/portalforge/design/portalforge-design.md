# PortalForge: an API developer portal

PortalForge publishes and documents APIs of every style in one portal: REST (OpenAPI 3.1), SOAP (WSDL 1.1/2.0),
GraphQL (SDL and introspection) and MCP servers (Model Context Protocol tools, resources and prompts). Writers edit pages
in a WYSIWYG editor or in markdown, like a docs site generator, and readers try every API live from the page.


## Tech stack and constraints
- Node.js 22+ server, ES modules, no framework: `node:http`, `node:sqlite` for data, `node:test` for tests. No paid services
  and no API keys in the repository; any outside service sits behind an adapter with a fake for tests.
- Front end: plain HTML, CSS and JavaScript modules in `public/`, responsive for phone, tablet and desktop, installable PWA.
- Pure logic in `src/` with a test in `tests/` for every module (`node --test`).
- Original name, look and icons: do not copy any existing product's branding, layout, artwork or trademarks.
- Reuse first: earlier stitaP projects (the cookie company, DineFlow, GridSight and the harness's own tools) already have
  accounts, sessions, payments (UPI test mode), live updates (SSE), GPS tracking, a tutorial recorder and office file readers;
  copy and adapt them before writing new code.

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
- Static export of the whole portal to plain HTML files.
### 5. Developer accounts
- Sign up, API keys per app (hashed, shown once), usage counts per key, rate-limit settings per plan.
## Definition of done
- `node --test` passes; `node server.mjs --port 4701` serves the portal; an end-to-end test imports one API of each of
  the four styles, renders their reference pages, runs a try-it call against the mock server, edits a markdown page in the
  WYSIWYG editor and exports the static site.
