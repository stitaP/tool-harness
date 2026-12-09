// Screen gate (missing ids, browser-unloadable imports, unknown API routes) — DineFlow 2026-12-06 blank screens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { screenProblems, cardPages, serverRoutes } from "../dist/kanban/screens.js";

function project(t) {
  const dir = mkdtempSync(join(tmpdir(), "screens-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const w = (p, s) => { mkdirSync(join(dir, p, ".."), { recursive: true }); writeFileSync(join(dir, p), s); };
  w("server/routes.ts", `
    add('GET', '/api/tracking/rider/:riderId', h);
    add('POST', '/api/stock/receive', h);
    register('POST', /^\\/api\\/waiter\\/tables\\/([^/]+)\\/items\\/?$/, h);
    if (pathname.startsWith('/api/')) {}
  `);
  w("public/rider/index.html", `<main><section id="gps"></section></main><script type="module" src="app.js"></script>`);
  w("public/rider/app.js", `
    function el(id) { return document.getElementById(id); }
    el('gps').textContent = 'x';
    el('orders').addEventListener('click', () => {});   // missing
    document.querySelector('#made').hidden = false;      // created below
    const d = document.createElement('div'); d.id = 'made';
    fetch(\`/api/tracking/rider/\${encodeURIComponent(id)}\`);   // known
    fetch('/api/rider/' + id + '/gps');                  // not a full literal: ignored
    api('/api/stock/low');                                // unknown
    // fetch('/api/commented/out')
    post(\`/api/waiter/tables/\${t}/items\`);             // known through the regex route
  `);
  w("public/customer/index.html", `<script type="module" src="./app.js"></script>`);
  w("public/customer/app.js", `import { x } from '../../src/session.ts';\nimport { y } from './gone.js';`);
  w("src/session.ts", "export const x = 1;");
  return dir;
}

test("screen gate: missing ids, .ts imports, missing files and unknown routes are named", (t) => {
  const dir = project(t);
  const ps = screenProblems(dir);
  const by = (k) => ps.filter((p) => p.kind === k).map((p) => p.detail).join("\n");
  assert.match(by("missing-id"), /#orders/);
  assert.doesNotMatch(by("missing-id"), /#gps|#made/);
  assert.match(by("bad-import"), /session\.ts.*TypeScript/);
  assert.match(by("bad-import"), /gone\.js.*does not exist/);
  const routes = by("unknown-route");
  assert.match(routes, /\/api\/stock\/low/);
  assert.doesNotMatch(routes, /tracking|waiter|commented/);
});

test("screen gate: server routes understand :params, regex literals and ignore a bare /api/ prefix", (t) => {
  const dir = project(t);
  const r = serverRoutes(dir);
  const ok = (p) => r.some((x) => x.test(p));
  assert.ok(ok("/api/tracking/rider/r1"));
  assert.ok(ok("/api/waiter/tables/t1/items"));
  assert.ok(!ok("/api/stock/low"));
});

test("screen gate: a card's pages include pages that load one of its scripts", (t) => {
  const dir = project(t);
  assert.deepEqual(cardPages(dir, ["public/rider/app.js"]), ["public/rider/index.html"]);
  assert.deepEqual(cardPages(dir, ["public/customer/index.html", "src/x.ts"]), ["public/customer/index.html"]);
});

import { setup, story } from "./helpers.mjs";

test("board prompt: the owner's comments are pinned in full; harness comments only the newest, cut; a small window gets the lean prompt", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    const c = story(K, { title: "Rider screen", cwd: t.work, test_cmd: "true", files: ["public/rider/index.html"] });
    K.comment(c.key, "OWNER-PIN: use the shared fixture tests/helpers/demo.mjs", "user");
    for (let i = 0; i < 12; i++) K.comment(c.key, `harness note ${i} ` + "x".repeat(4000) + ` END${i}`, "system");
    const p = K["buildPrompt"](K.get(c.key));
    assert.match(p, /NOTES FROM THE BOARD OWNER \(pinned[\s\S]*OWNER-PIN: use the shared fixture/);
    assert.match(p, /\(4 older harness\/worker comments not shown\)/);
    assert.doesNotMatch(p, /harness note 3 /);
    assert.match(p, /harness note 11 [\s\S]*END11/);
    assert.ok(p.length < 30000, `prompt ${p.length} chars`);
    t.rt.cfg.data.agents = { ...(t.rt.cfg.data.agents ?? {}), tiny: { context_window: 8000 } };
    K.update(c.id ?? K.get(c.key).id, { assignee: "tiny" });
    const lean = K["buildPrompt"](K.get(c.key));
    assert.match(lean, /\(9 older harness\/worker comments not shown\)/);
    assert.match(lean, /OWNER-PIN/, "pinned notes survive the lean prompt");
    assert.ok(lean.length < p.length / 2, `${lean.length} vs ${p.length}`);
  } finally { await t.close?.(); }
});

test("board: a card does not start while the project's ready check fails, and no attempt is spent", async () => {
  const t = await setup();
  try {
    const K = t.rt.kanban;
    mkdirSync(join(t.work, ".stitap"), { recursive: true });
    writeFileSync(join(t.work, ".stitap", "ready-check"), "# app must start\necho 'SyntaxError: Identifier x has already been declared (src/other.ts)'; exit 1\n");
    const c = story(K, { title: "Some card", cwd: t.work, test_cmd: "true", files: ["src/mine.ts"] });
    K.update(K.get(c.key).id, { status: "ready" });
    const after = await K.work(c.key);
    assert.equal(after.attempts, 0);
    assert.equal(after.status, "ready");
    assert.ok(after.retry_after > Date.now());
    assert.match(after.comments.at(-1).text, /Not started: the project's ready check fails[\s\S]*SyntaxError/);
  } finally { await t.close?.(); }
});

test("swarm start: a board without worktrees keeps the uncommitted card work in place (no stash)", async () => {
  const { execFileSync } = await import("node:child_process");
  const S = await import("../dist/kanban/swarm.js");
  const d = mkdtempSync(join(tmpdir(), "nostash-"));
  const git = (...a) => execFileSync("git", a, { cwd: d, encoding: "utf8" });
  git("init", "-q", "-b", "main"); writeFileSync(join(d, "a.txt"), "1"); git("add", "."); git("-c", "user.name=t", "-c", "user.email=t@x", "commit", "-qm", "x");
  mkdirSync(join(d, "tests", "helpers"), { recursive: true }); writeFileSync(join(d, "tests", "helpers", "demo.mjs"), "export {}");
  const lines = [];
  S.ensureRepo(d, (l) => lines.push(l), { stash: false });
  assert.equal(git("stash", "list"), "");
  assert.match(lines.join("\n"), /kept in .*no worktrees/);
  rmSync(d, { recursive: true, force: true });
});

test("write_file guard: a same-length rewrite that keeps few of the old lines is refused; small edits pass", async () => {
  const { shrinkError } = await import("../dist/tools/files.js");
  const old = Array.from({ length: 60 }, (_, i) => `const line${i} = ${i};`).join("\n");
  const rewrite = Array.from({ length: 58 }, (_, i) => `let other${i} = ${i * 2};`).join("\n");
  assert.match(shrinkError(old, rewrite, "a.ts", true), /keeps only 0% of its 60 lines/);
  assert.equal(shrinkError(old, old.replace("line3 = 3", "line3 = 33") + "\nconst extra = 1;", "a.ts", true), null);
  assert.match(shrinkError(old, "x\ny", "a.ts", true), /with 2 lines, dropping most/);
});

test("read_file: from the 4th whole read of a large file in a session, the outline with line numbers is sent instead", async () => {
  const { readFileTool } = await import("../dist/tools/files.js");
  const d = mkdtempSync(join(tmpdir(), "outline-"));
  const body = Array.from({ length: 400 }, (_, i) => i % 50 === 0 ? `export function f${i}() {` : `  const v${i} = ${i};`).join("\n");
  const ctx = { cwd: d, session: { id: "s-outline" }, toolCallId: "c", rt: { cfg: { data: { security: { blocked_paths: [], protected_paths: [] }, kanban: {} } }, kanban: { list: () => [], listAll: () => [] } } };
  for (let i = 0; i < 4; i++) {
    writeFileSync(join(d, "big.ts"), body + `\n// edit ${i}`);           // changed each time, like a model patching it
    const out = await readFileTool.handler({ path: "big.ts" }, { ...ctx, toolCallId: `c${i}` });
    if (i < 3) assert.doesNotMatch(out, /OUTLINE ONLY/);
    else { assert.match(out, /OUTLINE ONLY: this is your 4th whole read/); assert.match(out, /\s51\| export function f50\(\) \{/); assert.doesNotMatch(out, /const v7 = 7/); }
  }
  const part = await readFileTool.handler({ path: "big.ts", offset: 50, limit: 5 }, { ...ctx, toolCallId: "c9" });
  assert.match(part, /const v49 = 49/, "a ranged read still sends the text");
  rmSync(d, { recursive: true, force: true });
});

test("failureLine: the error line after 'failing tests:', never a stack frame (two different failures must not look the same)", async () => {
  const { failureLine, failureSignature } = await import("../dist/kanban/doctor.js");
  const a = "✖ failing tests:\n\ntest at tests/x.mjs:63:1\n✖ every step\n  Error: demo server did not start on port 4620\n    at startDemo (x)\n    at async Test.processPendingSubtests (node:internal/test_runner/test:831:7)";
  const b = "✖ failing tests:\n\ntest at tests/x.mjs:63:1\n✖ every step\n  Error: locator('#dishes .row') not found\n    at async Test.processPendingSubtests (node:internal/test_runner/test:831:7)";
  assert.equal(failureLine(a), "Error: demo server did not start on port 4620");
  assert.notEqual(failureSignature(`tests failed (exit 1): ${failureLine(a)}`), failureSignature(`tests failed (exit 1): ${failureLine(b)}`));
});

test("screen gate: routes built from a prefix constant count (PortalForge US0311, 2026-12-08)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "screens-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "src/ai"), { recursive: true });
  writeFileSync(join(dir, "src/ai/routes.mjs"), "const AI_PREFIX = '/api/ai';\nif (method === 'GET' && pathname === AI_PREFIX + '/models/search') {}\nif (pathname === `${AI_PREFIX}/agents`) {}\n");
  const r = serverRoutes(dir);
  const ok = (p) => r.some((x) => x.test(p));
  assert.ok(ok("/api/ai/models/search"));
  assert.ok(ok("/api/ai/agents"));
  assert.ok(ok("/api/ai"));
  assert.ok(!ok("/api/ai/nothing"));
});

test("screen gate: a sub-router mounted at a prefix answers everything under it (PortalForge US0291, 2026-12-08)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "screens-mount-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src/routes.mjs"), `
    const IMG_PREFIX = '/api/img';
    router.mount('/api/img', createImgRoutes(options));
    router.mount(IMG_PREFIX, other);
    app.use(\`/api/media\`, media);
    router.mount('/api', everything);   // too broad: must not make every call look registered
  `);
  const routes = serverRoutes(dir);
  const hit = (p) => routes.some((r) => r.test(p));
  assert.ok(hit("/api/img/capture"));
  assert.ok(hit("/api/img"));
  assert.ok(hit("/api/media/123/thumb"));
  assert.ok(!hit("/api/nothing/here"));
  assert.ok(!hit("/api/imgx/capture"));
});
