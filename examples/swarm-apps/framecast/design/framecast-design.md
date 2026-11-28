# FrameCast: screen capture and video editing

FrameCast captures the screen and edits screen videos: screenshots with annotations, screen and camera recording, and a
timeline video editor with callouts, zooms, cursor effects, captions and narration. It starts from the stitaP harness's
own capture tool (agent/src/tools/capture.ts: screen_capture, screen_record, camera_capture on macOS, Windows and Linux)
and the tutorial recorder (media/swarm/lib.mjs: cursor, click rings, captions, narration, sped-up ranges), pulled out into
a standalone app and improved.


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
### 1. Capture
- Screenshots of the full screen, a region or a window (pure command builders per OS, from capture.ts, with tests), delay
  timer, scrolling capture of a web page (Playwright when present), copy to clipboard.
- Screen recording with optional camera bubble and microphone; pause/resume; start/stop hotkeys from the web UI.
### 2. Image editor
- Canvas editor: arrows, boxes, highlight, blur/pixelate (for secrets), step numbers, text callouts, crop, resize, magnifier.
  Export PNG/JPEG/PDF; a library of captures with tags and search.
### 3. Video editor
- Multi-track timeline (video, overlay, audio, captions) with cut, split, trim, ripple delete, speed ranges (sped-up badge),
  zoom-and-pan keyframes, cursor highlight and click effects, callout shapes, lower thirds, transitions.
- Captions: import SRT/VTT, edit on the timeline, burn in. Narration from text with the system voice (macOS `say`,
  Windows SAPI, Linux espeak) through an adapter.
- Render with ffmpeg (filter graphs built by pure functions with tests): MP4 H.264, WebM, GIF, 16:9 and 9:16 presets.
### 4. Projects
- Projects in SQLite, media in a folder, auto-save, templates (tutorial, product demo, bug report).
## Definition of done
- `node --test` passes; `node server.mjs --port 4703` serves the app; an end-to-end test (no real screen needed: a test
  video made with ffmpeg testsrc) imports a clip, annotates a frame, cuts, adds a zoom, a sped-up range and captions, and
  renders a valid MP4 and a 9:16 version whose durations match the timeline.
