---
name: app-tutorial-video
description: Record narrated how-to videos of a finished web app by driving the real app in a browser (genuine clicks and typing, visible cursor, captions, spoken narration) and saving MP4s, landscape 1920x1080 or vertical 1080x1920 reels.
version: 1.0.0
---

# App tutorial videos

Use this skill when a card asks for a tutorial, how-to or demo video of an app. The recorder in this folder drives the
**real** app with Playwright, so the video shows what a user really sees. Never fake a video (stills, slides, a mock page,
a copied video from another app). The harness checks every video with `check-video.mjs`.

## 1. Copy the recorder into the project

```
mkdir -p media/tutorials
cp <this skill folder>/lib.mjs <this skill folder>/run.mjs <this skill folder>/check-video.mjs media/tutorials/
```

`skill_view app-tutorial-video` prints the skill folder at the end. Keep `lib.mjs` as it is. It needs `ffmpeg`, `ffprobe` and macOS
`say` (all on this machine) and `playwright-core` from the harness install. Put `media/tutorials/out/` and
`media/tutorials/out/work/` in `.gitignore`; the MP4s are build output.

## 2. Run a demo copy of the app

- Start the app's own server on its **own port** with a **separate data folder** (for example `DATA_DIR=media/tutorials/demo-data`),
  never the real data.
- Write `media/tutorials/seed.mjs` that fills the demo data with believable sample records and demo accounts.
- Write `media/tutorials/common.mjs` with `BASE` (the demo URL) and a `demoSignIn(page, role)` that signs in through the
  app's own login API, so no password is ever typed on screen. Throw if the sign-in fails: a tutorial must never record
  a signed-out or error screen.
- `node media/tutorials/run.mjs tNN` must work with **nothing running**: `common.mjs` starts the demo server itself
  (child process on a free port, seeded first) when `DEMO_BASE` is not set, waits until it answers, and stops it when the
  process exits (`process.on("exit", () => child.kill())`). The harness runs exactly that command to check the card.
- No secrets on screen: no API keys, real phone numbers, tax ids or real customer data. Password fields show dots only.

## 3. Write one tutorial per major task

One file per task a user does, `media/tutorials/t01-<task>.mjs`, `t02-…`. Each exports data only:

```js
import { titleCard } from "./lib.mjs";
import { BASE, demoSignIn } from "./common.mjs";

export default {
  id: "t01-first-steps",
  url: `${BASE}/`,
  phone: false,                       // true for a phone-first screen (vertical videos then show it full screen)
  setup: async (page) => { await demoSignIn(page, "owner"); },
  steps: [
    { say: "In this video you will set up your first project.", do: (h) => h.title(titleCard(1, "First steps", "Set up a project in two minutes", ["Sign in", "Create a project", "Invite a teammate"], "MyApp", 5)), pad: 1.5 },
    { do: (h) => h.title(null) },
    { say: "Click New project.", cap: "Click <b>New project</b>", do: (h) => h.click('[data-testid="new-project"]') },
    { say: "Give it a name.", cap: "Type a name", do: (h) => h.type("#project-name", "Spring launch") },
    { say: "Save, and the project appears in the list.", cap: "<b>Save</b>", do: async (h) => { await h.click("text=Save"); await h.point(".project-list li >> nth=0"); } },
  ],
};
```

Helpers `h`: `click(selector)`, `type(selector, text, {clear})`, `select(selector, value)`, `key("Enter")`,
`point(selector)` (cursor and ring, no click), `scroll(selector, dy)`, `wait(ms)`, `title(html | null)`,
`ff(async () => …, 8)` (shows a slow wait sped up 8x with a badge), `ensure()` (redraws the overlay; the recorder already
does this after page loads), and `h.page` (the Playwright page).

Rules for a good tutorial:
- Start with a title card (`titleCard(n, name, subtitle, items, series, total)`) and end on the finished result.
- One action per step; `say` is one or two short sentences; `cap` is a short caption with the button name in `<b>`.
- Use stable selectors (`data-testid`, ids, roles, visible text). If a selector is missing in the app, add a
  `data-testid` to the app rather than clicking by pixel.
- 30 seconds to 4 minutes per video. Cover the main tasks a new user needs, not every button.
- Each tutorial resets or reseeds the demo data it needs in `setup`, so it can be recorded again and again.

## 4. Record and check

```
node media/tutorials/run.mjs t01                    # → media/tutorials/out/t01-first-steps.mp4
VERTICAL=1 node media/tutorials/run.mjs t01         # → media/tutorials/out/vertical/t01-first-steps-vertical.mp4
node media/tutorials/check-video.mjs media/tutorials/out/t01-first-steps.mp4
node media/tutorials/check-video.mjs media/tutorials/out/vertical/t01-first-steps-vertical.mp4 --vertical
```

`run.mjs` prints `FAILED <id> <reason>` when a step cannot find its element; fix the selector or the app and record
again. `check-video.mjs` fails a file that is missing, silent, the wrong size, shorter than 20 s (`--min`) or nearly blank.
After recording, look at a few frames (`ffmpeg -ss 10 -i out.mp4 -frames:v 1 shot.png`) to make sure the screen shows the
app working, not an error page.

## 5. Write the index

Add `media/tutorials/README.md`: one line per video with its file, length and what it teaches, and how to record again.
