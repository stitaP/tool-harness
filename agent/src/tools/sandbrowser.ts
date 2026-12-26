/**
 * Sandboxed browser research: web search and page reading through a headless Chromium of the harness's own — never the
 * user's browser. Chromium's process sandbox stays on, every page runs in a throwaway context (no profile, cookies, storage
 * or downloads kept; service workers blocked), and every request the page makes is checked against the same egress rules
 * as web_extract (no private/LAN addresses unless web.allow_private, web.egress_allowlist honoured; anything else aborted).
 * Pages are rendered, so JavaScript-built sites read as a person sees them.
 *
 * Switched on with web.search_provider: browser (searches) and web.extract_with: browser (page reading); both fall back
 * to plain HTTP when the browser is unavailable.
 */
import { launchChromium } from "../util/launch.js";
import { checkEgress } from "../safety/paths.js";
import { truncateMiddle } from "../util/misc.js";
import type { Runtime } from "../runtime/runtime.js";
import { loadPlaywright } from "./browser.js";

export interface SandHit { title: string; url: string; snippet: string }

let shared: Promise<any> | null = null;
let idleTimer: NodeJS.Timeout | null = null;
let busy = 0;

async function browser(): Promise<any> {
  if (!shared) {
    shared = (async () => {
      const pw = await loadPlaywright();
      const chromium = pw.chromium ?? pw.default?.chromium;
      // chromiumSandbox: true keeps Chromium's renderer sandbox on (Playwright turns it off by default)
      return launchChromium(chromium, { headless: true, chromiumSandbox: true, args: ["--disable-extensions", "--disable-background-networking", "--no-first-run"] });
    })();
    shared.catch(() => { shared = null; });
  }
  return shared;
}

function armIdleClose() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (busy === 0) void closeSandBrowser(); }, 60_000);
  idleTimer.unref?.();
}

export async function closeSandBrowser(): Promise<void> {
  const b = shared; shared = null;
  if (b) await (await b.catch(() => null))?.close().catch(() => undefined);
}

/** Open url in a fresh sandboxed context, run fn on the page, close the context. */
export async function withSandPage<T>(rt: Runtime, url: string, fn: (page: any) => Promise<T>, timeoutMs = 30_000): Promise<T> {
  const w = rt.cfg.data.web;
  await checkEgress(url, { allowPrivate: w.allow_private, allowlist: w.egress_allowlist });
  busy++;
  const b = await browser();
  const ctx = await b.newContext({ acceptDownloads: false, serviceWorkers: "block", javaScriptEnabled: true, viewport: { width: 1280, height: 900 }, locale: "en-IN" });
  try {
    await ctx.route("**/*", async (route: any) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
      try { await checkEgress(u, { allowPrivate: w.allow_private, allowlist: w.egress_allowlist }); }
      catch { return route.abort("blockedbyclient"); }
      if (["media", "font"].includes(req.resourceType())) return route.abort();   // not needed to read a page
      return route.continue();
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(timeoutMs);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
    return await fn(page);
  } finally {
    await ctx.close().catch(() => undefined);
    busy--;
    armIdleClose();
  }
}

/** Bing's results page, read in the sandboxed browser (DuckDuckGo answers a headless browser with an error page, measured;
 * it is tried second). Bing's redirect links (bing.com/ck/a?…&u=a1<base64url>) are decoded to the real URL. */
export async function browserSearch(rt: Runtime, q: string, n: number): Promise<SandHit[]> {
  const bing: SandHit[] = await withSandPage<SandHit[]>(rt, `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en&mkt=en-IN&count=${Math.min(20, Math.max(n, 10))}`, (p) => p.evaluate((max: number) => {
    const out: { title: string; url: string; snippet: string }[] = [];
    for (const li of Array.from(document.querySelectorAll("li.b_algo"))) {
      const a = li.querySelector("h2 a") as HTMLAnchorElement | null;
      if (!a) continue;
      out.push({ title: (a.textContent || "").trim(), url: a.href, snippet: ((li.querySelector(".b_caption p, p")?.textContent) || "").trim() });
      if (out.length >= max) break;
    }
    return out;
  }, n)).catch(() => [] as SandHit[]);
  const hits = bing.map((h) => ({ ...h, url: unBing(h.url) })).filter((h) => /^https?:/.test(h.url) && !/^https?:\/\/(www\.)?bing\.com\//.test(h.url));
  if (hits.length) return hits;
  const ddg: SandHit[] = await withSandPage<SandHit[]>(rt, `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, (p) => p.evaluate((max: number) => {
    const out: { title: string; url: string; snippet: string }[] = [];
    for (const r of Array.from(document.querySelectorAll(".result"))) {
      const a = r.querySelector("a.result__a") as HTMLAnchorElement | null;
      if (!a) continue;
      let url = a.getAttribute("href") || "";
      const m = /uddg=([^&]+)/.exec(url);
      if (m) url = decodeURIComponent(m[1]);
      if (url.startsWith("//")) url = "https:" + url;
      if (!/^https?:/.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue;
      out.push({ title: (a.textContent || "").trim(), url, snippet: ((r.querySelector(".result__snippet")?.textContent) || "").trim() });
      if (out.length >= max) break;
    }
    return out;
  }, n)).catch(() => [] as SandHit[]);
  if (!ddg.length) throw new Error("browser search found nothing (Bing and DuckDuckGo)");
  return ddg;
}

/** bing.com/ck/a?…&u=a1<base64url> → the target URL (other URLs unchanged). */
export function unBing(url: string): string {
  try {
    const u = new URL(url);
    if (!/bing\.com$/.test(u.hostname) || !u.pathname.startsWith("/ck/")) return url;
    const v = u.searchParams.get("u") || "";
    const b = v.startsWith("a1") ? v.slice(2) : v;
    const dec = Buffer.from(b.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    return /^https?:\/\//.test(dec) ? dec : url;
  } catch { return url; }
}

/** A page's readable text as rendered in the sandboxed browser (main/article first, else the body). */
export async function browserExtract(rt: Runtime, url: string, maxChars: number): Promise<string> {
  const r: { title: string; url: string; text: string } = await withSandPage(rt, url, (p) => p.evaluate(() => {
    for (const s of Array.from(document.querySelectorAll("script,style,noscript,nav,footer,header,aside,form,iframe"))) s.remove();
    const main = (document.querySelector("article") || document.querySelector("main") || document.querySelector('[role="main"]') || document.body) as HTMLElement | null;
    const text = (main?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    return { title: document.title || "", url: location.href, text };
  }));
  return `# ${r.title || url}\nSource: ${r.url || url}\n(read in the sandboxed browser)\n\n${truncateMiddle(r.text, maxChars, "use a narrower page or search")}`;
}
