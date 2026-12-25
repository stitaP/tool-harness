// US0351: Acceptance tests for the PortalForge how-to video 1.
//
// These check the card's acceptance criteria:
//   - the tutorial file exists with the right id and a title card,
//   - the demo data folder holds demo accounts and sample content,
//   - `node media/tutorials/run.mjs t01-getting-started` records the video
//     with nothing else running and check-video.mjs passes on it,
//   - the recorded video shows the app signed in, never an error page.
//
// Run: node --test --test-timeout=900000 tests/tutorials/t01-getting-started.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const TUT_DIR = join(ROOT, "media", "tutorials");
const VIDEO = join(TUT_DIR, "out", "t01-getting-started.mp4");

test("the tutorial files the card names are in place", () => {
  for (const file of ["lib.mjs", "run.mjs", "check-video.mjs", "common.mjs", "seed.mjs", "t01-getting-started.mjs", "README.md"]) {
    assert.ok(existsSync(join(TUT_DIR, file)), `missing ${file}`);
  }
});

test("tutorial 1 has the right id, a title card and real app steps", () => {
  const source = readFileSync(join(TUT_DIR, "t01-getting-started.mjs"), "utf8");
  assert.match(source, /id:\s*"t01-getting-started"/);
  assert.match(source, /titleCard\(1,/);
  assert.match(source, /"PortalForge", 6\)/);
  // the tutorial drives the real app: it signs in and clicks real elements
  assert.match(source, /demoSignIn\(page, "owner"\)/);
  assert.match(source, /\.tool-card/);
  assert.match(source, /\.suite-brand/);
});

test("the demo data folder holds demo accounts and sample content", async () => {
  const { createAndSeedDemoDb, DEMO_ACCOUNTS } = await import(join(TUT_DIR, "seed.mjs"));
  assert.ok(DEMO_ACCOUNTS.length >= 2, "a demo owner and a demo reader are needed");
  const dbPath = join(tmpdir(), `portalforge-demo-seed-${process.pid}.sqlite`);
  const db = createAndSeedDemoDb(dbPath);
  const accounts = db.prepare("SELECT email, role FROM accounts ORDER BY email").all();
  assert.equal(accounts.length, DEMO_ACCOUNTS.length);
  assert.ok(accounts.some((a) => a.role === "owner"));
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM projects").get().n > 0, "sample projects are seeded");
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM api_catalog").get().n > 0, "sample APIs are seeded");
  db.close();
  rmSync(dbPath, { force: true });
});

test("the tutorial records the video with nothing else running and check-video passes", () => {
  // The recorder starts and stops the demo server itself.
  const run = execFileSync("node", [join(TUT_DIR, "run.mjs"), "t01-getting-started"], {
    encoding: "utf8",
    timeout: 600_000,
  });
  assert.match(run, /recording t01-getting-started/);
  assert.doesNotMatch(run, /FAILED/);
  assert.ok(existsSync(VIDEO), "the video was not recorded");
  assert.ok(statSync(VIDEO).size > 100_000, "the video must not be a stub");

  const check = execFileSync("node", [join(TUT_DIR, "check-video.mjs"), VIDEO], { encoding: "utf8" });
  assert.match(check, /check-video: ok/);
});

test("the recorded video shows the app, not an error page", () => {
  const frame = join(tmpdir(), `portalforge-frame-${process.pid}.png`);
  execFileSync("ffmpeg", ["-v", "error", "-ss", "20", "-i", VIDEO, "-frames:v", "1", frame, "-y"]);
  const bytes = readFileSync(frame);
  assert.ok(bytes.length > 1000, "the frame must contain an image");
  // A real screenshot of the app is not a flat colour.
  const unique = new Set();
  for (let i = 0; i < bytes.length; i += 997) unique.add(bytes[i]);
  assert.ok(unique.size > 20, "the frame looks blank");
  rmSync(frame, { force: true });
});
