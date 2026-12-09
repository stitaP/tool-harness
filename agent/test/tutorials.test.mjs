import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { planTutorials, addTutorialCards, appNameOf, hasWebUi, slugOf } from "../dist/kanban/tutorials.js";

const proj = (ui = true) => {
  const d = mkdtempSync(join(tmpdir(), "tut-"));
  mkdirSync(join(d, "design")); writeFileSync(join(d, "design", "app.md"), "# GridSight: spreadsheets that think\n");
  if (ui) { mkdirSync(join(d, "public")); writeFileSync(join(d, "public", "index.html"), "<h1>x</h1>"); }
  return d;
};
const board = () => {
  const cards = [];
  const epic = (key, title) => cards.push({ id: key, key, title, type: "epic", status: "done", priority: 0 });
  const story = (key, parent, status = "done") => cards.push({ id: key, key, title: `story ${key}`, type: "task", status, parent, priority: 0 });
  epic("MF001", "Storage layer"); for (let i = 1; i <= 5; i++) story(`US001${i}`, "MF001");
  epic("MF002", "Working grid"); for (let i = 1; i <= 6; i++) story(`US002${i}`, "MF002");
  epic("MF003", "Dashboard screen"); for (let i = 1; i <= 3; i++) story(`US003${i}`, "MF003");
  epic("MF004", "Sharing"); story("US0041", "MF004");
  return cards;
};

test("a finished major app with a web UI gets a getting-started video plus one per user-facing feature", () => {
  const p = planTutorials(board(), proj(), "GridSight");
  assert.ok(p);
  assert.equal(p.epic.section, "tutorials");
  assert.deepEqual(p.stories.map((s) => s.title), ["How-to video 1: getting started with GridSight", "How-to video 2: Working grid", "How-to video 3: Dashboard screen"]);
  assert.match(p.stories[1].test_cmd, /run\.mjs t02-working-grid && node media\/tutorials\/check-video\.mjs media\/tutorials\/out\/t02-working-grid\.mp4$/);
  assert.equal(p.stories[0].test_timeout_s, 900);
  assert.match(p.stories[0].body, /skill_view app-tutorial-video/);
  assert.match(p.stories[2].body, /Tutorial n of 3/);
});

test("no tutorial cards for a small board, a board without UI, or one that already has them", () => {
  assert.equal(planTutorials(board().slice(0, 7), proj(), "X"), null);
  assert.equal(planTutorials(board(), proj(false), "X"), null);
  assert.equal(planTutorials([...board(), { id: "e", key: "MF009", type: "epic", section: "tutorials", status: "ready", title: "How-to videos" }], proj(), "X"), null);
});

test("addTutorialCards creates the epic and ready stories; later videos wait for video 1", () => {
  const made = []; let n = 0;
  const K = { list: () => [...board(), ...made], create: (c) => { const key = c.type === "epic" ? "MF010" : `US010${++n}`; const card = { ...c, id: "id-" + key, key }; made.push(card); return card; } };
  const keys = addTutorialCards(K, proj(), "GridSight");
  assert.deepEqual(keys, ["US0101", "US0102", "US0103"]);
  assert.ok(made.every((c) => c.status === "ready"));
  assert.ok(made.slice(1).every((c) => c.parent === "MF010"));
  assert.deepEqual(made[2].depends_on, ["id-US0101"]);
  assert.deepEqual(addTutorialCards(K, proj(), "GridSight"), []);   // second time: already there
});

test("helpers: app name from the design doc, web UI detection, slugs", () => {
  assert.equal(appNameOf(proj()), "GridSight");
  assert.equal(hasWebUi(proj(false)), false);
  assert.equal(slugOf("Best-in-class GridSight UI!"), "best-in-class-gridsight-ui");
});

test("check-video.mjs fails a missing or fake video", () => {
  const cv = new URL("../skills/media/app-tutorial-video/check-video.mjs", import.meta.url).pathname;
  const d = mkdtempSync(join(tmpdir(), "cv-"));
  assert.notEqual(spawnSync("node", [cv, join(d, "none.mp4")]).status, 0);
  writeFileSync(join(d, "fake.mp4"), "not a video");
  assert.notEqual(spawnSync("node", [cv, join(d, "fake.mp4")]).status, 0);
  // a silent 25 s black clip has no narration
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=black:s=1920x1080:d=25", "-c:v", "libx264", join(d, "silent.mp4")]);
  const r = spawnSync("node", [cv, join(d, "silent.mp4")]); assert.notEqual(r.status, 0); assert.match(r.stderr.toString(), /no audio/);
});

test("a check that fails on a missing Playwright browser gets a hint to use the harness's playwright-core (GridSight US0241)", async () => {
  const { playwrightBrowserHint } = await import("../dist/kanban/board.js");
  const d = mkdtempSync(join(tmpdir(), "pw-")); mkdirSync(join(d, "chromium_headless_shell-1243"));
  const h = playwrightBrowserHint("Executable doesn't exist at /x/ms-playwright/chromium_headless_shell-1255/chrome", "/h/agent/package.json", d);
  assert.match(h, /wants chromium_headless_shell-1255.*installed: chromium_headless_shell-1243/);
  assert.match(h, /createRequire\("\/h\/agent\/package.json"\)\("playwright-core"\)/);
  assert.match(h, /Do NOT run `npx playwright install`/);
  assert.equal(playwrightBrowserHint("✖ some other failure"), undefined);
});
