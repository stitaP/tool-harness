// A card may list a file pattern; it counts as present when a file matches (GridSight US00210, 2026-12-06).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { cardFileExists, globMatches, checkBuilt } from "../dist/kanban/verify.js";

test("card files: patterns match real files; literals still need the exact file", (t) => {
  const d = mkdtempSync(join(tmpdir(), "cardfiles-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const w = (p) => { mkdirSync(join(d, p, ".."), { recursive: true }); writeFileSync(join(d, p), "export const x = 1;\n"); };
  w("public/js/components/grid.mjs"); w("public/js/components/toolbar.mjs"); w("src/db/drivers/pg/wire.ts"); w("node_modules/x/components/a.mjs");
  assert.ok(cardFileExists(d, "public/js/components/*.mjs"));
  assert.ok(!cardFileExists(d, "public/js/components/*.ts"));
  assert.ok(cardFileExists(d, "src/**/wire.ts"));
  assert.ok(cardFileExists(d, "public/js/components/{grid,chart}.mjs"));
  assert.ok(cardFileExists(d, "public/js/components/grid.mjs"));
  assert.ok(!cardFileExists(d, "public/js/components/chart.mjs"));
  assert.deepEqual(globMatches(d, "public/js/components/*.mjs").sort(), ["public/js/components/grid.mjs", "public/js/components/toolbar.mjs"]);
  assert.deepEqual(globMatches(d, "**/a.mjs"), [], "node_modules is never searched");
  assert.deepEqual(checkBuilt(d, ["public/js/components/*.mjs", "public/index.html"]), ["missing files: public/index.html"]);
});

test("card files: a test listed as .test.ts counts when written as .test.mjs/.js; source files stay exact (GridSight US0021)", (t) => {
  const d = mkdtempSync(join(tmpdir(), "cardfiles-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const w = (p) => { mkdirSync(join(d, p, ".."), { recursive: true }); writeFileSync(join(d, p), "export const x = 1;\n"); };
  w("tests/grid/types.test.mjs"); w("src/grid/types.mjs");
  assert.ok(cardFileExists(d, "tests/grid/types.test.ts"));
  assert.ok(!cardFileExists(d, "tests/grid/workbook.test.ts"));
  assert.ok(!cardFileExists(d, "src/grid/types.ts"), "only tests are interchangeable");
});

test("node --test with a folder argument runs the tests in it (Node 21+ loads a folder as a module; GridSight US0021)", async (t) => {
  const { nodeTestDirs } = await import("../dist/kanban/board.js");
  const d = mkdtempSync(join(tmpdir(), "nodetestdir-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(join(d, "tests/grid"), { recursive: true });
  writeFileSync(join(d, "tests/grid/a.test.mjs"), "import { test } from 'node:test'; test('a', () => {});\n");
  assert.equal(nodeTestDirs("node --test tests/grid/", d), "node --test 'tests/grid/**/*.{test,spec}.{mjs,cjs,js,ts,mts}'");
  assert.equal(nodeTestDirs("node --test tests/grid/a.test.mjs", d), "node --test tests/grid/a.test.mjs");
  assert.equal(nodeTestDirs("npm test tests/grid", d), "npm test tests/grid");
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync("/bin/sh", ["-c", nodeTestDirs("node --test tests/grid/", d)], { cwd: d, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: "" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("a tracked SQLite file the app rewrote is stashed, other changes are left alone (GridSight data/gridsight.db)", async (t) => {
  const { stashRuntimeData } = await import("../dist/kanban/board.js");
  const { execFileSync } = await import("node:child_process");
  const d = mkdtempSync(join(tmpdir(), "rtdata-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd: d, encoding: "utf8" });
  git("init", "-q"); mkdirSync(join(d, "data")); writeFileSync(join(d, "data/app.db"), "v1"); writeFileSync(join(d, "a.mjs"), "1"); git("add", "."); git("commit", "-qm", "x");
  writeFileSync(join(d, "data/app.db"), "v2"); writeFileSync(join(d, "a.mjs"), "2");
  assert.deepEqual(await stashRuntimeData(d, "test"), ["data/app.db"]);
  assert.equal(git("status", "--porcelain").trim(), "M a.mjs");
  assert.match(git("stash", "list"), /harness: runtime data test/);
  assert.deepEqual(await stashRuntimeData(d, "again"), []);
});

test("a merge whose only conflict is a SQLite file keeps main's copy and merges the card's code (GridSight US00210)", async (t) => {
  const { mergeWorktree } = await import("../dist/runtime/worktree.js");
  const { execFileSync } = await import("node:child_process");
  const { readFileSync } = await import("node:fs");
  const d = mkdtempSync(join(tmpdir(), "dbmerge-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", a, { cwd: d, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" } });
  git("init", "-q", "-b", "main"); mkdirSync(join(d, "data")); writeFileSync(join(d, "data/app.db"), Buffer.from([0, 1, 2])); git("add", "."); git("commit", "-qm", "base");
  git("checkout", "-qb", "kanban/X"); writeFileSync(join(d, "data/app.db"), Buffer.from([0, 9, 9])); writeFileSync(join(d, "ui.mjs"), "export const ui = 1;\n"); git("add", "."); git("commit", "-qm", "card");
  git("checkout", "-q", "main"); writeFileSync(join(d, "data/app.db"), Buffer.from([0, 5, 5])); git("commit", "-qam", "main run");
  process.env.GIT_AUTHOR_NAME = "t"; process.env.GIT_AUTHOR_EMAIL = "t@example.invalid"; process.env.GIT_COMMITTER_NAME = "t"; process.env.GIT_COMMITTER_EMAIL = "t@example.invalid";
  const out = await mergeWorktree({ root: d, branch: "kanban/X" }, "X: merge");
  assert.match(out, /kept main's copy of runtime data: data\/app.db/);
  assert.deepEqual([...readFileSync(join(d, "data/app.db"))], [0, 5, 5]);
  assert.equal(readFileSync(join(d, "ui.mjs"), "utf8"), "export const ui = 1;\n");
  assert.equal(git("status", "--porcelain").trim(), "");
});

test("a worktree card's commands and paths into the main checkout land in its worktree; main's .stitap stays (GridSight US0044)", async () => {
  const { commandIntoWorktree, resolvePath } = await import("../dist/safety/paths.js");
  const wt = "/p/app/.stitap-worktrees/US0044";
  assert.equal(commandIntoWorktree(wt + "/src", "cd /p/app && npm install x --save-dev"), `cd ${wt} && npm install x --save-dev`);
  assert.equal(commandIntoWorktree(wt, "cat /p/app/.stitap/design/s.md /p/app/package.json"), `cat /p/app/.stitap/design/s.md ${wt}/package.json`);
  assert.equal(commandIntoWorktree(wt, "cd /p/app-two"), "cd /p/app-two");
  assert.equal(commandIntoWorktree("/p/app", "cd /p/app"), "cd /p/app", "the main checkout itself is untouched");
  assert.equal(resolvePath(wt, "/p/app/src/a.js"), `${wt}/src/a.js`);
  assert.equal(resolvePath(wt, "/p/app/.stitap/design/s.md"), "/p/app/.stitap/design/s.md");
});
