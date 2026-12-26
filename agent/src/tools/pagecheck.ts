/**
 * page_check: open every HTML page of a static site in headless Chromium and report the ones that are broken:
 * a script error, a missing local file (CSS/JS/image), or an empty page. Tests that load pages in jsdom do not
 * notice a page whose content was wiped; this does. Used by the pipeline after each phase and by the agent.
 */
import { launchChromium } from "../util/launch.js";
import { createServer, type Server } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, relative, sep } from "node:path";
import { loadPlaywright, resolvePw } from "./webtest.js";
import { type Tool, obj, str, int } from "./types.js";

export interface PageResult {
  page: string; ok: boolean; problems: string[]; textChars: number;
  /** with diagnose: console.error messages (development builds explain hydration problems there) */
  console?: string[];
  /** with diagnose: script errors in full (React's development build puts its server/client diff in the message) */
  errors?: string[];
  /** with diagnose: where the page the server sent first differs from the page in the browser after its scripts ran
   * (after a failed hydration React renders on the client, so this points at the element that did not match) */
  diff?: { at: number; server: string[]; browser: string[] } | null;
}
export interface CheckOptions { minText?: number; timeoutMs?: number; diagnose?: boolean }

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain", ".xml": "application/xml",
};
const SKIP = new Set(["node_modules", ".git", "tests", "test", "docs", "dist", "build", "coverage", "server"]);

export const pageCheckAvailable = () => resolvePw() !== null;

/** HTML pages of the site: the folder's own and one level of subfolders (admin/…), not tests/docs/node_modules. */
export function sitePages(root: string): string[] {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const add = (d: string, depth: number) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const full = join(d, e.name);
      if (e.isDirectory() && depth === 0) add(full, 1);
      else if (e.isFile() && e.name.endsWith(".html")) out.push(relative(root, full).split(sep).join("/"));
    }
  };
  add(root, 0);
  return out.sort();
}

export function serve(root: string): Promise<{ server: Server; base: string }> {
  return new Promise((res, rej) => {
    const server = createServer((req, resp) => {
      let p = decodeURIComponent((req.url ?? "/").split("?")[0]);
      let file = normalize(join(root, p));
      if (!file.startsWith(root)) { resp.writeHead(403).end(); return; }
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
      if (!existsSync(file)) { resp.writeHead(404).end("not found"); return; }
      resp.writeHead(200, { "content-type": MIME[extname(file).toLowerCase()] ?? "application/octet-stream" });
      resp.end(readFileSync(file));
    });
    server.on("error", rej);
    server.listen(0, "127.0.0.1", () => { const a = server.address() as any; res({ server, base: `http://127.0.0.1:${a.port}/` }); });
  });
}

/** Load each page of a static site folder and judge it. `minText`: fewer visible characters than this means the page
 * rendered empty. */
export async function checkPages(root: string, pages = sitePages(root), o: CheckOptions = {}): Promise<PageResult[]> {
  if (!pages.length) return [];
  const { server, base } = await serve(root);
  try { return await checkUrls(base, pages, o); } finally { server.close(); }
}

/** The element outline of the HTML the server sent and of the live document, and where they first differ. Runs in the page. */
const OUTLINE_DIFF = async () => {
  const raw = await fetch(location.href, { cache: "no-store" }).then((r) => r.text());
  const sent = new DOMParser().parseFromString(raw, "text/html");
  const skip = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "LINK", "META"]);
  const outline = (root: Element) => {
    const out: string[] = [];
    const walk = (el: Element, depth: number) => {
      for (const c of Array.from(el.children)) {
        if (skip.has(c.tagName)) continue;
        const own = Array.from(c.childNodes).filter((n) => n.nodeType === 3).map((n) => (n.textContent ?? "").trim()).join(" ").trim().slice(0, 60);
        out.push(`${"  ".repeat(Math.min(depth, 14))}<${c.tagName.toLowerCase()}${c.id ? `#${c.id}` : ""}${(c as HTMLElement).hidden ? " hidden" : ""}>${own ? ` "${own}"` : ""}`);
        walk(c, depth + 1);
      }
    };
    walk(root, 0);
    return out;
  };
  const a = outline(sent.documentElement), b = outline(document.documentElement);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return null;
  return { at: i, server: a.slice(Math.max(0, i - 4), i + 5), browser: b.slice(Math.max(0, i - 4), i + 5) };
};

/** Load each path under a running site (base like http://127.0.0.1:3002/) and judge it. */
export async function checkUrls(base: string, pages: string[], o: CheckOptions = {}): Promise<PageResult[]> {
  if (!pages.length) return [];
  const pw = await loadPlaywright();
  const browser = await launchChromium(pw.chromium, { headless: true });
  const out: PageResult[] = [];
  try {
    for (const page of pages) {
      const problems: string[] = [];
      const consoleErrors: string[] = [];
      const fullErrors: string[] = [];
      const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      tab.on("pageerror", (e: any) => {
        problems.push(`script error: ${String(e?.message ?? e).split("\n")[0].slice(0, 160)}`);
        if (o.diagnose) fullErrors.push(String(e?.message ?? e).slice(0, 4000));
      });
      if (o.diagnose) tab.on("console", (m: any) => { if (m.type() === "error") consoleErrors.push(String(m.text()).slice(0, 1500)); });
      tab.on("response", (r: any) => {
        const u = r.url();
        // only this site's own files: the API isn't served here, external hosts may be offline
        if (r.status() >= 400 && u.startsWith(base) && !new URL(u).pathname.startsWith("/api/")) problems.push(`missing file: /${u.slice(base.length)} (${r.status()})`);
      });
      let textChars = 0;
      let diff: PageResult["diff"] = undefined;
      try {
        await tab.goto(base + page, { waitUntil: "load", timeout: o.timeoutMs ?? 15_000 });
        await tab.waitForTimeout(o.diagnose ? 1500 : 300);   // module scripts render after load; hydration may take longer
        textChars = await tab.evaluate(() => (document.body?.innerText ?? "").replace(/\s+/g, " ").trim().length);
        if (textChars < (o.minText ?? 80)) problems.push(`page is nearly empty (${textChars} characters of visible text)`);
        if (o.diagnose) diff = await tab.evaluate(OUTLINE_DIFF).catch(() => null);
      } catch (e: any) { problems.push(`did not load: ${String(e?.message ?? e).split("\n")[0].slice(0, 160)}`); }
      await tab.close();
      out.push({ page, ok: problems.length === 0, problems: tidy(problems), textChars, ...(o.diagnose ? { console: [...new Set(consoleErrors)].slice(0, 8), errors: [...new Set(fullErrors)].slice(0, 3), diff } : {}) });
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
  return out;
}

/** Empty page and script errors first; missing files folded into one line. */
function tidy(problems: string[]): string[] {
  const uniq = [...new Set(problems)];
  const missing = uniq.filter((p) => p.startsWith("missing file: ")).map((p) => p.slice(14).replace(/ \(\d+\)$/, ""));
  const rest = uniq.filter((p) => !p.startsWith("missing file: ")).sort((a, b) => Number(b.startsWith("page is")) - Number(a.startsWith("page is")));
  return [...rest.slice(0, 4), ...(missing.length ? [`missing files (${missing.length}): ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", …" : ""}`] : [])];
}

export function formatPages(rs: PageResult[]): string {
  const bad = rs.filter((r) => !r.ok);
  return `${rs.length - bad.length}/${rs.length} pages OK` + (bad.length ? ":\n" + bad.map((r) => `✖ ${r.page}\n  ${r.problems.join("\n  ")}`).join("\n") : "");
}

export const pageCheckTool: Tool = {
  name: "page_check", toolset: "testing", tier: "slm",
  description: "Open the site's HTML pages in a real browser (headless) and list broken ones: script errors, missing CSS/JS/image files, empty pages. Run after changing pages, styles or page scripts.",
  parameters: obj({ dir: str("Site folder (default: working folder)"), pages: str("Comma-separated pages to check (default: all .html pages)"), min_text: int("Visible characters below which a page counts as empty (default 80)") }, []),
  available: () => pageCheckAvailable() || "playwright-core is not installed (run: harness browser setup)",
  async handler(a, ctx) {
    const root = a.dir ? join(ctx.cwd, String(a.dir)) : ctx.cwd;
    const pages = a.pages ? String(a.pages).split(",").map((s) => s.trim()).filter(Boolean) : sitePages(root);
    if (!pages.length) return "No .html pages found.";
    return formatPages(await checkPages(root, pages, { minText: Number(a.min_text) || undefined }));
  },
};
