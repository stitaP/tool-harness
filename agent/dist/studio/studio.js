/** The studio: pages, dashboards, videos and games made from a short description (a "spec"). Every change keeps the version before it. */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join } from "node:path";
import { MIME, viewBlocked } from "../runtime/documents.js";
import { markdownToHtml } from "../tools/convert.js";
import { resourcePath } from "../util/resources.js";
import { launchChromium } from "../util/launch.js";
export const KINDS = ["page", "dashboard", "video", "game"];
export const BASES = ["jump", "shoot", "catch", "match"];
const part = (f) => readFileSync(resourcePath("templates", "studio", f), "utf8");
const inScript = (js) => js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
const asJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const home = (rt) => join(rt.home, "studio");
export function folder(rt, id) { if (!/^[a-z0-9][a-z0-9-]{0,70}$/.test(id) || !existsSync(join(home(rt), id, "item.json")))
    throw new Error(`There is nothing in the studio called "${id}"`); return join(home(rt), id); }
export const item = (rt, id) => JSON.parse(readFileSync(join(folder(rt, id), "item.json"), "utf8"));
export const spec = (rt, id, version) => JSON.parse(readFileSync(join(folder(rt, id), `v${version ?? item(rt, id).version}.json`), "utf8"));
export function items(rt) { return existsSync(home(rt)) ? readdirSync(home(rt)).flatMap((d) => { try {
    return [item(rt, d)];
}
catch {
    return [];
} }).sort((a, b) => b.changed - a.changed) : []; }
// ── data for dashboards ──
export function parseCsv(src) {
    const out = [];
    let row = [], cell = "", quoted = false;
    const s = src.replace(/^\uFEFF/, ""), first = s.split("\n", 1)[0], sep = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (quoted) {
            if (ch === '"') {
                if (s[i + 1] === '"') {
                    cell += '"';
                    i++;
                }
                else
                    quoted = false;
            }
            else
                cell += ch;
        }
        else if (ch === '"' && !cell)
            quoted = true;
        else if (ch === sep) {
            row.push(cell);
            cell = "";
        }
        else if (ch === "\n") {
            row.push(cell.replace(/\r$/, ""));
            out.push(row);
            row = [];
            cell = "";
        }
        else
            cell += ch;
    }
    if (cell || row.length) {
        row.push(cell.replace(/\r$/, ""));
        out.push(row);
    }
    return out.filter((r) => r.some((x) => x.trim()));
}
export function readData(rt, src) {
    let rows;
    if (Array.isArray(src))
        rows = src;
    else {
        const f = String(src ?? "");
        if (!f)
            throw new Error('A dashboard needs "data": the path of a CSV or JSON file, or a list of rows');
        const why = viewBlocked(rt, f);
        if (why)
            throw new Error(why);
        if (!existsSync(f))
            throw new Error(`The data file is not there: ${f}`);
        if (statSync(f).size > 20e6)
            throw new Error("The data file is larger than 20 MB. Make a smaller summary of it first");
        const text = readFileSync(f, "utf8");
        if (/\.json$/i.test(f)) {
            const j = JSON.parse(text);
            rows = Array.isArray(j) ? j : Object.values(j ?? {}).find(Array.isArray);
            if (!rows)
                throw new Error("The JSON file has no list of rows");
        }
        else if (/\.jsonl$/i.test(f))
            rows = text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
        else if (/\.(csv|tsv|txt)$/i.test(f)) {
            const [head, ...rest] = parseCsv(text);
            if (!head)
                throw new Error("The data file is empty");
            const names = head.map((h, i) => h.trim() || `column ${i + 1}`);
            rows = rest.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? ""])));
        }
        else
            throw new Error("Use a .csv, .tsv, .json or .jsonl file");
    }
    if (rows.length > 50_000)
        throw new Error(`${rows.length} rows are too many. Make a summary of at most 50000 rows first`);
    if (rows.some((r) => !r || typeof r !== "object" || Array.isArray(r)))
        throw new Error('Every row must be an object, such as {"month": "2026-01", "sales": 120}');
    const columns = [...new Set(rows.slice(0, 200).flatMap((r) => Object.keys(r)))];
    return { columns, rows, read: Date.now() };
}
// ── checks before anything is saved: messages a small model can act on ──
const need = (ok, why) => { if (!ok)
    throw new Error(why); };
function validate(rt, kind, s) {
    if (kind === "page")
        return need(String(s.markdown ?? s.html ?? "").trim(), 'A page needs "markdown" or "html"');
    if (kind === "game") {
        need(s.script || BASES.includes(s.base), `A game needs "base" (${BASES.join(", ")}) or its own "script"`);
        need(!s.script || /\bgame\s*\(/.test(s.script), 'The script must call game({ start, update, draw }). Use action=guide, kind=game to see how');
        s.controls ??= s.script ? ["left", "right", "action"] : { jump: ["action"], shoot: ["left", "action", "right"], catch: ["left", "right"], match: [] }[s.base];
        need(Array.isArray(s.controls) && s.controls.every((c) => ["left", "right", "up", "down", "action"].includes(c)), "controls may be left, right, up, down and action");
        return;
    }
    if (kind === "video") {
        need(Array.isArray(s.scenes) && s.scenes.length, 'A video needs "scenes"');
        need(s.scenes.length <= 60, "At most 60 scenes");
        s.scenes.forEach((c, i) => {
            const at = `Scene ${i + 1}`;
            c.type ??= "text";
            need(["title", "text", "bullets", "quote", "number", "image", "chart"].includes(c.type), `${at}: type must be title, text, bullets, quote, number, image or chart`);
            if (c.type === "bullets")
                need(Array.isArray(c.items) && c.items.length && c.items.length <= 5 && c.items.every((x) => typeof x === "string"), `${at}: "items" must be 1 to 5 short lines`);
            if (c.type === "chart")
                need(Array.isArray(c.data) && c.data.length && c.data.length <= 8 && c.data.every((d) => Array.isArray(d) && Number.isFinite(d[1]) && d[1] >= 0), `${at}: "data" must be 1 to 8 pairs, such as [["Jan", 12], ["Feb", 18]]`);
            if (c.type === "number")
                need(Number.isFinite(Number(c.value)), `${at}: "value" must be a number`);
            if (c.type === "image")
                need(c.image, `${at}: "image" must be the path of a picture`);
            if (["text", "quote"].includes(c.type))
                need(c.text || c.heading, `${at}: write the "text"`);
            const words = [c.heading, c.text, ...(c.items ?? [])].join(" ").split(/\s+/).filter(Boolean).length;
            c.seconds = Math.max(2, Math.min(30, Number(c.seconds) || Math.ceil(words / 2.6 + 2)));
        });
        need(s.scenes.reduce((n, c) => n + c.seconds, 0) <= 300, "Keep the video under 5 minutes");
        [s.width, s.height] = s.size === "tall" ? [720, 1280] : s.size === "square" ? [1080, 1080] : [1280, 720];
        return;
    }
    const d = readData(rt, s.data), known = (c, at) => need(d.columns.includes(String(c)), `${at}: there is no column "${c}". The columns are: ${d.columns.join(", ")}`);
    const val = (v, at) => { const m = /^(sum|avg|min|max|count|distinct)\((.*)\)$/.exec(String(v ?? "").trim()); need(m, `${at}: write a value like sum(sales), avg(price) or count()`); if (m[2].trim())
        known(m[2].trim(), at);
    else
        need(m[1] === "count", `${at}: ${m[1]}() needs a column`); };
    need(s.tiles?.length || s.charts?.length, 'A dashboard needs "tiles" or "charts"');
    need(Array.isArray(s.tiles ?? []) && Array.isArray(s.charts ?? []), '"tiles" and "charts" are lists');
    if (s.date)
        known(s.date, "date");
    for (const f of s.filters ?? [])
        known(f, "filters");
    for (const t of s.tiles ?? [])
        val(t.value, `Tile "${t.title}"`);
    for (const c of s.charts ?? []) {
        const at = `Chart "${c.title}"`;
        need(["bar", "line", "table"].includes(c.type ??= "bar"), `${at}: type must be bar, line or table`);
        if (c.type === "table") {
            for (const x of c.columns ?? [])
                known(x, at);
            continue;
        }
        need(c.x, `${at}: "x" is missing`);
        known(/^(day|week|month|year)\((.*)\)$/.exec(String(c.x))?.[2].trim() ?? c.x, at);
        val(c.y, at);
        if (c.by)
            known(c.by, at);
    }
}
// ── one self-contained page for each thing ──
function build(rt, id, kind, s) {
    const dir = join(home(rt), id), page = (css, body) => `<!doctype html>\n<html lang="${esc(s.lang ?? "en")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.title)}</title><style>${part("base.css")}${css}</style></head><body>${body}</body></html>\n`, js = (...x) => x.map((y) => `<script>${inScript(y)}</script>`).join("");
    let html;
    if (kind === "page") {
        const whole = /^\s*(<!doctype|<html)/i.test(s.html ?? "");
        if (whole)
            html = s.html;
        else {
            const inner = s.html ?? /<body[^>]*>([\s\S]*)<\/body>/i.exec(markdownToHtml(String(s.markdown), s.title))?.[1] ?? markdownToHtml(String(s.markdown), s.title);
            html = page(part("page.css") + String(s.css ?? "").replace(/<\/style/gi, ""), `<main>${/<h1/i.test(inner) ? "" : `<h1>${esc(s.title)}</h1>`}${inner}</main>${s.script ? js(s.script) : ""}`);
        }
    }
    else if (kind === "dashboard") {
        const data = readData(rt, s.data);
        writeFileSync(join(dir, "data.js"), `window.DATA=${asJson(data)};`);
        html = page(part("dashboard.css"), `<main><header><div><h1>${esc(s.title)}</h1>${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}</div><span class="note" id="read"></span></header><div class="bar" id="filters"></div><div class="tiles" id="tiles"></div><div class="charts" id="charts"></div></main><script>window.SPEC=${asJson({ ...s, data: undefined })};window.DATA=${asJson(data)};</script>${js(part("dashboard.js"))}`);
    }
    else if (kind === "game")
        html = page(part("game.css"), `<div id="box"><canvas id="screen" role="img" aria-label="${esc(s.title)}"></canvas><div id="over"><h1></h1><p></p><button type="button">Play</button></div></div><div id="pad"></div><button type="button" id="mute">Sound is on</button><script>window.SPEC=${asJson({ ...s, script: undefined })};</script>${js(part("game.js"), s.script ?? part(`games/${s.base}.js`))}`);
    else {
        const scenes = s.scenes.map((c, i) => { if (!c.image)
            return c; const f = String(c.image), why = viewBlocked(rt, f), type = MIME[extname(f).toLowerCase()]; if (why)
            throw new Error(why); need(existsSync(f), `Scene ${i + 1}: the picture is not there: ${f}`); need(type?.startsWith("image/") && statSync(f).size < 12e6, `Scene ${i + 1}: use a PNG, JPEG, WebP or SVG picture under 12 MB`); return { ...c, image: `data:${type};base64,${readFileSync(f).toString("base64")}` }; });
        html = page("body{min-height:100vh;display:grid;place-content:center;padding:1rem;gap:.7rem}#film{display:block;max-width:min(94vw,72rem);max-height:80vh;border-radius:.7rem}.bar{display:flex;gap:.7rem;align-items:center}#seek{flex:1;min-width:0}button{font:inherit;font-weight:700;min-height:44px;min-width:5.5rem;border:0;border-radius:.6rem;background:var(--accent);color:var(--on);cursor:pointer}", `<canvas id="film" role="img" aria-label="${esc(s.title)}"></canvas><div class="bar"><button type="button" id="play">Play</button><input id="seek" type="range" min="0" step="0.05" value="0" aria-label="Position"><span id="clock"></span></div><script>window.SPEC=${asJson({ ...s, captions: s.captions ?? !!s.voice, scenes })};</script>${js(part("video.js"))}`);
    }
    writeFileSync(join(dir, "index.html"), html);
}
export function save(rt, kind, s, o = {}) {
    need(KINDS.includes(kind), `kind must be ${KINDS.join(", ")}`);
    need(String(s?.title ?? "").trim(), 'Give it a "title"');
    validate(rt, kind, s);
    let id = o.id, old;
    if (id)
        old = item(rt, id);
    else {
        const base = String(s.title).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || kind;
        id = base;
        for (let n = 2; existsSync(join(home(rt), id)); n++)
            id = `${base}-${n}`;
    }
    const dir = join(home(rt), id);
    mkdirSync(dir, { recursive: true });
    build(rt, id, kind, s);
    const it = { id, kind, title: String(s.title), version: (old?.version ?? 0) + 1, made: old?.made ?? Date.now(), changed: Date.now(), session: old?.session ?? o.session };
    writeFileSync(join(dir, `v${it.version}.json`), JSON.stringify(s));
    writeFileSync(join(dir, "item.json"), JSON.stringify(it));
    return it;
}
/** Going back is a new version too, so nothing is ever lost. */
export const restore = (rt, id, version) => { need(Number.isInteger(version) && existsSync(join(folder(rt, id), `v${version}.json`)), `There is no version ${version}`); return save(rt, item(rt, id).kind, spec(rt, id, version), { id }); };
/** A dashboard's Refresh button asks for data.js: read the source again. A source that is gone keeps the last good numbers. */
export function refresh(rt, dir) { if (join(home(rt), dir.split("/").pop() ?? "") !== dir || !existsSync(join(dir, "item.json")))
    return; try {
    const id = dir.split("/").pop();
    if (item(rt, id).kind === "dashboard")
        writeFileSync(join(dir, "data.js"), `window.DATA=${asJson(readData(rt, spec(rt, id).data))};`);
}
catch { /* keep the last numbers */ } }
// ── looking at it in a real browser ──
async function withPage(rt, id, size, f) {
    let chromium;
    try {
        ({ chromium } = createRequire(import.meta.url)("playwright-core"));
    }
    catch {
        throw new Error("No browser is set up. Run: harness browser setup");
    }
    const b = await launchChromium(chromium, { headless: true });
    try {
        const ctx = await b.newContext({ viewport: size }), p = await ctx.newPage(), errors = [];
        p.on("pageerror", (e) => errors.push(`script error: ${e.message}`));
        await ctx.route("**/*", (r) => { const u = r.request().url(); if (u === "http://studio.invalid/")
            return r.fulfill({ contentType: "text/html; charset=utf-8", body: readFileSync(join(folder(rt, id), "index.html")) }); errors.push(`it loads ${u.slice(0, 100)}, which will not work everywhere. Put it inside the page`); return r.abort(); });
        await p.goto("http://studio.invalid/", { waitUntil: "load", timeout: 30_000 });
        return await f(p, errors);
    }
    finally {
        await b.close();
    }
}
const SIDE = `(()=>{const w=document.documentElement;return w.scrollWidth-w.clientWidth})()`;
/** Open it as a person would, and say what is wrong. An empty list means it passed. */
export async function check(rt, id) {
    const kind = item(rt, id).kind, shot = join(folder(rt, id), "picture.png");
    return withPage(rt, id, { width: 1280, height: 800 }, async (p, errors) => {
        const out = [];
        if (kind !== "page" && !(await p.waitForFunction("window.__ready===true", undefined, { timeout: 8000 }).then(() => true, () => false)))
            return [...errors, "it did not start"];
        if (kind === "game") {
            const picture = () => p.evaluate(`document.getElementById("screen").toDataURL("image/jpeg",.4)`), before = await picture();
            await p.evaluate("Kit.begin()");
            const f0 = await p.evaluate("Kit.frames"), t0 = Date.now();
            let seen = 0, last = before;
            for (const k of ["ArrowRight", "Space", "ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "Space"]) {
                await p.keyboard.down(k);
                await p.waitForTimeout(320);
                await p.keyboard.up(k);
                const now = await picture();
                if (now !== last)
                    seen++;
                last = now;
                if ((await p.evaluate("Kit.state")) !== "playing")
                    await p.evaluate("Kit.begin()");
                if (seen === 2)
                    await p.screenshot({ path: shot });
            }
            const fps = (await p.evaluate("Kit.frames") - f0) / ((Date.now() - t0) / 1000);
            if (!seen)
                out.push("nothing moves on the screen, whatever key is pressed");
            if (fps < 25)
                out.push(`it is slow: about ${Math.round(fps)} pictures a second`);
            const blank = await p.evaluate(`(()=>{const d=c.getImageData(0,0,W,H).data;const a=new Set();for(let i=0;i<d.length;i+=4001*4)a.add(d[i]+","+d[i+1]+","+d[i+2]);return a.size<2})()`);
            if (blank)
                out.push("the screen is one flat colour: draw() draws nothing");
        }
        else {
            if (kind === "video")
                out.push(...await p.evaluate("Film.problems()"));
            if (kind === "dashboard") {
                const none = await p.locator(".none").allTextContents();
                if (none.includes("No data for this choice."))
                    out.push("a chart has no data");
            }
            if (kind === "page" && !(await p.evaluate("document.body.innerText.trim().length||document.querySelector('canvas,svg,img,video')?1:0")))
                out.push("the page is empty");
            await p.screenshot({ path: shot });
        }
        await p.setViewportSize({ width: 390, height: 780 });
        await p.waitForTimeout(250);
        const side = Number(await p.evaluate(SIDE));
        if (side > 1)
            out.push(`on a phone it is ${side} pixels too wide`);
        return [...new Set([...errors, ...out])];
    });
}
// ── video files ──
const run = (cmd, args) => new Promise((ok) => { const p = spawn(cmd, args, { stdio: "ignore" }); p.on("error", () => ok(false)); p.on("close", (c) => ok(c === 0)); });
const RATE = 22050;
/** The sound samples of a 16-bit mono WAV file. */
export function samples(wav) { for (let i = 12; i + 8 <= wav.length;) {
    const n = wav.readUInt32LE(i + 4);
    if (wav.toString("latin1", i, i + 4) === "data")
        return wav.subarray(i + 8, Math.min(wav.length, i + 8 + n));
    i += 8 + n + (n % 2);
} return Buffer.alloc(0); }
async function speak(dir, s) {
    const said = [];
    for (const [i, c] of s.scenes.entries()) {
        const f = join(dir, `say-${i}.wav`), t = join(dir, `say-${i}.txt`);
        said.push(Buffer.alloc(0));
        if (!c.say)
            continue;
        writeFileSync(t, String(c.say));
        if (!(await run("say", ["-f", t, `--data-format=LEI16@${RATE}`, "-o", f]) || await run("espeak-ng", ["-f", t, "-w", f])) || !existsSync(f))
            return null;
        said[i] = samples(readFileSync(f));
        c.spoken = said[i].length / 2 / RATE;
        c.seconds = Math.max(c.seconds, Math.ceil((c.spoken + 1) * 10) / 10);
    }
    const all = Buffer.alloc(Math.ceil(s.scenes.reduce((n, c) => n + c.seconds, 0) * RATE) * 2);
    let at = 0.45;
    s.scenes.forEach((c, i) => { said[i].copy(all, Math.round(at * RATE) * 2); at += c.seconds; });
    const h = Buffer.alloc(44);
    h.write("RIFF", 0);
    h.writeUInt32LE(36 + all.length, 4);
    h.write("WAVEfmt ", 8);
    h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20);
    h.writeUInt16LE(1, 22);
    h.writeUInt32LE(RATE, 24);
    h.writeUInt32LE(RATE * 2, 28);
    h.writeUInt16LE(2, 32);
    h.writeUInt16LE(16, 34);
    h.write("data", 36);
    h.writeUInt32LE(all.length, 40);
    const f = join(dir, "voice.wav");
    writeFileSync(f, Buffer.concat([h, all]));
    return f;
}
/** The saved video of the version shown now; one from before a change does not count. */
export const movie = (rt, id) => ["film.mp4", "film.webm"].find((f) => { const p = join(folder(rt, id), f); return existsSync(p) && statSync(p).mtimeMs >= item(rt, id).changed; });
const busy = new Set();
/** Save a video as a file: every frame drawn in the browser and joined by ffmpeg. Without ffmpeg the browser records it as it plays, without a voice. */
export async function film(rt, id, progress = () => undefined) {
    const it = item(rt, id), dir = folder(rt, id);
    need(it.kind === "video", "Only a video can be saved as a video file");
    need(!busy.has(id), "This video is being made already");
    busy.add(id);
    try {
        const s = spec(rt, id);
        let note = "", voice = null;
        if (s.voice && s.scenes.some((c) => c.say)) {
            voice = await speak(dir, s);
            if (voice)
                build(rt, id, "video", s);
            else
                note = "This computer has no voice (macOS has one; on Linux install espeak-ng), so the words are shown as captions.";
        }
        return await withPage(rt, id, { width: 1280, height: 800 }, async (p) => {
            await p.waitForFunction("window.__ready===true", undefined, { timeout: 15_000 });
            const seconds = await p.evaluate("Film.length"), fps = 30, total = Math.ceil(seconds * fps - 1e-6);
            if (await run("ffmpeg", ["-version"])) {
                const file = join(dir, "film.mp4"), ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(fps), "-i", "-", ...(voice ? ["-i", voice, "-c:a", "aac", "-b:a", "128k"] : []), "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file], { stdio: ["pipe", "ignore", "pipe"] });
                let err = "";
                ff.stderr.on("data", (d) => { err += d; });
                ff.stdin.on("error", () => undefined);
                const done = new Promise((ok) => { ff.on("error", () => ok(1)); ff.on("close", ok); });
                for (let i = 0; i < total && ff.exitCode === null; i += 15) {
                    for (const b of await p.evaluate(`Film.frames(${i},15,${fps})`))
                        if (!ff.stdin.write(Buffer.from(b, "base64")))
                            await Promise.race([new Promise((r) => ff.stdin.once("drain", r)), done]);
                    if (i % 150 === 0)
                        progress(`video ${Math.round(i / total * 100)}%`);
                }
                ff.stdin.end();
                need(await done === 0, `The video could not be saved: ${err.trim().slice(0, 200) || "ffmpeg stopped"}`);
                return { file, seconds, note };
            }
            progress(`recording for ${Math.ceil(seconds)} seconds`);
            const b64 = await p.evaluate(`(async()=>{const cv=document.getElementById("film"),r=new MediaRecorder(cv.captureStream(30),{mimeType:"video/webm",videoBitsPerSecond:6e6}),parts=[];r.ondataavailable=e=>parts.push(e.data);const end=new Promise(o=>r.onstop=o);r.start();const t0=performance.now();await new Promise(o=>{const f=()=>{const t=(performance.now()-t0)/1000;Film.draw(t);t<Film.length?requestAnimationFrame(f):o()};f()});r.stop();await end;const u=new Uint8Array(await new Blob(parts).arrayBuffer());let s="";for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)})()`);
            const file = join(dir, "film.webm");
            writeFileSync(file, Buffer.from(b64, "base64"));
            return { file, seconds, note: "Saved as WebM without sound, because ffmpeg is not installed. Install ffmpeg for MP4 with a voice." };
        });
    }
    finally {
        busy.delete(id);
    }
}
