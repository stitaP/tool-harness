import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { test } from "node:test";
import { call, dist, setup } from "./helpers.mjs";
const { hasChromium, launchChromium } = await import(dist("util/launch.js")); let chromium; try { ({ chromium } = createRequire(import.meta.url)("playwright-core")); } catch { /* not installed */ }

test("the panel shows the agent's own page; a person clicks and types in it, and the agent sees the result", { skip: !chromium || !hasChromium(chromium), timeout: 60_000 }, async () => {
  const site = createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(`<title>Shop</title><body style="margin:0"><input id=a style="position:absolute;left:20px;top:20px;width:300px;height:40px"><button style="position:absolute;left:20px;top:100px;width:200px;height:50px" onclick="document.title='Hello '+a.value">Greet</button>`); }); await new Promise((r) => site.listen(0, "127.0.0.1", r));
  const t = await setup('browser:\n  mode: "launch"\n  headless: true\n'), { startServer } = await import(dist("server/http.js")), srv = await startServer(t.rt, { port: 0 }), br = await launchChromium(chromium, { headless: true }), at = `http://127.0.0.1:${site.address().port}/`;
  try {
    t.rt.cfg.data.model.context_window = 64000; const s = t.rt.createSession({ source: "web", title: "Agent's chat" }); t.mock.script([{ tool_calls: [call("browser_navigate", { url: at })] }, { content: "Opened." }]); await t.rt.send(s.id, "open the shop", { source: "web" }); await t.rt.waitIdle(s.id);
    const p = await br.newPage({ viewport: { width: 390, height: 800 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.goto(`${srv.url}/workshop#browser`); await p.waitForFunction(() => document.getElementById("view").naturalWidth > 0);
    assert.match(await p.$eval("#who", (e) => e.selectedOptions[0].textContent), /Agent's chat/); assert.equal(await p.inputValue("#addr"), at);
    const click = async (x, y) => { const r = await p.$eval("#view", (e) => { const b = e.getBoundingClientRect(); return { w: b.width, n: e.naturalWidth }; }); await p.click("#view", { position: { x: x * r.w / r.n, y: y * r.w / r.n } }); };
    await click(100, 40); await p.keyboard.type("Asha", { delay: 30 }); await p.waitForTimeout(500); await click(100, 125); await p.waitForTimeout(900);
    const { browserView, browserAct } = await import(dist("tools/browser.js")), v = await browserView(s.id); assert.equal(v.title, "Hello Asha"); assert.equal((await browserView(s.id, v.id)).image, undefined, "an unchanged page sends no picture");
    await assert.rejects(browserAct(t.rt, s.id, { action: "goto", url: "file:///etc/passwd" }), /Only web addresses/); await assert.rejects(browserAct(t.rt, s.id, { action: "key", key: "Launch" }), /not supported/);
    t.rt.cfg.data.web.egress_allowlist = ["example.com"]; await assert.rejects(browserAct(t.rt, s.id, { action: "goto", url: "192.0.2.7" }));
    if (process.env.SH) await p.screenshot({ path: `${process.env.SH}/panel.png` }); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0); assert.deepEqual(errs, []);
    if (process.env.SH) { await p.setViewportSize({ width: 1200, height: 800 }); await p.route("**/api/workshop/cloud**", (r) => r.fulfill({ json: /repos/.test(r.request().url()) ? { repos: ["me/shop"] } : { repo: "me/shop", ready: true, open: "https://codespaces.new/me/shop", sessions: [{ number: 1, title: "Add a price list", state: "working", url: "https://github.com/", run: "https://github.com/" }, { number: 2, title: "Fix the menu on phones", state: "ready", url: "https://github.com/", pull: "https://github.com/", run: "https://github.com/" }] } })); await p.click("[data-t=cloud]"); await p.fill("#repo", "me/shop"); await p.click("#load"); await p.waitForSelector(".item"); await p.screenshot({ path: `${process.env.SH}/cloud.png` }); }
  } finally { await br.close(); srv.close(); await t.close(); site.close(); }
});
