// kanban.worktrees: a dirty main checkout made of other cards' work in progress does not push a new card into the main
// checkout too (PortalForge 2026-12-08: from 12:38 on, up to five agents edited and committed in one checkout).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setup, story } from "./helpers.mjs";

const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
const repo = (cwd) => { git(cwd, "init", "-q", "-b", "main"); git(cwd, "config", "user.email", "t@example.com"); git(cwd, "config", "user.name", "T"); writeFileSync(join(cwd, "a.txt"), "1\n"); git(cwd, "add", "."); git(cwd, "commit", "-qm", "init"); };
const CFG = "agent:\n  tool_selection: \"off\"\nkanban:\n  worktrees: true\n  verify: false\n";

test("worktrees: changes of a card still running in the main checkout do not send the next card there too", async () => {
  const t = await setup(CFG);
  try {
    repo(t.work);
    const K = t.rt.kanban;
    const a = story(K, { title: "card running in main", cwd: t.work, files: ["a.js"] });
    K.update(a.id, { status: "running" }, { by: "system" });
    writeFileSync(join(t.work, "a.js"), "// in progress\n");   // its work in progress, uncommitted
    const b = story(K, { title: "next card", cwd: t.work, files: ["b.js"] });
    await K.openCardWorktree(K.get(b.id));
    const nb = K.get(b.id);
    assert.ok(nb.worktree?.path, "the next card gets its own worktree");
    assert.match(nb.comments.at(-1).text, /Working in worktree/);
    assert.ok(nb.comments.some((m) => m.text.includes(`still running there (${a.key ?? a.id})`)), `it says why the dirty checkout was not a reason to skip: ${JSON.stringify(nb.comments.map((m) => m.text))}`);
  } finally { await t.close(); }
});

test("worktrees: a person's own uncommitted edits (no card running in the main checkout) still keep the card there", async () => {
  const t = await setup(CFG);
  try {
    repo(t.work);
    const K = t.rt.kanban;
    writeFileSync(join(t.work, "ref.test.mjs"), "// copied in, not committed\n");
    const b = story(K, { title: "card", cwd: t.work, files: ["b.js"] });
    await K.openCardWorktree(K.get(b.id));
    const nb = K.get(b.id);
    assert.equal(nb.worktree, undefined);
    assert.match(nb.comments.at(-1).text, /Worktree skipped/);
  } finally { await t.close(); }
});
