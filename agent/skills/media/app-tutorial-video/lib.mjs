// Tutorial recorder (the harness's app-tutorial-video skill; first built for the cookie company, then DineFlow): drives the real app with genuine clicks and typing (Playwright), draws a visible cursor,
// click rings and step captions in the page, records it with Chrome's screencast, and adds narration (macOS `say`).
// Long waits (the model thinking) can be sped up with h.ff(); the video shows a "sped up" badge there.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

// playwright-core comes from the harness install (HARNESS_AGENT_DIR overrides where that is)
const require = createRequire(join(process.env.HARNESS_AGENT_DIR ?? join(process.env.HOME, "Documents/GitHub/tool-harness/agent"), "package.json"));
const { chromium } = require("playwright-core");
const VOICE = process.env.VOICE ?? "Rishi", RATE = process.env.RATE ?? "170";
// VERTICAL=1 records 9:16 reels (1080x1920): the team app full-screen at phone size, the console in a tall window that keeps its menu
export const VERTICAL = process.env.VERTICAL === "1";
// tut.phone: the screen is a phone app (full-screen at phone size in vertical videos); otherwise a tall desktop window
const sizeOf = (tut) => !VERTICAL ? { W: 1600, H: 900, DSF: 1.2 } : tut.phone ? { W: 432, H: 768, DSF: 2.5 } : { W: 600, H: 1067, DSF: 1.8 };
const dur = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OVERLAY = `(() => {
  if (window.__tut) return;
  const css = document.createElement("style");
  css.textContent = \`
  #tut-cursor{position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transition:transform .75s cubic-bezier(.25,.8,.25,1);transform:translate(800px,450px)}
  #tut-ring{position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #e8590c;border-radius:10px;box-shadow:0 0 0 6px rgba(232,89,12,.18);opacity:0;transition:all .35s ease}
  .tut-ripple{position:fixed;z-index:2147483646;pointer-events:none;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;background:rgba(232,89,12,.55);animation:tutr .6s ease-out forwards}
  @keyframes tutr{to{transform:scale(4.5);opacity:0}}
  #tut-cap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483645;pointer-events:none;background:rgba(32,22,14,.92);color:#fff;font:600 19px/1.3 Inter,system-ui,sans-serif;padding:11px 22px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.25);max-width:1200px;text-align:center;transition:opacity .3s}
  #tut-cap b{color:#ffb37a}#tut-cap .n{color:#c9b8a8;font-weight:500;margin-right:10px}
  #tut-ff{position:fixed;right:24px;top:20px;z-index:2147483645;pointer-events:none;background:#e8590c;color:#fff;font:700 16px Inter,system-ui;padding:7px 14px;border-radius:99px;display:none}
  #tut-title{position:fixed;inset:0;z-index:2147483640;display:none;flex-direction:column;justify-content:center;padding:0 140px;background:radial-gradient(1200px 700px at 100% 0%,#f6e3cf 0,transparent 60%),#fbf7f1;color:#2a1d14;font-family:Inter,"Helvetica Neue",Arial,sans-serif}
  #tut-title .k{font:700 18px Inter;letter-spacing:.12em;text-transform:uppercase;color:#2d6a3e}#tut-title h1{font:700 78px/1.03 "Space Grotesk","Helvetica Neue",Arial,sans-serif;margin:16px 0 20px;max-width:1150px}
  #tut-title p{font:400 28px/1.4 Inter;color:#7a6656;max-width:1100px;margin:0}#tut-title .brand{font:700 22px Inter;color:#c2410c;margin-bottom:6px}
  #tut-title ul{margin:28px 0 0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:10px;max-width:1200px}#tut-title li{background:#fff;border:1px solid #eadfd3;border-radius:99px;padding:8px 16px;font:500 18px Inter}
  html.tut-v #tut-cap{max-width:calc(100vw - 28px);bottom:26px;font-size:16px;padding:9px 16px}html.tut-v.tut-phone #tut-cap{bottom:74px;font-size:15px;padding:9px 14px;border-radius:10px}
  html.tut-v #tut-title{padding:0 40px}html.tut-v.tut-phone #tut-title{padding:0 26px}
  html.tut-v #tut-title h1{font-size:46px}html.tut-v #tut-title p{font-size:20px}html.tut-v #tut-title li{font-size:15px}html.tut-v.tut-phone #tut-title h1{font-size:36px;margin:10px 0 12px}
  html.tut-v.tut-phone #tut-title p{font-size:17px}html.tut-v.tut-phone #tut-title .brand{font-size:14px}html.tut-v.tut-phone #tut-title .k{font-size:12px}
  html.tut-v.tut-phone #tut-title ul{margin-top:18px;gap:7px}html.tut-v.tut-phone #tut-title li{font-size:13px;padding:6px 11px}
  html.tut-v:not(.tut-phone) .app{grid-template-columns:150px minmax(0,1fr)!important}html.tut-v:not(.tut-phone) .nav{display:flex!important;padding:12px 6px;font-size:13px}html.tut-v:not(.tut-phone) table{font-size:12px}html.tut-v:not(.tut-phone) td,html.tut-v:not(.tut-phone) th{padding:6px 5px}html.tut-v:not(.tut-phone) .card{padding:14px 12px}
  html.tut-v.tut-phone #tut-ff{font-size:12px;right:12px;top:12px}
  \`;
  document.documentElement.appendChild(css);
  const mk = (id, html) => { const e = document.createElement("div"); e.id = id; e.innerHTML = html || ""; document.documentElement.appendChild(e); return e; };
  mk("tut-cursor", '<svg width="28" height="28" viewBox="0 0 28 28"><path d="M4 2 L4 22 L9.5 17 L13 25.5 L16.5 24 L13 15.8 L20.5 15.8 Z" fill="#111" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>');
  mk("tut-ring"); mk("tut-ff", "⏩ sped up"); const cap = mk("tut-cap"); cap.style.opacity = 0; mk("tut-title");
  window.__tut = {
    move(x, y) { document.getElementById("tut-cursor").style.transform = "translate(" + (x - 4) + "px," + (y - 2) + "px)"; },
    ring(r) { const e = document.getElementById("tut-ring"); if (!r) { e.style.opacity = 0; return; } Object.assign(e.style, { left: (r.x - 6) + "px", top: (r.y - 6) + "px", width: (r.w + 12) + "px", height: (r.h + 12) + "px", opacity: 1 }); },
    ripple(x, y) { const e = document.createElement("div"); e.className = "tut-ripple"; e.style.left = x + "px"; e.style.top = y + "px"; document.documentElement.appendChild(e); setTimeout(() => e.remove(), 700); },
    cap(n, html) { const e = document.getElementById("tut-cap"); if (!html) { e.style.opacity = 0; return; } e.innerHTML = (n ? '<span class="n">' + n + '</span>' : "") + html; e.style.opacity = 1; },
    ff(on) { document.getElementById("tut-ff").style.display = on ? "block" : "none"; },
    title(html) { const e = document.getElementById("tut-title"); if (!html) { e.style.display = "none"; return; } e.innerHTML = html; e.style.display = "flex"; },
  };
})();`;

export async function record(tut, outDir) {
  const dir = join(outDir, "work", `${tut.id}-${Date.now()}`); mkdirSync(join(dir, "f"), { recursive: true });   // a new folder per take
  // 1. narration
  tut.steps.forEach((s, i) => {
    if (!s.say) { s.audioDur = 0; return; }
    s.audio = join(dir, `n${i}.aiff`);
    execFileSync("say", ["-v", VOICE, "-r", RATE, "-o", s.audio, s.say]);
    s.audioDur = dur(s.audio);
  });
  // 2. browser
  const browser = await chromium.launch({ headless: true });
  const { W, H, DSF } = sizeOf(tut);
  const phone = VERTICAL && W < 600;
  const url = VERTICAL ? tut.url.replace(/\?frame$/, "").replace(/\?frame&/, "?") : tut.url;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DSF, acceptDownloads: true });
  const vmark = VERTICAL ? `document.documentElement.classList.add("tut-v"${phone ? ', "tut-phone"' : ""});` : "";
  await ctx.addInitScript(vmark + OVERLAY);
  const page = await ctx.newPage();
  page.on("dialog", async (d) => { await sleep(1400); (tut.onDialog?.(d) ?? "dismiss") === "accept" ? d.accept() : d.dismiss(); });
  await page.goto(url, { waitUntil: "load" });
  await page.addStyleTag({ url: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=block" }).catch(() => {});
  await page.evaluate(vmark + OVERLAY);
  await sleep(1500);
  if (tut.setup) { await tut.setup(page); await page.evaluate(vmark + OVERLAY); await sleep(300); }

  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async (f) => {
    const n = frames.length; const file = join(dir, "f", `${String(n).padStart(6, "0")}.jpg`);
    writeFileSync(file, Buffer.from(f.data, "base64")); frames.push({ t: f.metadata.timestamp, file });
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: Math.round(W * DSF), maxHeight: Math.round(H * DSF), everyNthFrame: 1 });
  const ffs = []; const marks = [];
  let cx = W / 2, cy = H / 2;
  const now = () => Date.now() / 1000;
  // keep frames coming while nothing changes (screencast only sends on paint): a 1px invisible ticker
  await page.evaluate(() => { const t = document.createElement("div"); t.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;z-index:2147483647;pointer-events:none;opacity:.01"; document.documentElement.appendChild(t); setInterval(() => { t.style.background = t.style.background === "red" ? "blue" : "red"; }, 33); });

  const box = async (target) => {
    const loc = typeof target === "string" ? page.locator(target).first() : target;
    await loc.waitFor({ state: "visible", timeout: 20000 });
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const b = await loc.boundingBox(); if (!b) throw new Error("no box for " + target);
    return { loc, b };
  };
  // a page.goto or link inside a step loads a new document; put the overlay back before drawing on it
  const ensure = () => page.evaluate(vmark + OVERLAY).catch(() => {});
  const h = {
    page,
    ensure,
    async point(target, { ring = true, ms = 900 } = {}) {
      const { b } = await box(target); await ensure(); cx = b.x + Math.min(b.width / 2, 60); cy = b.y + b.height / 2;
      await page.evaluate(([x, y, r]) => { window.__tut?.move(x, y); window.__tut?.ring(r); }, [cx, cy, ring ? { x: b.x, y: b.y, w: b.width, h: b.height } : null]);
      await sleep(ms);
    },
    async click(target, o = {}) {
      await h.point(target, { ms: 820 });
      await page.evaluate(([x, y]) => window.__tut?.ripple(x, y), [cx, cy]);
      await page.mouse.click(cx, cy); await sleep(o.after ?? 700);
      await page.evaluate(() => window.__tut?.ring(null));
    },
    async type(target, text, { delay = 45, clear = false } = {}) {
      await h.click(target, { after: 250 });
      if (clear) { await page.keyboard.press("Meta+A"); await page.keyboard.press("Backspace"); }
      await page.keyboard.type(text, { delay });
      await sleep(400);
    },
    async select(target, value) { await h.point(target, { ms: 700 }); await page.evaluate(([x, y]) => window.__tut?.ripple(x, y), [cx, cy]); const { loc } = await box(target); await loc.selectOption(value); await sleep(800); await page.evaluate(() => window.__tut?.ring(null)); },
    async key(k) { await page.keyboard.press(k); await sleep(500); },
    async scroll(target, dy) { const { b } = await box(target); await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 200)); for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, dy / 10); await sleep(40); } await sleep(500); },
    async wait(ms) { await sleep(ms); },
    async title(html) { await ensure(); await page.evaluate((x) => window.__tut?.title(x), html); },
    unring: () => page.evaluate(() => window.__tut?.ring(null)),
    /** run fn with time sped up by `factor` in the video (after the narration of this step has played) */
    async ff(fn, factor = 8) {
      const until = h._audioEnd; while (now() < until) await sleep(100);
      await page.evaluate(() => window.__tut?.ff(true)); const a = now();
      try { await fn(); } finally { const b = now(); await page.evaluate(() => window.__tut?.ff(false)); ffs.push({ a, b, k: factor }); }
    },
  };

  // 3. steps
  const total = tut.steps.length;
  let k = 0;
  try {
    for (const s of tut.steps) {
      k++;
      const t0 = now(); marks.push({ t: t0, step: s });
      h._audioEnd = t0 + 0.3 + s.audioDur;
      await ensure();
      await page.evaluate(([n, c]) => window.__tut?.cap(n, c), [s.cap ? `${k}/${total}` : "", s.cap ?? ""]).catch(() => {});
      if (s.do) await s.do(h);
      const end = t0 + 0.3 + s.audioDur + (s.pad ?? 0.6);
      while (now() < end) await sleep(50);
    }
  } catch (e) {
    // a failed take must stop the screencast and close its browser at once, or frames keep pouring onto the disk
    await cdp.send("Page.stopScreencast").catch(() => {}); await browser.close().catch(() => {});
    rmSync(join(dir, "f"), { recursive: true, force: true });
    throw e;
  }
  await sleep(800);
  await cdp.send("Page.stopScreencast"); await sleep(300);
  await browser.close();

  // 4. time map (sped-up ranges)
  const map = (t) => { let out = t; for (const f of ffs) { if (t > f.b) out -= (f.b - f.a) * (1 - 1 / f.k); else if (t > f.a) out -= (t - f.a) * (1 - 1 / f.k); } return out; };
  const T0 = map(marks[0].t);
  const list = []; const T = frames.map((f) => map(f.t) - T0);
  const last = map(now()) - T0;
  for (let i = 0; i < frames.length; i++) { if (T[i] < 0) continue; const d = (i + 1 < frames.length ? T[i + 1] : last) - T[i]; if (d <= 0) continue; list.push(`file '${frames[i].file}'\nduration ${d.toFixed(4)}`); }
  list.push(`file '${frames[frames.length - 1].file}'`);
  writeFileSync(join(dir, "frames.txt"), list.join("\n"));
  // 5. narration track
  const voiced = marks.filter((m) => m.step.audio);
  const wav = join(dir, "voice.wav");
  const totalT = last + 0.5;
  execFileSync("ffmpeg", ["-y", "-v", "error", ...voiced.flatMap((m) => ["-i", m.step.audio]), "-filter_complex",
    voiced.map((m, i) => `[${i}:a]aresample=44100,adelay=${Math.round((map(m.t) - T0 + 0.3) * 1000)}:all=1[a${i}]`).join(";") + ";" + voiced.map((_, i) => `[a${i}]`).join("") + `amix=inputs=${voiced.length}:normalize=0,apad=whole_dur=${totalT.toFixed(2)}[o]`,
    "-map", "[o]", "-ac", "2", wav]);
  if (VERTICAL) mkdirSync(join(outDir, "vertical"), { recursive: true });
  const mp4 = VERTICAL ? join(outDir, "vertical", `${tut.id}-vertical.mp4`) : join(outDir, `${tut.id}.mp4`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "frames.txt"), "-i", wav,
    "-vf", `scale=${VERTICAL ? "1080:1920" : "1920:1080"}:flags=lanczos,fps=30,format=yuv420p`, "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", mp4]);
  if (!process.env.KEEP) rmSync(join(dir, "f"), { recursive: true, force: true });
  return { id: tut.id, seconds: +totalT.toFixed(1), mb: +(statSync(mp4).size / 1e6).toFixed(1), file: mp4, spedUp: ffs.length };
}

/** Title card HTML for the first step. */
export const titleCard = (n, name, sub, items = [], series = process.env.TUTORIAL_SERIES ?? "Tutorial", total = Number(process.env.TUTORIAL_TOTAL ?? 1)) => `<div class="brand">${series} · Tutorial ${n} of ${total}</div><div class="k">How to</div><h1>${name}</h1><p>${sub}</p>${items.length ? `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>` : ""}`;
