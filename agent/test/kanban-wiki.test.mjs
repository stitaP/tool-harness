import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dist } from "./helpers.mjs";

test("capability wiki: a page is written from the code, checked against its exports, and hidden once the source changes", async () => {
  const W = await import(dist("kanban/wiki.js"));
  const d = mkdtempSync(join(tmpdir(), "wiki-")); mkdirSync(join(d, "proj/src"), { recursive: true });
  const idx = join(d, "capabilities.json");
  writeFileSync(join(d, "proj/src/upi.ts"), "export function buildUpiUri(o) { return 'upi://pay?' }\nexport const CURRENCY = 'INR';\n");
  const cap = { id: "module:proj/src/upi.ts", kind: "module", name: "upi", summary: "UPI links", keywords: [], source: "src/upi.ts", project: join(d, "proj") };
  let calls = 0;
  const chat = async (_s, user) => { calls++; return /previous page named/.test(user)
    ? "## WHAT\nBuilds UPI links.\n## USE\n```js\nbuildUpiUri({ pa: 'a@b' })\n```\n## ADAPT\nChange the VPA.\n## CHECK\nnode --test\n## GOTCHAS\nNone known"
    : "## WHAT\nBuilds UPI links.\n## USE\n```js\nmakeQr(buildUpiUri({ pa: 'a@b' }))\n```\n## ADAPT\nx\n## CHECK\ny\n## GOTCHAS\nz"; };
  const out = await W.buildPage(chat, idx, cap);
  assert.ok(out); assert.equal(calls, 2);                  // first page invented makeQr → rewritten
  assert.match(W.readPage(idx, cap), /buildUpiUri/);
  assert.match(W.wikiBlock(idx, [cap]), /CAPABILITY WIKI/);
  writeFileSync(join(d, "proj/src/upi.ts"), "export function buildUpiUri(o, extra) { return 'upi://pay?x' }\n");
  assert.equal(W.readPage(idx, cap), null);                // source changed → stale page not shown
});
