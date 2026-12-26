import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { call, dist, setup, story } from "./helpers.mjs";
const CHROME = [process.env.TEST_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));

test("a story is talked about in chat with clickable choices, and next steps stay after a reload", { skip: !CHROME, timeout: 60_000 }, async () => {
  const { startServer } = await import(dist("server/http.js")), { chromium } = createRequire(import.meta.url)("playwright-core"), t = await setup(), srv = await startServer(t.rt, { port: 0 }), br = await chromium.launch({ executablePath: CHROME });
  try {
    const c = story(t.rt.kanban, { title: "Price page", body: "Show the prices", acceptance: ["three cookies are listed"] }), p = await br.newPage({ viewport: { width: 390, height: 800 } }); p.on("dialog", (d) => d.accept());
    t.mock.script([{ content: "[]" }, { tool_calls: [call("clarify", { question: "Show prices with tax?", choices: ["With tax", "Without tax"] })] }, { tool_calls: [call("kanban", { action: "update", id: c.key, body: "Show the prices with tax" })] }, { tool_calls: [call("next_steps", { question: "What next?", choices: ["Approve it", "Split it"] })] }, { content: "The story now says prices include tax." }, { content: "Splitting it." }]);
    await p.goto(`${srv.url}/?kb=${c.key}`); await p.click("#kbTalk"); await p.click(".card.q button:has-text('With tax')");
    await p.waitForSelector(".card.next"); assert.match(t.rt.kanban.get(c.key).body, /with tax/i);
    assert.deepEqual(await p.$$eval(".card.next button", (b) => b.map((x) => x.textContent)), ["Approve it", "Split it"]);
    assert.ok(await p.evaluate(() => { const a = [...document.querySelectorAll("#msgs .content")].pop(), n = document.querySelector(".card.next"); return !!(a.compareDocumentPosition(n) & 4); }), "the buttons come under the reply");
    await p.reload(); if (!(await p.$(".card.next"))) { await p.click("#menuBtn"); await p.click("#sessions > *"); } await p.waitForSelector(".card.next"); if (process.env.SH) await p.screenshot({ path: `${process.env.SH}/story.png` });
    if (await p.$("aside.left.open")) await p.click("[data-close=left]"); await p.click(".card.next button:has-text('Split it')"); await p.waitForSelector("text=Splitting it."); assert.equal(await p.$(".card.next"), null);
    const first = t.mock.requests.find((r) => r.tools?.length); for (const n of ["kanban", "clarify", "next_steps"]) assert.ok(first.tools.some((x) => x.function.name === n), `${n} is loaded on a small window`);
    assert.ok(t.mock.requests.some((r) => r.messages.some((m) => m.role === "user" && String(m.content).includes("three cookies are listed"))));
  } finally { await br.close(); srv.close(); await t.close(); }
});
