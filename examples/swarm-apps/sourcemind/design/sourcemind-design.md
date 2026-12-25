# SourceMind: a research notebook grounded in your sources

SourceMind lets people add their own sources (PDFs, web pages, text, docs, audio transcripts) to a notebook and then ask
questions, get summaries, study guides, FAQs, timelines, mind maps and a two-voice audio overview, every answer citing
the exact passages it used.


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
### 1. Sources
- Add PDF (text extraction written in the project or the harness's document tools), web page (readability-style
  extraction), pasted text, .docx/.pptx (reuse the harness office readers), and audio with a transcript file.
- Chunking with overlap, embeddings through an adapter (local model or remote; a deterministic hashing embedder for tests),
  a vector index in SQLite plus BM25 keyword search, hybrid ranking.
### 2. Grounded chat
- Answers only from the notebook's sources with numbered citations that open the passage; says when the sources do not
  answer; follow-up questions; pin answers to notes. LLM through an adapter with a deterministic fallback for tests.
### 3. Generated notes
- Summary, study guide, FAQ, briefing doc, timeline (dates extracted), glossary, and a mind map (canvas, expandable).
### 4. Audio overview
- A two-host conversation script from the sources, voiced with two system voices (adapter), mixed to one MP3 with ffmpeg;
  chapter marks.
### 5. Notebooks
- Accounts, notebooks shared read-only by link, notes, source toggles (include/exclude a source from answers).
## Definition of done
- `node --test` passes; `node server.mjs --port 4707` serves the app; an end-to-end test adds three sources, asks a
  question and checks the citations point to the right passages, generates a study guide and a timeline, and builds an
  audio overview file.
