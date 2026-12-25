# GridSight: spreadsheets, dashboards and machine learning in one app

GridSight is an original spreadsheet and business-intelligence app: a grid with formulas, data from files and databases,
interactive dashboards with 2D and 3D charts, built-in machine-learning methods, and a "fractal insight map" that explains
a dataset as a zoomable mind map. It runs in the browser on desktop and phone (installable PWA, touch-friendly) from one
Node.js server. Its own name, look and icons: it must not copy any other product's branding, layout or artwork.

## Tech stack and constraints
- Node.js 22+ server, ES modules, no framework: `node:http`, `node:sqlite` for the built-in database, `node:test` for tests.
- Front end: plain HTML, CSS and JavaScript modules in `public/` (no build step). Charts drawn with Canvas 2D and WebGL
  written in the project (no chart library), so it works offline.
- Every module has a test in `tests/` that runs with `node --test`. Pure logic lives in `src/` so it is testable without a browser.
- One server: `node server.mjs --port 4700` serves the app and the JSON API.

## Features

### 1. Workbook and grid engine
- Workbooks with several sheets; cells hold numbers, text, dates, booleans or formulas.
- Formula parser and evaluator: arithmetic, comparison, ranges (A1:B9), absolute refs ($A$1), cross-sheet refs (Sheet2!A1),
  dependency graph with recalculation of only the affected cells, circular-reference detection (#CYCLE!).
- At least 60 functions: SUM, AVERAGE, COUNT, COUNTA, MIN, MAX, IF, IFS, AND, OR, NOT, ROUND, ABS, SQRT, POWER, MOD,
  VLOOKUP, HLOOKUP, XLOOKUP, INDEX, MATCH, SUMIF(S), COUNTIF(S), AVERAGEIF, CONCAT, LEFT, RIGHT, MID, LEN, UPPER, LOWER,
  TRIM, TEXT, DATE, TODAY, YEAR, MONTH, DAY, NETWORKDAYS, PMT, NPV, IRR, STDEV, VAR, MEDIAN, MODE, CORREL, SLOPE, INTERCEPT,
  FORECAST.LINEAR, UNIQUE, SORT, FILTER, SEQUENCE (dynamic arrays spill), IFERROR, ISBLANK, ISNUMBER.
- Error values: #DIV/0!, #REF!, #NAME?, #VALUE!, #N/A.
- Undo/redo of edits, copy/paste with relative reference shifting, fill-down, number formats (currency, percent, date).

### 2. Files in and out
- Import and export CSV and TSV; import and export XLSX (read and write the Office Open XML zip with the project's own zip
  and XML code); export a sheet to PDF-ready HTML print view.
- Workbooks are saved in the built-in SQLite database with version history.

### 3. Database connections (drivers)
- A driver interface `connect / listTables / query / close` with drivers for: built-in SQLite (node:sqlite), PostgreSQL
  (wire protocol v3 over TCP written in the project: startup, cleartext/MD5/SCRAM-SHA-256 auth, simple query), MySQL
  (protocol over TCP: handshake v10, mysql_native_password, COM_QUERY), a REST/JSON source, and CSV-folder sources.
- A query result loads into a sheet as a table; scheduled refresh of a connected table.
- Tests use fake protocol servers written in the test (no real database needed).

### 4. Pivot tables and data model
- Pivot tables from a table range: rows, columns, values (sum, count, average, min, max), filters, sorting, subtotals.
- Data model: relate two tables by a key column; measures written in a small expression language (SUM(Sales[Amount]) /
  COUNT(Orders[Id])) evaluated over filters.

### 5. Dashboards and charts
- Dashboard canvas: drag and resize tiles (chart, KPI card, table, slicer, text) on a grid; slicers filter every tile.
- 2D charts drawn on Canvas: column, bar, line, area, pie/donut, scatter, histogram, box plot, heatmap, waterfall, funnel.
- 3D charts in WebGL written in the project: 3D surface plot, 3D scatter, 3D column chart, with rotate/zoom by mouse and
  touch, axis labels and a legend.
- Charts update live when cells change. Dashboards export to a standalone HTML file.

### 6. Built-in machine learning (no external ML library)
- Methods implemented in `src/ml/`: linear and multiple regression (least squares), logistic regression (gradient
  descent), k-means clustering (k-means++ init), decision tree (CART, Gini), random forest, k-nearest neighbours, naive
  Bayes, PCA (power iteration), time-series forecast (Holt-Winters exponential smoothing), anomaly detection (z-score
  and IQR), correlation matrix.
- Every method has spreadsheet functions (e.g. =ML.REGRESS(A2:B100, C2:C100), =ML.KMEANS(A2:C200, 3), =ML.FORECAST(B2:B60, 12))
  and a guided "Analyze" panel that picks columns, trains, shows metrics (R², accuracy, confusion matrix, silhouette) and
  writes results back to a new sheet.
- Tests check each method on small datasets with known answers.

### 7. Fractal insight map
- For a selected table, GridSight computes insights (top drivers by correlation, clusters, outliers, trends, seasonality,
  segments that differ most) and lays them out as a fractal mind map: the dataset at the centre, insight branches, and each
  branch splitting into sub-insights recursively (self-similar radial layout), drawn on Canvas with pan, zoom and
  click-to-expand; each node links to the chart or cells that prove it.
- Export the map as SVG and as a markdown outline.

### 8. Phone, desktop and web
- Responsive layout: on phones the grid uses large touch targets, a bottom formula bar and swipe between sheets; dashboards
  stack tiles in one column.
- Installable PWA: manifest, service worker with offline cache of the app shell and the last opened workbook.
- Keyboard shortcuts on desktop (arrows, Enter, Tab, Ctrl+C/V/Z/Y, F2).

### 9. Sharing and accounts
- Local accounts (scrypt password hashes), sessions by cookie; workbooks private or shared read-only by link.
- Comments on cells.

## API (JSON over HTTP)
- `GET /health`, `POST /api/login`, `GET/POST /api/workbooks`, `GET/PUT /api/workbooks/:id`,
  `POST /api/workbooks/:id/import`, `GET /api/workbooks/:id/export?format=csv|xlsx`, `POST /api/connections`,
  `POST /api/connections/:id/query`, `POST /api/ml/:method`, `POST /api/insights`, `GET/PUT /api/dashboards/:id`.

## Definition of done for the whole app
- `node --test` passes; `node server.mjs --port 4700` serves the app; an end-to-end test drives the API through: create a
  workbook, import CSV, write formulas, build a pivot, run k-means and a forecast, build a dashboard with a 3D chart, and
  generate the fractal insight map.
