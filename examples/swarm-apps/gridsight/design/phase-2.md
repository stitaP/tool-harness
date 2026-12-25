# GridSight Phase 2

Phase 1 built the engine: grid, formulas, dashboards, 3D tiles, analysis and ML in `src/ml`. Most of it is hard to find in the UI, and agents cannot use it at all. Phase 2 makes GridSight usable by two kinds of customer:

- **UI users**: an Excel-like ribbon that lists every command, working sign-up, ML wizards, Quick check for pasted data, an Analyze view that always shows results, a polished look on a modern component kit, a user guide and videos.
- **Agents and tool harnesses**: access tokens, a REST Agent API with OpenAPI, an MCP server, a harness skill, a setup guide for any model/CLI/harness, and a harness tutorial whose every step is replayed by a test.

Both journeys are proven end to end (P2-18 for the UI on desktop and phone, P2-19 for an agent through MCP and REST).

## What the audit found (2026-12-08)

- Sign-up is broken: "Create one" calls `remove()`, which deletes the dialog container, so the sign-up form never renders and the screen goes blank. Sign-in silently creates an account when the password is wrong (it registers on any 401).
- There is no menu or ribbon: formatting, charts, Analyze and ML exist but are not listed anywhere a user would look. The ML functions (forecast, regression, k-means, trees, forest, logistic, k-NN, naive Bayes) have no UI except typing `=ML.…`.
- Nothing reacts to pasted data; there is no "quick check" and no chart or ML suggestion.
- No way for an agent to authenticate except a browser cookie; no agent API, no MCP server, no docs for UI users or agent users.
- Three suite tests already fail at HEAD (precache manifest, test report, E8-G1 structure).

## UI kit

Web Awesome / Shoelace web components with Lucide icons, vendored into `public/vendor/` (no CDN, no build step, works offline). The owner approves and places the files before the swarm starts; agents never download anything.

## Lanes and dependencies

Lanes run in parallel; arrows are real dependencies, not a chain.

```mermaid
flowchart LR
  P201["P2-01 Design system on the vendored UI kit (tokens, co"]
  P202["P2-02 Sign-up and sign-in that work: separate screens,"]
  P203["P2-03 Ribbon: Home, Insert, Formulas, Data, Analyze, V"]
  P204["P2-04 Home and Insert commands: clipboard, fonts, alig"]
  P205["P2-05 Formulas tab: function library menus, AutoSum an"]
  P206["P2-06 Data tab: import CSV/XLSX, export, sort, filter,"]
  P207["P2-07 Analyze view that always shows its results (sele"]
  P208["P2-08 Machine learning wizards: forecast, regression, "]
  P209["P2-09 Finish the 3D tiles: readable axes, depth in sca"]
  P210["P2-10 Quick check for pasted data: stats, suggested 2D"]
  P211["P2-11 Personal access tokens for agents (create, list,"]
  P212["P2-12 Agent API: read and write ranges, formulas, anal"]
  P213["P2-13 GridSight MCP server (stdio) so any MCP client c"]
  P214["P2-14 Harness skill and connection kit for GridSight"]
  P215["P2-15 User guide for people who only use the UI (serve"]
  P216["P2-16 Setup guide: connect GridSight to any model, CLI"]
  P217["P2-17 Harness tutorial: work with data in GridSight th"]
  P218["P2-18 End-to-end: a regular UI user's whole journey (d"]
  P219["P2-19 End-to-end: an agent's whole journey through MCP"]
  P220["P2-20 Tutorial videos: UI walkthrough and harness walk"]
  P221["P2-21 Fix the three suite failures that already fail a"]
  P201 --> P202
  P201 --> P203
  P203 --> P204
  P203 --> P205
  P203 --> P206
  P201 --> P207
  P203 --> P208
  P207 --> P210
  P208 --> P210
  P209 --> P210
  P211 --> P212
  P212 --> P213
  P213 --> P214
  P202 --> P215
  P204 --> P215
  P205 --> P215
  P206 --> P215
  P208 --> P215
  P210 --> P215
  P214 --> P216
  P214 --> P217
  P216 --> P217
  P202 --> P218
  P204 --> P218
  P205 --> P218
  P206 --> P218
  P207 --> P218
  P208 --> P218
  P210 --> P218
  P213 --> P219
  P212 --> P219
  P215 --> P220
  P217 --> P220
  P218 --> P220
```

## Lane A: Sign-in and the look

### P2-01 Design system on the vendored UI kit (tokens, components, icons)

Depends on: nothing · Test: `node --test --test-timeout=180000 tests/ui/phase2/ui-kit.test.mjs`

```text
USER STORY
As any user, GridSight looks like a modern, polished product: consistent buttons, inputs, dialogs, menus, toasts and icons on every screen, in light and dark.

STEPS
1. Load the UI kit already vendored in public/vendor (Web Awesome / Shoelace web components and Lucide icons; no CDN, no download, no build step). Add it to precache-manifest.json.
2. public/css/theme.css: design tokens (colour scale with one accent, radius, 4/8px spacing scale, shadows, Inter-or-system font stack, focus ring) mapped onto the kit's CSS variables; light and dark (prefers-color-scheme plus a View → Theme toggle stored in localStorage).
3. public/js/ui-kit.mjs: small helpers every other story uses: icon(name), button({label, icon, variant}), dialog({title, body, actions}) returning a promise, toast(message, {variant}), menu(items).
4. Replace the hand-made buttons, the sign-in card, the add-tile dialog and the context menu styles with kit components, keeping every existing id and data-action so older tests still pass.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/ui/phase2/ui-kit.test.mjs)
- At 1440x900 and 390x844 the Sheets, Dashboard and Analyze screens render kit components (custom elements are defined), with no console errors.
- Every button has an accessible name; text contrast ≥ 4.5:1 in light and dark (computed colours).
- dialog() resolves with the clicked action; toast() disappears by itself; icon("chart-line") renders an svg.
- All existing tests in tests/ui still pass.
```

### P2-02 Sign-up and sign-in that work: separate screens, clear errors, phone layout

Depends on: P2-01 · Test: `node --test --test-timeout=180000 tests/ui/phase2/auth.test.mjs`

```text
USER STORY
As a new visitor I can create an account, and as a returning user I can sign in, sign out and see what went wrong, on a laptop or a phone.

STEPS
1. Root cause of today's bug: clicking "Create one" calls remove(), which deletes the dialog container, so showSignUp() finds no container and the screen goes blank. Keep the container; swap only its content.
2. Sign-in must never create an account on a 401 (today handleSignIn silently registers). Wrong password → "Email or password is wrong". Unknown email → the same message plus a "Create an account" link.
3. A full-page auth screen (not a modal over an empty grid): product name, one-line pitch, the form, and a side illustration on desktop; a single column on the phone.
4. Sign-up: email, password with show/hide and a strength hint (min 8 chars, letters and a number, matching the server rule), confirm password, terms checkbox. Inline field errors, the button busy while waiting. 409 → "An account with this email already exists. Sign in?".
5. After sign-up or sign-in land on the Sheets view with a "Welcome" empty state; a user menu in the app bar shows the email and has Sign out (clears the session and returns to sign-in).
6. Rate limit (429) shows "Too many tries. Wait a minute and try again." Enter submits; focus starts in the email field; Escape does not close the auth screen.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/ui/phase2/auth.test.mjs)
- Sign-in → "Create one" shows the sign-up form (email, password, confirm) and "Sign in instead" goes back, with no blank screen, at 1440x900 and 390x844.
- Sign up with a new email → the grid shows; reload → still signed in; Sign out → back to sign-in.
- Sign in with a wrong password → error message, no new account created (the register endpoint is not called).
- Sign up with an existing email → the "already exists" message; mismatched confirm → field error, no request sent.
- Six bad sign-ins → the rate-limit message.
- Screenshots: auth-signin-desktop, auth-signup-desktop, auth-signin-phone, auth-signup-phone.
```

## Lane B: Excel-like ribbon

### P2-03 Ribbon: Home, Insert, Formulas, Data, Analyze, View tabs with every command listed

Depends on: P2-01 · Test: `node --test --test-timeout=180000 tests/ui/phase2/ribbon.test.mjs`

```text
USER STORY
As a spreadsheet user who knows Excel, I find every GridSight feature in a familiar ribbon, without guessing hidden shortcuts.

STEPS
1. A ribbon above the formula bar with tabs Home, Insert, Formulas, Data, Analyze, View. Each tab has labelled groups with icon buttons and text labels (e.g. Home: Clipboard, Font, Alignment, Number; Insert: Charts, 3D charts, Dashboard tiles; Formulas: Function library, AutoSum; Data: Get data, Sort & filter, Data tools; Analyze: Insights, Machine learning, Quick check; View: Theme, Gridlines, Freeze, Zoom).
2. The ribbon is a command registry: ribbon.mjs exports registerCommand({id, tab, group, label, icon, run, enabled}) and other stories add their commands there; a command with no handler yet is shown disabled with a "coming soon" tooltip, never hidden.
3. Keyboard: Alt shows key tips; arrows move between tabs; Enter runs a command; every button has an aria-label and a tooltip with its shortcut.
4. Phone (≤ 900px): the ribbon becomes a single row of tab chips; tapping one opens a bottom sheet listing that tab's commands with labels.
5. Move the existing toolbar actions (bold, number format, insert chart, …) into the ribbon, keeping their data-action attributes.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/ui/phase2/ribbon.test.mjs)
- Desktop: all six tabs are visible; clicking each shows its groups; every command has a visible label and an accessible name.
- Phone: tapping "Insert" opens a bottom sheet with the Insert commands; it fits inside 390x844.
- registerCommand adds a button to the right group; a command without run is disabled with a tooltip.
- Existing actions (bold, number format #,##0, insert chart) still work from the ribbon.
```

### P2-04 Home and Insert commands: clipboard, fonts, alignment, borders, fill, number formats, charts

Depends on: P2-03 · Test: `node --test --test-timeout=180000 tests/ui/phase2/home-insert.test.mjs`

```text
USER STORY
As a UI user I format my sheet and insert charts from the ribbon the way I would in Excel.

STEPS
1. Home: Cut/Copy/Paste (and Paste values), Bold/Italic/Underline, font size, text colour, fill colour, borders (all, outside, none), align left/centre/right, wrap text, merge & centre, number formats (General, Number, Currency, Percent, Date, #,##0, more decimals/fewer decimals), Clear (contents, formats).
2. Insert: Chart (opens the chart gallery with the selection prefilled), each 2D chart type as a dropdown, 3D charts (3D column, surface, 3D scatter), KPI tile, Table tile, Text box. Insert goes to the dashboard with the new tile in a free spot.
3. Formats are saved with the workbook and survive reload and XLSX export.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/ui/phase2/home-insert.test.mjs)
- Select B2:B5, Currency → cells show ₹ / $ per locale setting with 2 decimals; reload keeps it.
- Fill colour and borders render on the cells; Clear formats removes them.
- Insert → 3D charts → Surface with A1:C6 selected adds a surface tile on the dashboard.
- Paste values pastes results, not formulas.
```

### P2-05 Formulas tab: function library menus, AutoSum and an Insert Function dialog with argument boxes

Depends on: P2-03 · Test: `node --test --test-timeout=180000 tests/ui/phase2/formulas-tab.test.mjs`

```text
USER STORY
As a user who does not remember function syntax, I pick a function from a menu and fill its arguments in labelled boxes, with a live result.

STEPS
1. Formulas tab: AutoSum (Sum, Average, Count, Max, Min) that guesses the range above/left of the active cell; one dropdown per category from public/js/function-catalog.mjs (Math, Statistics, Logical, Lookup, Dynamic arrays, Text, Information, Machine learning).
2. Insert Function dialog (Shift+F3, and the ƒx button): search, category, description; after choosing, one input per argument (from the syntax), a range picker button that lets the user drag on the grid, the argument description, and the live result before inserting.
3. Show formulas toggle (Ctrl+`) and Trace precedents (highlight the cells a formula reads).

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/ui/phase2/formulas-tab.test.mjs)
- Select below a column of numbers → AutoSum → Sum writes =SUM(B2:B5) and shows the total.
- Insert Function → VLOOKUP → fill the four boxes → the live result matches; OK writes the formula.
- The Lookup dropdown lists VLOOKUP, HLOOKUP, XLOOKUP, INDEX, MATCH.
- Show formulas displays formula text in the cells; toggling back shows values.
```

### P2-06 Data tab: import CSV/XLSX, export, sort, filter, remove duplicates, text to columns

Depends on: P2-03 · Test: `node --test --test-timeout=180000 tests/ui/phase2/data-tab.test.mjs`

```text
USER STORY
As a UI user I bring my own data into GridSight from a file, and clean and sort it without formulas.

STEPS
1. Get data: "From file" accepts .csv and .xlsx (drag-and-drop onto the grid too) using src/io/csv.ts and src/io/xlsx.ts; a preview dialog shows the first 20 rows, detected header and types, then imports into a new sheet.
2. Export: Download as XLSX and CSV (current sheet).
3. Sort A→Z / Z→A / custom (by column, with a header row), Filter (dropdown on the header row with value checkboxes and number conditions), Remove duplicates (choose columns), Text to columns (delimiter).

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/ui/phase2/data-tab.test.mjs)
- Upload tests/fixtures/sales.csv → preview → Import → a new sheet with 25 rows; numbers are numbers.
- Upload an .xlsx written by src/io/xlsx-writer.mjs → same values back.
- Sort by Revenue descending keeps rows together; Filter Revenue > 10000 hides the other rows; clearing shows them.
- Remove duplicates on a sheet with 3 repeated rows reports "3 duplicates removed".
```

## Lane C: Analysis, ML and 3D

### P2-07 Analyze view that always shows its results (selection-driven, desktop and phone)

Depends on: P2-01 · Test: `node --test --test-timeout=180000 tests/ui/phase2/analyze-view.test.mjs`

```text
USER STORY
As a user I open Analyze, see which data it will read, press Run, and always see the insights and the map, on a laptop or a phone.

STEPS
1. The range defaults to the current selection (or the used range of the sheet) and shows it as a chip with "Change"; no typing of A1:E25 needed.
2. Run shows progress, then insight cards (correlation, trend, outlier, clusters, seasonality) each with a plain sentence, the cells it is about ("Show in sheet" selects them) and "Add chart to dashboard".
3. The insight map fits the view on every run and on resize; clicking a node selects its cells. Empty state when the data has fewer than 2 numeric columns explains why.
4. Phone: cards stack under the map; nothing is cut off (check bounding boxes).

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/ui/phase2/analyze-view.test.mjs)
- Load the 24-month sales table, open Analyze, Run → at least 3 insight cards and a visible map at 1440x900 and 390x844.
- The outlier card names row 20 (Jun 2026); "Show in sheet" selects B20.
- A sheet with only text → the empty-state message, no error.
```

### P2-08 Machine learning wizards: forecast, regression, clustering, classification

Depends on: P2-03 · Test: `node --test --test-timeout=180000 tests/api/ml-wizards.test.mjs tests/ui/phase2/ml-wizards.test.mjs`

```text
USER STORY
As a user with no ML background, I run a forecast, a regression, a clustering or a classification on my own selection from the Analyze tab, and get the results as a new sheet and a chart.

STEPS
1. Analyze tab → Machine learning group: Forecast, Regression, Clustering, Classification. Each opens a 3-step wizard: 1 data (selection, header row detected), 2 options (target column, feature columns, periods/season, k, model type: tree / forest / logistic / k-NN / naive Bayes), 3 result preview.
2. Server: POST /api/ml/run {task, table, options} uses src/ml (forecast.ts, regression.ts, kmeans.ts, tree.ts, forest.ts, logistic.ts, knn.ts, naivebayes.ts) and returns rows plus metrics (MAE/MAPE, R² and coefficients, cluster sizes, accuracy and confusion matrix with a hold-out split).
3. "Put results in a new sheet" writes the output (forecast rows, fitted values and residuals, cluster label per row, predicted class per row) and "Add chart" adds the matching tile (line with forecast band, scatter with fit line, 3D scatter coloured by cluster, confusion-matrix table).
4. Plain-language summary under each result ("Revenue is expected to be about 14,200 next month, ±6%").

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/api/ml-wizards.test.mjs tests/ui/phase2/ml-wizards.test.mjs)
- API: forecast on the 24-month revenue returns 3 periods and a MAPE; regression of Revenue on Ad spend returns R² > 0.5 on the fixture; k-means k=3 returns 3 clusters summing to all rows; classification returns accuracy between 0 and 1 and a confusion matrix.
- UI: select A1:E25 → Analyze → Forecast → target Revenue, 3 periods → Finish → a new sheet "Forecast 1" with 3 rows and a line tile on the dashboard.
- UI: Clustering k=3 → the new sheet has a Cluster column; the 3D scatter tile exists.
- Wrong input (text target) → a clear message in step 2, no server error.
```

### P2-09 Finish the 3D tiles: readable axes, depth in scatter, legends, phone sizes

Depends on: nothing · Test: `node --test --test-timeout=180000 tests/ui/phase2/tile3d.test.mjs`

```text
USER STORY
As a user, 3D column, surface and 3D scatter charts are readable at any angle and size, and I can turn them by dragging.

STEPS
1. Axis labels never overlap: choose label spacing from the projected axis length; rotate or thin labels when needed.
2. 3D scatter: use a third series (or the row index) as depth so correlated data is not flat; colour by cluster when a Cluster column exists; a size legend.
3. Surface: a colour legend with min/max; columns: value labels on hover.
4. Phone tiles: minimum font size 10px, fewer ticks, the turntable pauses while the tile is off-screen (IntersectionObserver).
5. Keep IS_3D and Chart3DTile exports and the existing dashboard wiring.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/ui/phase2/tile3d.test.mjs)
- Render each 3D type at 600x400 and 340x260: no two axis label boxes overlap (the tile exposes label boxes for tests).
- A scatter with three series has points at ≥ 3 distinct depths.
- Drag rotates; it resumes spinning after 4 s; off-screen tiles stop requesting frames.
```

### P2-10 Quick check for pasted data: stats, suggested 2D/3D charts and ML in one click

Depends on: P2-07, P2-08, P2-09 · Test: `node --test --test-timeout=180000 tests/unit/suggest.test.mjs tests/ui/phase2/quick-check.test.mjs`

```text
USER STORY
As a user who pastes a table, GridSight immediately suggests the best charts (2D and 3D), the key numbers and an ML check, so I can look at my data in seconds.

STEPS
1. On paste (or import) of a block of at least 2 columns x 3 rows, show a "Quick check" side panel (bottom sheet on the phone), also reachable from Analyze → Quick check for any selection.
2. src/analyze/suggest.mjs: from column types and shape, rank suggestions: date + numbers → line and a forecast; one label + one number → column / pie; two numbers → scatter with trend line; three numbers → 3D scatter; a grid of numbers with row and column labels → surface or 3D column; many numeric columns → correlation heatmap and clusters.
3. The panel shows per-column stats (count, mean, min, max, blanks), up to 6 live chart thumbnails rendered from the pasted data (2D and 3D), and 1–3 ML suggestions. Clicking a thumbnail adds it to the dashboard; clicking an ML suggestion opens its wizard prefilled.
4. Dismiss with Escape; a setting turns the automatic panel off.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/unit/suggest.test.mjs tests/ui/phase2/quick-check.test.mjs)
- Unit: suggest() on the sales table puts line first and includes forecast; on a 5x5 numeric grid with labels includes surface and 3D column; on x,y,z includes 3D scatter.
- UI: paste the sales table (clipboard event) → the panel opens with stats for Revenue and at least one 3D thumbnail; clicking the 3D thumbnail adds a 3D tile.
- Phone: the bottom sheet fits in 390x844 and scrolls.
```

## Lane D: Agents, models and tool harnesses

### P2-11 Personal access tokens for agents (create, list, revoke; Bearer auth)

Depends on: nothing · Test: `node --test --test-timeout=180000 tests/api/tokens.test.mjs`

```text
USER STORY
As a user I create an access token in Settings and give it to my agent, so the agent can use my workbooks without my password, and I can revoke it at any time.

STEPS
1. Table api_tokens (id, user_id, name, hash, scopes read|write, created_at, last_used_at, revoked_at); only a SHA-256 hash is stored; the token (gs_ + 32 random bytes base64url) is shown once.
2. POST/GET/DELETE /api/tokens (cookie session + CSRF). Every /api route also accepts Authorization: Bearer gs_… with the token's scopes; Bearer requests skip CSRF; a read token gets 403 on writes.
3. Settings → Access tokens screen (kit components): create with name and scope, copy button, list with last used, revoke.

HOW TO CHECK IT
- Start the server in the test with startServer on a free port and a temp GRIDSIGHT_DB_PATH; close it in after().
- Use fetch against the real server, not mocks. No network calls outside localhost.

TEST CASES (write these in tests/api/tokens.test.mjs)
- Create a token → GET /api/workbooks with Bearer works; revoke → 401.
- A read token → PUT a cell → 403.
- The database never contains the plain token (search the db file for it).
- UI: Settings → Access tokens → create → the token is shown once with a Copy button; after reload only the name is listed.
```

### P2-12 Agent API: read and write ranges, formulas, analyze, ML and dashboard tiles over REST (OpenAPI)

Depends on: P2-11 · Test: `node --test --test-timeout=180000 tests/api/agent-api.test.mjs`

```text
USER STORY
As an agent (any model, CLI or harness) I can do everything a UI user can do with data through a small, documented JSON API.

STEPS
1. Endpoints under /api/v1: GET workbooks; POST workbooks {name}; GET workbooks/{id}/sheets; GET …/sheets/{sheet}/range?a1=A1:E25 (values and formulas); PUT …/range {a1, values} (2D, formulas allowed); POST …/sheets {name, table} (import a table); POST evaluate {formula, table?}; POST …/analyze {a1}; POST ml/run (from P2-08); POST …/tiles {kind, chartType, range}; GET …/tiles.
2. Errors are JSON {error, hint} with 4xx codes; limits: 100k cells per write, 1 MB body.
3. docs/api.openapi.yaml describes every endpoint with examples; GET /api/v1/openapi.json serves it.
4. Changes made through the API show up live in an open browser tab (reuse the existing change events).

HOW TO CHECK IT
- Start the server in the test with startServer on a free port and a temp GRIDSIGHT_DB_PATH; close it in after().
- Use fetch against the real server, not mocks. No network calls outside localhost.

TEST CASES (write these in tests/api/agent-api.test.mjs)
- With a Bearer token: create a workbook, PUT the sales table, GET A1:B3 returns it, POST evaluate =SUM(B2:B25) returns the total, POST analyze returns ≥ 3 insights, POST tiles adds a line tile, GET tiles lists it.
- A1 out of bounds → 400 with a hint; a 200k-cell write → 413.
- openapi.json parses and lists every route implemented (compare with the router).
```

### P2-13 GridSight MCP server (stdio) so any MCP client can use GridSight as tools

Depends on: P2-12 · Test: `node --test --test-timeout=180000 tests/mcp/mcp-server.test.mjs`

```text
USER STORY
As a user of Claude Code, the stitap harness or any MCP-capable CLI, I add GridSight with one command and my agent gets GridSight tools.

STEPS
1. bin/gridsight-mcp.mjs: a dependency-free MCP server over stdio (JSON-RPC 2.0: initialize, tools/list, tools/call) that calls the Agent API with GRIDSIGHT_URL and GRIDSIGHT_TOKEN from the environment (never from arguments or files in the repo).
2. Tools: list_workbooks, create_workbook, read_range, write_range, import_table (CSV text or rows), evaluate_formula, analyze, quick_check, ml_forecast, ml_regression, ml_cluster, ml_classify, add_chart, list_tiles. Each has a JSON schema and a one-line description written for a model.
3. Tool results are short text plus structured JSON; big ranges are summarised (first 50 rows and a note).
4. package.json bin entry "gridsight-mcp".

HOW TO CHECK IT
- Start the server in the test with startServer on a free port and a temp GRIDSIGHT_DB_PATH; close it in after().
- Use fetch against the real server, not mocks. No network calls outside localhost.

TEST CASES (write these in tests/mcp/mcp-server.test.mjs)
- Spawn the server as a child process against a test GridSight: initialize → tools/list has all 14 tools with schemas.
- tools/call write_range then read_range round-trips; analyze returns insights; ml_forecast returns 3 values.
- Missing GRIDSIGHT_TOKEN → a clear error on initialize, no crash.
```

### P2-14 Harness skill and connection kit for GridSight

Depends on: P2-13 · Test: `node --test --test-timeout=180000 tests/integrations/kit.test.mjs`

```text
USER STORY
As a harness user, I install the GridSight skill and MCP entry and my agent knows when and how to use GridSight tools.

STEPS
1. integrations/harness/SKILL.md: when to use GridSight, the tool list, worked examples (import a CSV and forecast; find outliers and chart them), limits and errors.
2. integrations/harness/mcp.json: the mcp_servers entry for the stitap harness (command node, args [<path>/bin/gridsight-mcp.mjs], env GRIDSIGHT_URL and GRIDSIGHT_TOKEN as ${VARS} read from ~/.stitap/.env).
3. integrations/claude-code/README.md: the `claude mcp add gridsight -- node …/bin/gridsight-mcp.mjs` line with env flags; similar snippets for Codex CLI, Gemini CLI and Cursor (config file paths and JSON).
4. integrations/openai-tools.json: the same tools as OpenAI-style function definitions generated from src/mcp/tools.mjs, for any model with tool calling (script: npm run gen:tools).

HOW TO CHECK IT
- Start the server in the test with startServer on a free port and a temp GRIDSIGHT_DB_PATH; close it in after().
- Use fetch against the real server, not mocks. No network calls outside localhost.

TEST CASES (write these in tests/integrations/kit.test.mjs)
- Every JSON file parses; mcp.json and openai-tools.json list the same 14 tools as tools/list (compare by name).
- No file in integrations/ contains a real token (regex gs_[A-Za-z0-9_-]{20,}).
- SKILL.md names every tool.
```

## Lane E: Docs, end-to-end tests and videos

### P2-15 User guide for people who only use the UI (served in the app at /help)

Depends on: P2-02, P2-04, P2-05, P2-06, P2-08, P2-10 · Test: `node --test --test-timeout=180000 tests/docs/user-guide.test.mjs`

```text
USER STORY
As a regular user I learn GridSight from a clear guide with screenshots, without reading code or API docs.

STEPS
1. docs/user-guide: 01 getting started (sign up, the screen), 02 entering data and formulas (functions panel, Insert Function), 03 formatting, 04 importing and cleaning data, 05 charts and dashboards (incl. 3D), 06 Quick check, 07 Analyze and insights, 08 machine learning wizards (each one: when to use, steps, how to read the result), 09 sharing and comments, 10 phone and offline, 11 keyboard shortcuts, 12 troubleshooting and FAQ.
2. scripts/guide-shots.mjs takes every screenshot the guide uses from the real app (playwright, demo data, desktop and phone) into docs/user-guide/img/.
3. The app serves the guide at /help (rendered markdown, search, table of contents) and a Help button in the app bar opens it.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/docs/user-guide.test.mjs)
- Every page exists, has at least one screenshot and every image link resolves.
- Every ribbon command label appears somewhere in the guide (compare with the command registry).
- /help renders, search for "forecast" finds the ML page; the Help button opens it.
```

### P2-16 Setup guide: connect GridSight to any model, CLI or tool harness

Depends on: P2-14 · Test: `node --test --test-timeout=180000 tests/docs/connect.test.mjs`

```text
USER STORY
As a developer I connect GridSight to the tool I already use (Claude Code, Codex CLI, Gemini CLI, Cursor, the stitap harness, an OpenAI-compatible model or plain HTTP) by following one page.

STEPS
1. docs/connect/README.md: the three ways in (MCP over stdio, REST with OpenAPI, OpenAI-style tool definitions) and a table of clients with links.
2. One page per client: prerequisites, create a token (Settings → Access tokens), where to store it (environment or the client's secret store; never in the repo), the exact config, a first prompt to try, how to check it works, common errors.
3. Pages: claude-code.md, stitap-harness.md (harness mcp add / mcp.json, the skill), codex-cli.md, gemini-cli.md, cursor.md, openai-compatible.md (any model with tool calling: a 40-line Node loop that maps tool calls to the REST API), curl.md.
4. Security notes: token scopes, revoking, running GridSight on localhost vs a server.

HOW TO CHECK IT
- Start the server in the test with startServer on a free port and a temp GRIDSIGHT_DB_PATH; close it in after().
- Use fetch against the real server, not mocks. No network calls outside localhost.

TEST CASES (write these in tests/docs/connect.test.mjs)
- Every config snippet in the pages is extracted by the test and parses (JSON/TOML), and its tool command points at bin/gridsight-mcp.mjs.
- The openai-compatible example script runs against a local GridSight with a scripted fake model and writes a cell.
- Every curl example runs against a test server and returns 2xx.
```

### P2-17 Harness tutorial: work with data in GridSight through the tool harness

Depends on: P2-14, P2-16 · Test: `node --test --test-timeout=180000 tests/docs/harness-tutorial.test.mjs`

```text
USER STORY
As a harness user I follow a tutorial that takes me from connecting GridSight to importing data, analysing it, forecasting and building a dashboard, all by talking to my agent.

STEPS
1. docs/harness-tutorial.md: 1 connect (link to the setup guide), 2 import a CSV ("load sales.csv into a new workbook"), 3 ask questions (sums, lookups via evaluate_formula), 4 analyze and explain outliers, 5 forecast next quarter, 6 cluster customers, 7 build a dashboard, 8 open the same workbook in the browser and see the agent's work, 9 tips for small local models.
2. Each step shows the prompt, the tool calls the agent should make (name and arguments) and the expected result.
3. scripts/harness-tutorial-check.mjs replays every documented tool call through the MCP server against a fresh GridSight and checks the documented results, so the tutorial cannot go stale.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/docs/harness-tutorial.test.mjs)
- The check script passes against a test server: every documented tool call succeeds and every documented number matches.
- After the replay the workbook in the browser shows the imported sheet, the forecast sheet and 3 dashboard tiles (playwright screenshot).
```

### P2-18 End-to-end: a regular UI user's whole journey (desktop and phone)

Depends on: P2-02, P2-04, P2-05, P2-06, P2-07, P2-08, P2-10 · Test: `node --test --test-timeout=180000 tests/e2e/phase2-ui-journey.test.mjs`

```text
USER STORY
As the product owner I know that a person using only the UI can do the whole job, start to finish, on a laptop and on a phone.

STEPS
1. One test per viewport, using only clicks, typing, paste and file upload (no window.gridSightApp calls): sign up → import sales.csv → Quick check → add a suggested 3D chart → SUM with AutoSum → Insert Function VLOOKUP → format Currency → sort → Analyze → Run → Forecast wizard → dashboard shows the tiles → sign out → sign in → everything is still there.
2. Screenshots at each step into tests/ui/shots/phase2/journey-<viewport>-NN.png; fail on any console error.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/e2e/phase2-ui-journey.test.mjs)
- Desktop 1440x900 journey passes.
- Phone 390x844 journey passes.
```

### P2-19 End-to-end: an agent's whole journey through MCP and REST, checked in the UI

Depends on: P2-13, P2-12 · Test: `node --test --test-timeout=180000 tests/e2e/phase2-agent-journey.test.mjs`

```text
USER STORY
As the product owner I know an agent can do the whole job through the harness tools, and a person sees the result in the UI.

STEPS
1. Create a token via the API, spawn bin/gridsight-mcp.mjs, then via tools: create workbook → import_table → quick_check → analyze → ml_forecast → ml_cluster → add_chart x3.
2. Then open the workbook in Chromium as the same user and check the sheets and tiles exist; revoke the token and check the MCP tools now fail with a clear message.
3. The same journey over plain REST (curl-style fetch) to prove clients without MCP work.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/e2e/phase2-agent-journey.test.mjs)
- The MCP journey passes and the UI shows its result.
- The REST journey passes.
- After revoking, tools fail with "token revoked".
```

### P2-20 Tutorial videos: UI walkthrough and harness walkthrough (landscape and phone)

Depends on: P2-15, P2-17, P2-18 · Test: `node --test --test-timeout=180000 tests/media/tutorials.test.mjs`

```text
USER STORY
As a new user I watch short videos that show exactly how to use GridSight in the UI and through an agent.

STEPS
1. Use the recorder already in media/marketing (lib.mjs, run.mjs, check-video.mjs) with real clicks and typing in a demo copy (never the real database).
2. t01 UI basics (sign up, data, formulas, formatting, charts, dashboard) and t02 Quick check, Analyze and the ML wizards: landscape 1920x1080 and VERTICAL=1 phone versions.
3. t03 harness: a terminal pane showing the harness prompts and tool calls (replayed from the tutorial check script, no live model needed) beside the browser updating live.
4. Narration from the docs text; captions on screen; each video 2–4 minutes.

HOW TO CHECK IT IN A REAL BROWSER (jsdom is not enough)
- Start the app in the test: `import { startServer } from '../../server.mjs'` on a free port (4800 + random), close it in after().
- Set GRIDSIGHT_DB_PATH to a temp file so tests never touch gridsight.db.
- Drive Chromium with playwright-core from the harness: `const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json'); const { chromium } = require('playwright-core');` headless, 1440x900 and 390x844.
- Sign in by registering a fresh account through /api/auth/register (login is rate-limited to 5 tries) unless the story is about the sign-in screens themselves.
- Fail on any console error, page error or failed request. Save screenshots to tests/ui/shots/phase2/<name>.png.
- Never download anything; everything the story needs is already in the repo (public/vendor holds the UI kit).

TEST CASES (write these in tests/media/tutorials.test.mjs)
- check-video.mjs passes on every output (duration, audio present, no frozen segments, resolution).
- Outputs are written to media/tutorials/out/ (git-ignored).
```

### P2-21 Fix the three suite failures that already fail at HEAD

Depends on: nothing · Test: `node --test --test-timeout=180000 tests/e8-g1-frontend-structure.test.mjs tests/test-report.test.mjs tests/e8-s1-manifest.test.mjs`

```text
USER STORY
As the team, the whole test suite is green before Phase 2 work lands, so new failures are visible.

STEPS
1. precache manifest must include /css/ui.css (and the new theme/ribbon css as they land).
2. The test-report validator is missing entries: regenerate the report from the real run, do not weaken the validator.
3. E8-G1 frontend structure: fix the structure the test expects, or update the test only if the structure change was deliberate (explain in a comment).

HOW TO CHECK IT
- Start the server in the test with startServer on a free port and a temp GRIDSIGHT_DB_PATH; close it in after().
- Use fetch against the real server, not mocks. No network calls outside localhost.

TEST CASES (write these in tests/e8-g1-frontend-structure.test.mjs tests/test-report.test.mjs tests/e8-s1-manifest.test.mjs)
- `node --test tests/` has 0 failures.
```
