// Tutorial 4: PortalForge Vid — Screen Recording & Timeline Editing
// Shows where a finished screen recording appears (the Vid project library)
// and what a project card shows: name, duration, tags and last edited.
//
// The demo project is created through the app's own VidProjectService
// (src/vid/project-service.mjs) with a real timeline built from
// src/vid/timeline-model.mjs, so the library page shows real data.

import { titleCard } from "./lib.mjs";
import { BASE, demoSignIn, startDemoServer, DEFAULT_PORT } from "./common.mjs";
import { openDatabase } from "../../src/db/database.mjs";
import { VidProjectService } from "../../src/vid/project-service.mjs";
import { createTimeline, createTrack, createClip } from "../../src/vid/timeline-model.mjs";
import { join } from "node:path";

// The recorder navigates to the tutorial URL before it calls setup(), so the
// demo server (and its seeded database) has to be up before recording starts.
await startDemoServer();

const HOME = `${BASE}/`;
const LIBRARY = `${BASE}/vid/library`;

// Create the demo Vid project in the demo database (idempotent: the seeded
// project id is fixed, so re-recording replaces it).
function seedVidProject() {
  const dbPath = join(process.cwd(), "media", "tutorials", "demo-data", "portalforge.sqlite");
  const db = openDatabase(dbPath);
  const service = new VidProjectService({ db });
  service.init();
  const existing = service.listProjects().find((p) => p.id === "demo-vid-recording-1");
  if (existing) service.deleteProject(existing.id);

  const timeline = createTimeline({
    tracks: [
      createTrack({
        id: "track-video",
        type: "video",
        clips: [
          createClip({ id: "clip-intro", src: "recordings/intro.mp4", start: 0, duration: 12, trimIn: 0, trimOut: 12 }),
          createClip({ id: "clip-demo", src: "recordings/demo.mp4", start: 12, duration: 48, trimIn: 3, trimOut: 51 }),
          createClip({ id: "clip-outro", src: "recordings/outro.mp4", start: 60, duration: 8, trimIn: 0, trimOut: 8 }),
        ],
      }),
      createTrack({
        id: "track-captions",
        type: "caption",
        clips: [
          createClip({ id: "cap-1", src: "captions/en.vtt", start: 0, duration: 68, text: "Welcome to the demo" }),
        ],
      }),
      createTrack({
        id: "track-overlay",
        type: "overlay",
        clips: [
          createClip({ id: "ov-logo", src: "overlays/logo.svg", start: 0, duration: 68 }),
        ],
      }),
    ],
  });

  service.createProject({
    name: "Getting started screen recording",
    template: "tutorial",
    timeline,
    renderSettings: { status: "rendered", duration: 68, aspect: "16:9", tags: ["tutorial", "screen-recording"] },
  });
  // Give the seeded project the fixed id the library card links to.
  db.prepare(`UPDATE vid_projects SET id = ? WHERE name = ?`)
    .run("demo-vid-recording-1", "Getting started screen recording");
  db.close();
}

seedVidProject();

export default {
  id: "t04-portalforge-vid-screen-recording",
  url: LIBRARY,
  phone: false,
  setup: async (page) => {
    // Sign in through the app's own login API and land on the Vid library.
    await demoSignIn(page, "owner");
    await page.goto(LIBRARY, { waitUntil: "load" });
    await page.locator('[data-testid="vid-project-card"]').first().waitFor({ state: "visible", timeout: 20000 });
  },
  steps: [
    {
      say: "In this video you will see what happens after you record your screen in PortalForge Vid: the recording becomes a project in the Vid library.",
      cap: "Screen recording & timeline editing",
      do: (h) => h.title(titleCard(4, "Screen recording & timeline editing", "Record your screen, then find the recording in the Vid library", ["Open the Vid library", "The project card", "Duration, tags, last edited"], "PortalForge", 6)),
    },
    {
      say: "You are signed in, and this is the Vid library. Every screen recording you make shows up here as a project.",
      cap: "The Vid library",
      do: (h) => h.title(null),
    },
    {
      say: "This card is the screen recording we just made. The name comes from the project.",
      cap: "The recording as a <b>project card</b>",
      do: (h) => h.point('[data-testid="vid-project-card"]'),
    },
    {
      say: "The duration is the length of the finished timeline after the clips were cut and joined.",
      cap: "<b>Duration</b> of the edited timeline",
      do: (h) => h.point('[data-testid="vid-project-duration"]'),
    },
    {
      say: "The tags help you find the recording again later, for example by tutorial or screen-recording.",
      cap: "<b>Tags</b> on the project",
      do: (h) => h.point('[data-testid="vid-project-tags"]'),
    },
    {
      say: "And here is when the timeline was last edited.",
      cap: "<b>Last edited</b>",
      do: (h) => h.point('[data-testid="vid-project-last-edited"]'),
    },
    {
      say: "Click Open in editor to shape the recording on the timeline: cut clips, move them between tracks and add captions.",
      cap: "<b>Open in editor</b>",
      do: (h) => h.point('[data-testid="vid-project-open"]'),
    },
    {
      say: "That is PortalForge Vid: record your screen, and the recording lands in the library ready for timeline editing.",
      cap: "Recorded, edited, in the library",
      do: (h) => h.point(".vid-library"),
    },
  ],
};
