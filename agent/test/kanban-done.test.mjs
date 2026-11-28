import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setup, dist, story } from "./helpers.mjs";

const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
const repo = (cwd) => { git(cwd, "init", "-q", "-b", "main"); git(cwd, "config", "user.email", "t@example.com"); git(cwd, "config", "user.name", "T"); writeFileSync(join(cwd, "a.txt"), "1"); git(cwd, "add", "."); git(cwd, "commit", "-qm", "init"); };

test("done: a ticket cannot be done before the tickets it depends on", async () => {
  const t = await setup("kanban:\n  enforce_commit_keys: false\n");
  try {
    const K = t.rt.kanban;
    const a = story(K, { title: "A", cwd: t.work });
    const b = story(K, { title: "B", cwd: t.work, depends_on: [a.key] });
    let v = await K.complete(b.key);
    assert.equal(v.passed, false); assert.match(v.detail, /waiting on US0011/);
    assert.equal(K.get(b.key).status, "ready");
    assert.equal((await K.complete(a.key)).passed, true);
    v = await K.complete(b.key);
    assert.equal(v.passed, true);
  } finally { await t.close(); }
});

test("done: placeholder files and a worker that ended in an error do not count", async () => {
  const t = await setup("kanban:\n  enforce_commit_keys: false\n");
  try {
    const K = t.rt.kanban;
    mkdirSync(join(t.work, "css/pages"), { recursive: true });
    writeFileSync(join(t.work, "css/pages/cart.css"), "/* pages/cart.css: cart page layout and sections */\n");
    const c = story(K, { title: "cart.css", cwd: t.work, files: ["css/pages/cart.css"] });
    let v = await K.complete(c.key);
    assert.equal(v.passed, false); assert.match(v.detail, /only a placeholder/);
    writeFileSync(join(t.work, "css/pages/cart.css"), ".cart { display: grid; gap: var(--space-4); }\n.cart__total { font-weight: 700; }\n");
    K.update(c.key, { result: "Error: aborted" });
    v = await K.complete(c.key, "worker");
    assert.equal(v.passed, false); assert.match(v.detail, /ended with an error/);
    v = await K.complete(c.key, "user");   // a person checking by hand is not a crashed session
    assert.equal(v.passed, true);
  } finally { await t.close(); }
});

test("done: the work must be committed under the ticket key", async () => {
  const t = await setup();
  try {
    repo(t.work);
    const K = t.rt.kanban;
    const c = story(K, { title: "x.js", cwd: t.work, files: ["x.js"] });
    writeFileSync(join(t.work, "x.js"), "export const answer = () => 42; // the real thing\n");
    let v = await K.complete(c.key);
    assert.equal(v.passed, false); assert.match(v.detail, /no commit message starts with US0011/); assert.match(v.detail, /not committed .*x\.js/);
    git(t.work, "add", "x.js"); git(t.work, "commit", "-qm", "unrelated message");
    v = await K.complete(c.key);
    assert.equal(v.passed, false); assert.match(v.detail, /no commit message starts with US0011/); assert.doesNotMatch(v.detail, /new or modified/);
    git(t.work, "commit", "-q", "--allow-empty", "-m", `${c.key}: already done by US0010`);
    v = await K.complete(c.key);
    assert.equal(v.passed, true); assert.equal(K.get(c.key).commits.length, 1);
  } finally { await t.close(); }
});

test("spec guard: a kanban worker cannot edit the phase spec; chat can", async () => {
  const { specOwnsError } = await import(dist("tools/files.js"));
  const ctx = (source) => ({ cwd: "/proj", session: { source }, rt: { kanban: { listAll: () => [{ spec: "plan/my-spec.md", cwd: "/proj" }], cwdOf: (c) => c.cwd } } });
  assert.match(specOwnsError(ctx("kanban"), "/proj/docs/phase-02.md"), /is the specification/);
  assert.match(specOwnsError(ctx("kanban"), "/proj/docs/00-context.md"), /is the specification/);
  assert.match(specOwnsError(ctx("kanban"), "/proj/plan/my-spec.md"), /is the specification/);
  assert.equal(specOwnsError(ctx("kanban"), "/proj/docs/PROGRESS.md"), null);
  assert.equal(specOwnsError(ctx("kanban"), "/proj/js/lib/cart.js"), null);
  assert.equal(specOwnsError(ctx("web"), "/proj/docs/phase-02.md"), null);
});

test("story manifest: a section that labels several files delivers all of them", async () => {
  const { sectionManifest } = await import(dist("kanban/verify.js"));
  const body = "**`js/pages/admin/boot.js`**\n```js\nexport const session = 1;\nexport function bootAdmin() {}\n```\n**`login.js`**: if already logged in → index.html. Render the form\n**`dashboard.js`**: `bootAdmin('dashboard', 'Dashboard')`\n";
  const m = sectionManifest("7. Page scripts (side effects allowed)", body);
  assert.deepEqual(m.files, ["js/pages/admin/boot.js", "js/pages/admin/login.js", "js/pages/admin/dashboard.js"]);
  assert.deepEqual(m.exports, { "js/pages/admin/boot.js": ["session", "bootAdmin"] });
  // a heading that names its file keeps exactly that file
  assert.deepEqual(sectionManifest("2. `js/lib/cart.js`", "**`helper.js`**: not a deliverable here").files, ["js/lib/cart.js"]);
});

test("done: a chat cannot close a ticket with nothing to check (no test_cmd, files or commits); the user can", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    const c = story(K, { title: "Implement Footer", cwd: t.work });          // not a git repo, no test, no files: what the chat "finished" on 2026-10-24
    const tool = (await import(dist("kanban/board.js"))).kanbanTool, ctx = { rt: t.rt, signal: new AbortController().signal, session: { source: "web" } };
    assert.match(await tool.handler({ action: "update", id: c.key, status: "done" }, ctx), /Not done: nothing shows the work is finished/);
    assert.equal(K.get(c.key).status, "ready");
    assert.match(K.get(c.key).comments.at(-1).text, /no test_cmd, no files, no commits/);
    assert.equal((await K.complete(c.key, "user")).card.status, "done");
    // and the chat cannot make a story without its main feature
    await assert.rejects(tool.handler({ action: "create", title: "Header Component Implementation", type: "task" }, ctx), /needs a main feature/);
  } finally { await t.close(); }
});

test("reuse required: a card that ignores a strong copy-from module fails; copying or NO REUSE passes", async () => {
  const t = await setup("kanban:\n  enforce_commit_keys: false\n");
  try {
    const K = t.rt.kanban;
    const other = join(t.home, "older-project"); mkdirSync(join(other, "src"), { recursive: true });
    const srcText = Array.from({ length: 12 }, (_, i) => `  const step${i} = computeTheThing(order, settings, ${i});`).join("\n");
    writeFileSync(join(other, "src/notify.ts"), `export function notify(order, settings) {\n${srcText}\n}\n`);
    mkdirSync(join(t.work, "src"), { recursive: true });
    writeFileSync(join(t.work, "src/updates.ts"), "export function updates(order) {\n  return sendSomethingCompletelyDifferent(order.id, 'telegram channel');\n}\n");
    const c = story(K, { title: "Order updates", cwd: t.work, files: ["src/updates.ts"] });
    K.update(c.key, { reuse: [{ id: "module:older-project/src/notify.ts", kind: "module", summary: "Order updates on free channels", how: `copy or vendor ${join(other, "src/notify.ts")} (built in another project; its check: none)`, score: 25, hits: ["order", "updat", "telegram", "channel"] }] });
    assert.equal((await K.reuseMissing(K.get(c.key), t.work)).length, 1);
    writeFileSync(join(t.work, "src/updates.ts"), `export function updates(order, settings) {\n${srcText}\n}\n`);
    assert.equal((await K.reuseMissing(K.get(c.key), t.work)).length, 0);
    writeFileSync(join(t.work, "src/updates.ts"), "// NO REUSE: the older notifier sends email only and this card needs SMS\nexport const x = 1;\n");
    assert.equal((await K.reuseMissing(K.get(c.key), t.work)).length, 0);
    assert.ok(K.get(c.key).comments.some((k) => /chose not to reuse/.test(k.text)));
  } finally { await t.close(); }
});

test("reuse required: a card's REUSE FIRST list must be used (one of them is enough)", async () => {
  const t = await setup("kanban:\n  enforce_commit_keys: false\n");
  try {
    const K = t.rt.kanban;
    const other = join(t.home, "older"); mkdirSync(other, { recursive: true });
    const body = Array.from({ length: 10 }, (_, i) => `  const field${i} = hashPassword(user.password, salt, ${i});`).join("\n");
    writeFileSync(join(other, "auth.mjs"), `export function register(user, salt) {\n${body}\n}\n`);
    writeFileSync(join(other, "pay.ts"), "export const unrelated = 1;\n");
    mkdirSync(join(t.work, "src"), { recursive: true });
    writeFileSync(join(t.work, "src/roles.ts"), "export const ROLES = ['owner', 'cashier', 'waiter', 'cook'];\n");
    const c = story(K, { title: "Roles", cwd: t.work, files: ["src/roles.ts"] });
    K.update(c.key, { body: `USER STORY\nx\n\nREUSE FIRST (tested code)\n- ${join(other, "auth.mjs")} (accounts)\n- ${join(other, "pay.ts")}\n\nSTEPS\n1. x\n` });
    const miss = await K.reuseMissing(K.get(c.key), t.work);
    assert.equal(miss.length, 1); assert.match(miss[0].id, /REUSE FIRST/);
    writeFileSync(join(t.work, "src/auth.mjs"), `export function register(user, salt) {\n${body}\n}\n`);
    K.update(c.key, { files: ["src/roles.ts", "src/auth.mjs"] });
    assert.equal((await K.reuseMissing(K.get(c.key), t.work)).length, 0);
  } finally { await t.close(); }
});

test("check output lists every missing export, not only node's first one", async () => {
  const { missingExportsHint } = await import(dist("kanban/board.js"));
  const { mkdtempSync } = await import("node:fs"); const { tmpdir } = await import("node:os");
  const d = mkdtempSync(join(tmpdir(), "mex-"));
  mkdirSync(join(d, "src"), { recursive: true }); mkdirSync(join(d, "tests"), { recursive: true });
  writeFileSync(join(d, "src/pay.ts"), "export function record() {}\nexport const TEST_MODE = true;\n");
  writeFileSync(join(d, "tests/pay.test.mjs"), "import { record, billTotal, isPaid as paid, TEST_MODE } from '../src/pay.ts';\n");
  const h = missingExportsHint(d, ["tests/pay.test.mjs"], "SyntaxError: The requested module '../src/pay.ts' does not provide an export named 'billTotal'");
  assert.match(h, /2 name\(s\)/); assert.match(h, /billTotal, isPaid/); assert.match(h, /src\/pay\.ts/);
});

test("done: a card that keeps breaking earlier cards is split into one restore card per broken check, run in order", async () => {
  const t = await setup("kanban:\n  enforce_commit_keys: false\n");
  try {
    const K = t.rt.kanban;
    const a = story(K, { title: "Events stream", cwd: t.work, test_cmd: "node --test tests/a.test.mjs" });
    const b = story(K, { title: "Tables API", cwd: t.work, test_cmd: "node --test tests/b.test.mjs" });
    const c = story(K, { title: "Server wiring", cwd: t.work, test_cmd: "node --test tests/c.test.mjs", files: ["server.mjs"] });
    const made = K.splitRegressions(K.get(c.key), `breaks the check of ${a.key}, ${b.key}`);
    assert.equal(made.length, 2);
    assert.match(made[0].title, new RegExp(`Restore ${a.key} after ${c.key}`));
    assert.equal(made[0].test_cmd, `node --test tests/a.test.mjs && node --test tests/c.test.mjs`);
    assert.deepEqual(made[1].depends_on, [made[0].id]);                  // one after another
    const cc = K.get(c.key);
    assert.ok(made.every((m) => cc.depends_on.includes(m.id)));         // the card waits on them
    assert.equal(cc.attempts, 0);
    assert.equal(K.splitRegressions(K.get(c.key), `breaks the check of ${a.key}, ${b.key}`).length, 0);   // not twice
  } finally { await t.close(); }
});
