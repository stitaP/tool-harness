import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dist } from "./helpers.mjs";

test("worktrees: cards that finish at the same moment are all merged, one after another; a conflict does not undo the others", async () => {
  const { mergeWorktree } = await import(dist("runtime/worktree.js"));
  const root = mkdtempSync(join(tmpdir(), "stitap-turns-")), git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "main"); git("config", "user.name", "t"); git("config", "user.email", "t@example.invalid");
  writeFileSync(join(root, "shared.txt"), "start\n"); git("add", "-A"); git("commit", "-qm", "start");
  for (let i = 0; i < 6; i++) { git("checkout", "-q", "-b", `c${i}`, "main"); writeFileSync(join(root, `f${i}.txt`), `${i}\n`); if (i === 2 || i === 3) writeFileSync(join(root, "shared.txt"), `from ${i}\n`); git("add", "-A"); git("commit", "-qm", `c${i}`); }
  git("checkout", "-q", "main");
  const r = await Promise.allSettled([0, 1, 2, 3, 4, 5].map((i) => mergeWorktree({ root, branch: `c${i}` })));
  assert.deepEqual(r.map((x) => x.status), ["fulfilled", "fulfilled", "fulfilled", "rejected", "fulfilled", "fulfilled"]);   // c3 really conflicts with c2
  assert.match(String(r[3].reason), /CONFLICT/);
  for (const i of [0, 1, 2, 4, 5]) assert.equal(readFileSync(join(root, `f${i}.txt`), "utf8"), `${i}\n`);
  assert.equal(git("status", "--porcelain"), "");
});
