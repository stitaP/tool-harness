# PortalForge how-to videos

Short, narrated walkthroughs of the real PortalForge app. Every video is
recorded by driving the running app in a browser (genuine clicks and typing),
so what you see on screen is exactly what a user sees.

## Videos

| # | File | Video | Length | What it teaches |
|---|------|-------|--------|-----------------|
| 1 | `t01-getting-started.mjs` | `out/t01-getting-started.mp4` | ~1:18 | What PortalForge is for, signing in, and a tour of the main screen with the four tools (Portal, Vid, Img, AI). |
| 3 | `t03-portal-core-api-catalog-referenc.mjs` | `out/t03-portal-core-api-catalog-referenc.mp4` | — | Portal tool: browse the API catalog, read a generated reference page for the Orders API, and send a request from the Try-It console. |
| 4 | `t04-portalforge-vid-screen-recording.mjs` | `out/t04-portalforge-vid-screen-recording.mp4` | ~1:00 | PortalForge Vid: where a screen recording appears after recording — the Vid project library card with duration, tags and last edited. |
| 5 | `t05-portalforge-ai-model-agent-manag.mjs` | `out/t05-portalforge-ai-model-agent-manag.mp4` | ~2:32 | PortalForge AI: searching Hugging Face models, local llama.cpp server, API agents, and the quantization filter. |
| 6 | `t06-portalforge-img-screenshot-captu.mjs` | `out/t06-portalforge-img-screenshot-captu.mp4` | ~1:00 | PortalForge Img: capture a screenshot of a web page, draw a box on it, and undo or redo your changes. |

## Recording again

The demo copy of the app starts itself, so nothing else has to be running:

```
node media/tutorials/run.mjs t01-getting-started
node media/tutorials/check-video.mjs media/tutorials/out/t01-getting-started.mp4
node media/tutorials/run.mjs t05-portalforge-ai-model-agent-manag
node media/tutorials/check-video.mjs media/tutorials/out/t05-portalforge-ai-model-agent-manag.mp4
```

* The demo server runs on this checkout's own port (`DEFAULT_PORT` from
  `common.mjs`: 4701 in the main checkout, a unique port per worktree) with its
  own data folder
  (`media/tutorials/demo-data`), seeded by `seed.mjs` with demo accounts and
  sample content. Real user data is never touched.
* Demo accounts: `demo@example.com` (owner) and `reader@example.com`
  (reader), both with the demo password `demo123456`. The tutorials sign in
  through the app's own login API, so no password is typed on screen.
* Set `DEMO_BASE=http://localhost:4701` to record against an already running
  demo server instead of starting a new one.
* `VERTICAL=1 node media/tutorials/run.mjs t01-getting-started` records a
  9:16 reel into `out/vertical/`; check it with
  `node media/tutorials/check-video.mjs media/tutorials/out/vertical/t01-getting-started-vertical.mp4 --vertical`.
* The MP4s and the recorder's working files are build output and are ignored
  by git.

## Files

* `lib.mjs`, `run.mjs`, `check-video.mjs` — the recorder from the
  `app-tutorial-video` skill (copied unchanged).
* `common.mjs` — `BASE`, the demo server start-up and `demoSignIn()`.
* `seed.mjs` — demo accounts and sample content for the demo data folder.
* `t01-getting-started.mjs` — tutorial 1.
* `t03-portal-core-api-catalog-referenc.mjs` — tutorial 3 (Portal: API catalog, reference, Try-It console).
* `t04-portalforge-vid-screen-recording.mjs` — tutorial 4 (PortalForge Vid: screen recording & timeline editing).
* `t05-portalforge-ai-model-agent-manag.mjs` — tutorial 5: PortalForge AI model & agent management.
* `t06-portalforge-img-screenshot-captu.mjs` — tutorial 6 (PortalForge Img).
