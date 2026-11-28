# QuillDeck: documents and slide decks

QuillDeck is a word processor and a presentation app in one: rich documents with styles, tables and images, and slide
decks with layouts, themes, animations and a presenter view. It opens and saves .docx and .pptx files.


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
### 1. Document editor
- Rich text on contenteditable with an own document model (paragraphs, runs, headings, lists, tables, images, page
  breaks); styles (Heading 1–3, Title, Quote, Code); fonts, sizes, colours, alignment, line spacing.
- Undo/redo, find and replace, word count, spelling check against a bundled word list, comments, track changes (insert
  and delete marks with accept/reject).
- Page layout: size, margins, headers and footers with page numbers, table of contents from headings.
- Open and save .docx (WordprocessingML in the zip, written in the project; reuse the harness office readers
  agent/src/tools/office*.ts), export PDF-ready print view, markdown and HTML.
### 2. Slide editor
- Slides with layouts (title, title+content, two columns, section, blank), text boxes, shapes, images, tables and charts;
  drag, resize, rotate, align and distribute, snap guides, grouping.
- Themes (colour sets and font pairs), slide master, transitions (fade, push, zoom) and build animations.
- Presenter view with notes, timer and next slide; full-screen show with keyboard and touch control.
- Open and save .pptx (PresentationML, written in the project), export to PDF-ready HTML and to images.
### 3. Workspace
- Files in SQLite with version history, share read-only by link, comments with mentions, templates gallery.
## Definition of done
- `node --test` passes; `node server.mjs --port 4702` serves the app; an end-to-end test builds a document with headings,
  a table and an image, saves and re-opens it as .docx, builds a five-slide deck with a theme and a chart, saves and
  re-opens it as .pptx, and runs the presenter view.
