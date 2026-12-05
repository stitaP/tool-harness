import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dist } from "./helpers.mjs";

const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd, stdio: "pipe" }).toString();

test("a reused card worktree catches up with main (provided tests committed after it was cut)", async () => {
  const { createWorktree } = await import(dist("runtime/worktree.js"));
  const d = realpathSync(mkdtempSync(join(tmpdir(), "wt-catchup-")));
  git(d, "init", "-q", "-b", "main"); writeFileSync(join(d, "SPEC.md"), "spec\n"); git(d, "add", "-A"); git(d, "commit", "-qm", "start");
  const w1 = await createWorktree(d, "US1", "kanban/");
  assert.ok(!existsSync(join(w1.path, "tests.mjs")));
  writeFileSync(join(d, "tests.mjs"), "// provided\n"); git(d, "add", "-A"); git(d, "commit", "-qm", "provided tests");
  const w2 = await createWorktree(d, "US1", "kanban/");              // the retry reuses the worktree
  assert.equal(w2.path, w1.path);
  assert.ok(existsSync(join(w2.path, "tests.mjs")), "the retry sees what main gained");
  // work in progress in the worktree is never merged over
  writeFileSync(join(w2.path, "wip.txt"), "x");
  writeFileSync(join(d, "more.mjs"), "1"); git(d, "add", "-A"); git(d, "commit", "-qm", "more");
  const w3 = await createWorktree(d, "US1", "kanban/");
  assert.ok(!existsSync(join(w3.path, "more.mjs")) && existsSync(join(w3.path, "wip.txt")));
});
