/**
 * site capture: pictures and videos of a built or published website, for the owner to look at.
 *
 * The target is a URL or a folder of built pages (a folder is served on 127.0.0.1 for the run). Pages come from sitemap.xml (its
 * paths, on the served origin), else from the home page's same-origin links. For every page the harness saves a full-page desktop
 * picture (1440 wide), a full-page phone picture (390 wide) and a desktop video that scrolls the page top to bottom (.webm, made by
 * the browser itself, so no ffmpeg is needed). An index.md lists them. No model is used.
 */
import { launchChromium } from "../util/launch.js";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { extname, join, resolve, normalize } from "node:path";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
    ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".gif": "image/gif",
    ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".txt": "text/plain", ".xml": "application/xml", ".webm": "video/webm", ".mp4": "video/mp4" };
/** The file a request path maps to in a built site: /about → about.html or about/index.html (static exports use both). */
export function siteFile(root, urlPath) {
    let p;
    try {
        p = decodeURIComponent(urlPath.split(/[?#]/)[0]);
    }
    catch {
        return undefined;
    }
    const base = resolve(root);
    const full = resolve(base, "." + normalize("/" + p));
    if (full !== base && !full.startsWith(base + "/"))
        return undefined; // no path traversal
    for (const c of [full, `${full}.html`, join(full, "index.html")]) {
        try {
            if (statSync(c).isFile())
                return c;
        }
        catch { /* next */ }
    }
    return undefined;
}
export async function serveFolder(root) {
    const server = createServer((req, res) => {
        const f = siteFile(root, req.url ?? "/");
        const nf = siteFile(root, "/404");
        if (!f) {
            res.writeHead(404, { "content-type": TYPES[".html"] });
            res.end(nf ? readFileSync(nf) : "not found");
            return;
        }
        res.writeHead(200, { "content-type": TYPES[extname(f).toLowerCase()] ?? "application/octet-stream" });
        res.end(readFileSync(f));
    });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    const { port } = server.address();
    return { origin: `http://127.0.0.1:${port}`, close: () => new Promise((ok) => server.close(() => ok())) };
}
/** Page paths from a sitemap.xml text (the host in it may be the future public one; only the path is kept). */
export function sitemapPaths(xml) {
    const out = [];
    for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
        try {
            const u = new URL(m[1]);
            out.push(u.pathname || "/");
        }
        catch {
            if (m[1].startsWith("/"))
                out.push(m[1]);
        }
    }
    return [...new Set(out)];
}
/** A file-name-safe name for a page path: "/" → home, "/crafts/clay" → crafts-clay. */
export function pageName(path) {
    const s = path.replace(/\.html?$/i, "").replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
    return s || "home";
}
async function findPages(origin, tab, max) {
    try {
        const r = await fetch(`${origin}/sitemap.xml`);
        if (r.ok) {
            const p = sitemapPaths(await r.text());
            if (p.length)
                return (p.includes("/") ? p : ["/", ...p]).slice(0, max);
        }
    }
    catch { /* no sitemap */ }
    await tab.goto(`${origin}/`, { waitUntil: "load" });
    const links = await tab.evaluate(`[...document.querySelectorAll("a[href]")].map(a => a.href)`);
    const paths = links.map((h) => { try {
        const u = new URL(h);
        return u.origin === new URL(origin).origin ? u.pathname : "";
    }
    catch {
        return "";
    } }).filter(Boolean);
    return [...new Set(["/", ...paths])].slice(0, max);
}
async function scrollThrough(tab) {
    const h = await tab.evaluate("document.documentElement.scrollHeight");
    for (let y = 0; y < h; y += 300) {
        await tab.mouse.wheel(0, 300);
        await tab.waitForTimeout(160);
    }
    await tab.waitForTimeout(600);
}
export async function captureSite(target, o) {
    const say = o.progress ?? (() => undefined);
    const isUrl = /^https?:\/\//i.test(target);
    if (!isUrl && !existsSync(target))
        throw new Error(`no such site folder or URL: ${target}`);
    const served = isUrl ? undefined : await serveFolder(target);
    const origin = served?.origin ?? new URL(target).origin;
    const dir = resolve(o.out);
    const vidTmp = join(dir, ".video-tmp");
    mkdirSync(dir, { recursive: true });
    const { loadPlaywright } = await import("../tools/webtest.js");
    const pw = await loadPlaywright();
    const browser = await launchChromium(pw.chromium, { headless: true });
    const shots = [];
    let video = o.video !== false;
    const timeout = o.timeoutMs ?? 30_000;
    try {
        const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const tab = await desk.newPage();
        const pages = await findPages(isUrl ? (new URL(target).pathname === "/" ? origin : target.replace(/\/$/, "")) : origin, tab, o.maxPages ?? 30);
        say(`${pages.length} page(s) at ${isUrl ? origin : `${target} (served on ${origin})`}`);
        const phone = o.phone === false ? undefined : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
        const ptab = phone ? await phone.newPage() : undefined;
        for (const [i, p] of pages.entries()) {
            const name = pageName(p);
            const url = new URL(p, origin).href;
            const s = { page: p, url, title: "" };
            say(`${i + 1}/${pages.length} ${p}`);
            try {
                await tab.goto(url, { waitUntil: "load", timeout });
                await scrollThrough(tab); // lazy images and scroll effects start before the picture
                await tab.evaluate("window.scrollTo(0, 0)");
                await tab.waitForTimeout(400);
                s.title = await tab.title();
                await tab.screenshot({ path: join(dir, `${name}-desktop.png`), fullPage: true });
                s.desktop = `${name}-desktop.png`;
                if (ptab) {
                    await ptab.goto(url, { waitUntil: "load", timeout });
                    await scrollThrough(ptab);
                    await ptab.evaluate("window.scrollTo(0, 0)");
                    await ptab.waitForTimeout(400);
                    await ptab.screenshot({ path: join(dir, `${name}-phone.png`), fullPage: true });
                    s.phone = `${name}-phone.png`;
                }
                if (video)
                    try {
                        const vc = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: vidTmp, size: { width: 1280, height: 800 } } });
                        const vt = await vc.newPage();
                        await vt.goto(url, { waitUntil: "load", timeout });
                        await vt.waitForTimeout(1200);
                        await scrollThrough(vt);
                        const v = vt.video();
                        await vc.close();
                        const raw = v ? await v.path() : undefined;
                        if (raw && existsSync(raw)) {
                            renameSync(raw, join(dir, `${name}-scroll.webm`));
                            s.video = `${name}-scroll.webm`;
                        }
                    }
                    catch (e) { // Playwright's video helper is a separate download; the pictures are still good without it
                        if (!/ffmpeg/i.test(String(e?.message)))
                            throw e;
                        video = false;
                        say("  no videos: Playwright's video helper is not installed (npx playwright install ffmpeg)");
                    }
            }
            catch (e) {
                s.error = String(e?.message ?? e).split("\n")[0];
                say(`  failed: ${s.error}`);
            }
            shots.push(s);
        }
    }
    finally {
        await browser.close().catch(() => undefined);
        await served?.close();
        rmSync(vidTmp, { recursive: true, force: true });
    }
    const index = [`# Site capture`, "", `Site: ${isUrl ? target : resolve(target)}  `, `Taken: ${new Date().toISOString()}`, "",
        "| Page | Title | Desktop | Phone | Video |", "| --- | --- | --- | --- | --- |",
        ...shots.map((s) => `| ${s.page} | ${s.title.replace(/\|/g, "/")} | ${s.desktop ?? "—"} | ${s.phone ?? "—"} | ${s.video ?? (s.error ? `failed: ${s.error}` : "—")} |`), ""].join("\n");
    writeFileSync(join(dir, "index.md"), index);
    return { origin, dir, shots, index: join(dir, "index.md") };
}
/** Files a capture folder holds (for listing after a run). */
export function captureFiles(dir) { try {
    return readdirSync(dir).filter((f) => /\.(png|webm)$/.test(f)).sort();
}
catch {
    return [];
} }
