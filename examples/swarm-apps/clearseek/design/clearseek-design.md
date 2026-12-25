# ClearSeek: an ad-free search engine and browser

ClearSeek is a private, ad-free web search engine with its own crawler and index, and a lightweight browser shell that
blocks trackers and ads and uses ClearSeek as its search.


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
### 1. Crawler
- Polite crawler: robots.txt parser, crawl-delay, per-host queues, sitemap.xml, canonical URLs, duplicate detection
  (simhash), HTML text extraction, language detection, link graph. Seeds from a list; respects noindex.
### 2. Index and ranking
- Inverted index with positions in SQLite, BM25F over title, headings, body and anchor text, PageRank over the link
  graph, freshness, phrase and site: / filetype: operators, spelling suggestions, snippets with highlighted terms.
- No ads, no tracking: no query logs tied to people; aggregate counts only.
### 3. Search UI
- Results page, image and news tabs from the index, instant answers (calculator, unit conversion, dictionary from a
  bundled list), safe search, dark mode, keyboard navigation.
### 4. Browser shell
- A desktop browser shell (Electron-free: a local web app that drives the system browser through a profile, or a
  minimal shell window when available) with tabs, address bar that searches ClearSeek, bookmarks, history kept locally,
  reader mode, and a content blocker using EasyList-format filter rules (own parser and matcher) that blocks ads and
  trackers; a privacy report per page.
- A browser extension build (Manifest V3, declarativeNetRequest rules generated from the filter lists) for Chrome and
  Firefox.
## Definition of done
- `node --test` passes; `node server.mjs --port 4708` serves search; an end-to-end test crawls a local test site of 30
  pages, answers queries with the right top results, blocks the ad and tracker requests of a test page with the filter
  engine, and builds the extension rules file.
