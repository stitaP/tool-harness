import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { call, dist, setup } from "./helpers.mjs";
const S = await import(dist("studio/studio.js")), { hasChromium, launchChromium } = await import(dist("util/launch.js")); let chromium; try { ({ chromium } = createRequire(import.meta.url)("playwright-core")); } catch { /* not installed */ }
const skip = !chromium || !hasChromium(chromium), shots = process.env.SH; let t, ses, tool, ctx;
before(async () => { t = await setup(); t.rt.cfg.data.model.context_window = 64000; t.rt.providerCache?.clear(); ses = t.rt.createSession({ source: "web" }); tool = t.rt.tools.get("studio"); ctx = { rt: t.rt, session: ses, cwd: t.dir ?? t.home ?? t.rt.home, progress() {} }; });
after(() => t.close());
const run = async (a) => { const r = await tool.handler(a, ctx); return typeof r === "string" ? r : r.content; }, idOf = (r) => /id ([a-z0-9-]+),/.exec(r)?.[1];
const onPage = async (id, f) => { const b = await launchChromium(chromium, { headless: true }); try { const p = await b.newPage(); await p.goto(`file://${join(S.folder(t.rt, id), "index.html")}`); await p.waitForFunction("window.__ready"); await f(p); } finally { await b.close(); } };
const pic = (id, n) => { if (shots) writeFileSync(join(shots, `st-${n}.png`), readFileSync(join(S.folder(t.rt, id), "picture.png"))); };

test("CSV is read with quotes, other separators and Windows line ends", () => {
  assert.deepEqual(S.parseCsv('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n\r\n'), [["a", "b"], ['x, "y"\nz', "2"]]); assert.deepEqual(S.parseCsv("a;b\n1,5;2"), [["a", "b"], ["1,5", "2"]]);
});
test("the tool is offered in a roomy window and stays out of a small one", async () => {
  assert.ok(t.rt.activeTools(ses.id).some((x) => x.name === "studio")); t.rt.cfg.data.model.context_window = 32000; const small = t.rt.createSession({ source: "web" }); t.rt.providerCache?.clear(); const names = t.rt.activeTools(small.id).map((x) => x.name); t.rt.cfg.data.model.context_window = 64000; t.rt.providerCache?.clear();
  assert.ok(!names.includes("studio")); assert.ok(names.includes("kanban"), "a 32K model keeps its full list"); assert.match(await t.rt.tools.get("tool_search").handler({ query: "make a dashboard from a csv file" }, { ...ctx, session: small }), /- studio /);
});
test("a page is safe, versioned and can go back", { skip, timeout: 60_000 }, async () => {
  const r = await run({ action: "create", kind: "page", spec: { title: "Trip </title><script>bad()</script>", markdown: "Hello **you**\n\n| Day | Place |\n|---|---|\n| 1 | Hampi |" } }); assert.match(r, /no problems/); const id = idOf(r), file = join(S.folder(t.rt, id), "index.html"); assert.doesNotMatch(readFileSync(file, "utf8"), /<script>bad/); pic(id, "page");
  await run({ action: "update", id, spec: { markdown: "Changed" } }); assert.match(readFileSync(file, "utf8"), /Changed/); assert.match(await run({ action: "restore", id, version: 1 }), /version 3/); assert.match(readFileSync(file, "utf8"), /Hampi/);
  const bad = await run({ action: "create", kind: "page", spec: { title: "Bad", html: '<div style="width:900px">x</div><script src="https://example.com/x.js"></script>', script: "nope()" } }); assert.match(bad, /script error/); assert.match(bad, /example\.com/); assert.match(bad, /too wide/);
  assert.throws(() => S.folder(t.rt, "../../etc"), /nothing in the studio/); assert.match(await run({ action: "export", id, path: "../out.html" }), /ERROR/); assert.match(await run({ action: "export", id, path: "out/trip.html" }), /Copied/); assert.match(await run({ action: "export", id, path: "out/trip.html" }), /already there/);
});
test("a dashboard adds up, filters, survives odd names and reads its file again", { skip, timeout: 90_000 }, async () => {
  const csv = join(ctx.cwd, "sales.csv"), rows = ["date,region,product,amount"]; const reg = ["North", "South", "<img src=x onerror=window.hacked=1>"], prod = ["Tea", "Coffee", "Juice"]; let sum = 0; for (let m = 1; m <= 12; m++) for (const [i, r] of reg.entries()) for (const [j, p] of prod.entries()) { const v = m * 100 + i * 70 + j * 230; sum += v; rows.push(`2026-${String(m).padStart(2, "0")}-15,${r},${p},"${v.toLocaleString("en")}"`); } writeFileSync(csv, rows.join("\n"));
  const spec = { title: "Shop sales", note: "Sales by month, from sales.csv", data: "sales.csv", date: "date", filters: ["region"], tiles: [{ title: "Sales", value: "sum(amount)", unit: "₹" }, { title: "Orders", value: "count()" }, { title: "Average order", value: "avg(amount)", unit: "₹" }], charts: [{ title: "Sales by month and product", type: "line", x: "month(date)", y: "sum(amount)", by: "product", unit: "₹", wide: true }, { title: "Sales by region", x: "region", y: "sum(amount)", unit: "₹" }, { title: "Orders by month", x: "month(date)", y: "sum(amount)", by: "region" }] };
  await assert.rejects(run({ action: "create", kind: "dashboard", spec: { ...spec, charts: [{ title: "x", x: "shop", y: "count()" }] } }), /no column "shop". The columns are: date, region/);
  const r = await run({ action: "create", kind: "dashboard", spec }); assert.match(r, /no problems/); const id = idOf(r); pic(id, "dash");
  const { startServer } = await import(dist("server/http.js")), srv = await startServer(t.rt, { port: 0 }), b = await launchChromium(chromium, { headless: true });
  try {
    const p = await b.newPage({ viewport: { width: 1200, height: 900 } }), errs = []; p.on("pageerror", (e) => errs.push(e.message)); await p.goto(`${srv.url}/workshop#studio/${id}`); const f = p.frameLocator("#frame"); await f.locator("#tiles b").first().waitFor();
    const short = (n) => "₹" + (n / 1000).toFixed(1).replace(/\.0$/, "") + "K"; assert.equal(await f.locator("#tiles b").first().textContent(), short(sum)); await f.locator("select").nth(1).selectOption("South"); assert.equal(await f.locator("#tiles b").nth(1).textContent(), "36"); assert.equal(await f.locator("#tiles b").nth(0).textContent(), short(12 * 3 * 650 + 12 * 210 + 12 * 690));
    await f.locator(".mark").first().hover(); assert.match(await f.locator("#tip").textContent(), /South/); if (shots) await p.screenshot({ path: join(shots, "st-dash-app.png") });
    writeFileSync(csv, `${rows.join("\n")}\n2026-12-20,South,Tea,1000`); await f.locator("#again").click(); await p.waitForTimeout(700); assert.equal(await f.locator("#tiles b").nth(1).textContent(), "37", "Refresh reads the file again and keeps the filter"); assert.equal(await p.frames()[1].evaluate("window.hacked"), undefined); assert.deepEqual(errs, []);
    await p.goto(`${srv.url}/workshop#studio`); await p.waitForSelector("#things .item"); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  } finally { await b.close(); srv.close(); }
});
test("a video says what will not fit or cannot be read, and is saved as a file with every frame", { skip, timeout: 110_000 }, async () => {
  const long = "word ".repeat(500); const bad = await run({ action: "create", kind: "video", spec: { title: "Too much", scenes: [{ type: "text", text: long, seconds: 3 }] } }); assert.match(bad, /too fast to read/); assert.match(bad, /does not fit/); await assert.rejects(run({ action: "create", kind: "video", spec: { title: "x", scenes: [{ type: "bullets" }] } }), /Scene 1: "items"/);
  const r = await run({ action: "create", kind: "video", spec: { title: "Our tea shop", look: "leaf", voice: true, scenes: [{ type: "title", heading: "Our tea shop in 2026", text: "Twelve months in one minute", seconds: 5, say: "This is our year." }, { type: "chart", heading: "Sales grew every season", data: [["Spring", 12], ["Summer", 18], ["Autumn", 26], ["Winter", 31]], unit: "K", seconds: 4 }, { type: "bullets", heading: "What helped", items: ["Longer opening hours", "A new juice menu"], seconds: 5 }] } }); assert.match(r, /no problems/); const id = idOf(r); pic(id, "video"); await onPage(id, async (p) => { const [big, small] = await p.evaluate(() => { const c = document.getElementById("film").getContext("2d"), f = c.fillText.bind(c), o = []; c.fillText = (t, ...a) => { if (/tea shop|Twelve/.test(t)) o.push(parseFloat(/([\d.]+)px/.exec(c.font)[1])); f(t, ...a); }; Film.draw(2); return o; }); assert.ok(big > small * 1.8, `title ${big}px, text ${small}px`); }); const t0 = Date.now(), f = await S.film(t.rt, id); if (shots) console.log(`# film of ${f.seconds}s took ${Date.now() - t0} ms, ${statSync(f.file).size} bytes`);
  assert.ok(statSync(f.file).size > 50_000); assert.ok(S.movie(t.rt, id)); let probe = ""; try { probe = execFileSync("ffprobe", ["-v", "error", "-count_packets", "-show_entries", "stream=codec_name,width,height,nb_read_packets", "-of", "csv=p=0", f.file], { encoding: "utf8" }); } catch { /* no ffprobe */ } if (probe && f.file.endsWith("mp4")) { assert.match(probe, new RegExp(`h264,1280,720,${Math.ceil(f.seconds * 30 - 1e-6)}`)); if (shots) execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", f.file, "-vf", "fps=1/2,scale=480:-1,tile=3x2", "-frames:v", "1", join(shots, "st-film.png")]); }
  await run({ action: "update", id, spec: { look: "night" } }); assert.equal(S.movie(t.rt, id), undefined, "a changed video needs a new file");
});
test("every game base plays, and a broken game is caught", { skip, timeout: 110_000 }, async () => {
  const one = async (base) => { const r = await run({ action: "create", kind: "game", spec: { title: `Banyan ${base}`, help: "Try it", base } }); assert.match(r, /no problems/, `${base}: ${r}`); pic(idOf(r), base); }; await Promise.all(S.BASES.slice(0, 2).map(one)); await Promise.all(S.BASES.slice(2).map(one));
  assert.match(await run({ action: "guide", kind: "game", base: "jump" }), /game\(\{/); await assert.rejects(run({ action: "create", kind: "game", spec: { title: "x", script: "alert(1)" } }), /must call game/);
  assert.match(await run({ action: "create", kind: "game", spec: { title: "Broken", script: "game({start(){},update(dt){ghost.x=1},draw(){sky('#000','#000')}})" } }), /ghost is not defined/);
});
test("an agent makes one from a chat and the user's viewer opens", { skip, timeout: 60_000 }, async () => {
  const seen = []; t.rt.on("event", (e) => { if (e.type === "open_document") seen.push(e.path); }); t.mock.script([{ tool_calls: [call("studio", { action: "create", kind: "page", spec: { title: "Notes", markdown: "One" } })] }, { content: "Done." }]); await t.rt.send(ses.id, "write notes", { source: "web" }); await t.rt.waitIdle(ses.id); assert.ok(seen.some((x) => existsSync(x) && /studio\/notes\/index.html$/.test(x)));
});
