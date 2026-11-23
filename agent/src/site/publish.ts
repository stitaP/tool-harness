/**
 * Publish a site into the stack chosen for it (content/stack.json): a headless CMS holds the pages, a front-end
 * framework renders them. The model is not involved: its pages were written and checked by the site pipeline.
 *
 *  1. create the CMS and front-end projects from the template catalog (once; downloads need approval);
 *  2. start the CMS, create its local admin with generated test credentials (saved in the CMS project's .env);
 *  3. push every page that passes its checks, the sources page and the site record over the CMS's REST API;
 *  4. build the front-end against the CMS, stop the CMS, and check that every page was built and shows its heading
 *     (plus the browser check when available). The result is written to content/publish.md.
 */
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fill, loadCatalog, mergeEnv, TEMPLATES_DIR, type TemplateEntry } from "../tools/sitetemplate.js";
import { loadStack, type StackChoice } from "./stack.js";
import { loadLook } from "./look.js";
import { loadSite, pageSchemaFor, sourcesPageSchema, sourcesSections, validate, type PageContent, type SiteInfo } from "./static-site.js";

/** One page as every CMS pack stores it (the stitaP content contract). */
export interface CmsDoc {
  slug: string; file: string; nav: string; order: number; title: string; description: string; h1: string; intro: string;
  blocks: { facts?: unknown; cards?: unknown; grid?: unknown; timeline?: unknown; sections?: unknown; sources?: unknown };
}
export interface CmsSiteDoc { name: string; description: string; footNote?: string }

/** The site's checked pages as CMS documents. A page that fails its checks is left out (and said so). */
export function pageDocs(contentDir: string): { docs: CmsDoc[]; skipped: { slug: string; why: string }[]; site: CmsSiteDoc; info: SiteInfo } {
  const info = loadSite(contentDir);
  if (!info) throw new Error(`no ${join(contentDir, "site.json")}: build the site's content first (harness site build)`);
  const docs: CmsDoc[] = [], skipped: { slug: string; why: string }[] = [];
  const contents = new Map<string, PageContent>();
  info.pages.forEach((p, order) => {
    if (p.slug === "sources") return;
    const f = join(contentDir, `${p.slug}.json`);
    if (!existsSync(f)) { skipped.push({ slug: p.slug, why: "no content file" }); return; }
    let c: any;
    try { c = JSON.parse(readFileSync(f, "utf8")); } catch (e: any) { skipped.push({ slug: p.slug, why: `not valid JSON (${e.message})` }); return; }
    const problems = validate(pageSchemaFor(info, p), c);
    if (!problems.length && p.slug !== "about" && !c.sources?.length) problems.push("no source link");
    if (problems.length) { skipped.push({ slug: p.slug, why: problems.slice(0, 3).join("; ") }); return; }
    contents.set(p.slug, c);
    docs.push({
      slug: p.slug, file: p.file, nav: p.nav, order, title: c.title, description: c.description, h1: c.h1, intro: c.intro,
      blocks: {
        ...(c.facts ? { facts: c.facts } : {}), ...(c.cards ? { cards: c.cards } : {}),
        ...(c.grid ? { grid: { ...c.grid, filterKeys: p.requires?.filterKeys ?? [] } } : {}),
        ...(c.timeline ? { timeline: c.timeline } : {}), sections: c.sections ?? [], sources: c.sources ?? [],
      },
    });
  });
  const sp = info.pages.find((p) => p.slug === "sources");
  const sf = join(contentDir, "sources.json");
  if (sp && existsSync(sf)) {
    const s = JSON.parse(readFileSync(sf, "utf8"));
    const problems = validate(sourcesPageSchema, s);
    if (problems.length) skipped.push({ slug: "sources", why: problems.slice(0, 3).join("; ") });
    else docs.push({ slug: "sources", file: sp.file, nav: sp.nav, order: info.pages.indexOf(sp), title: s.title, description: s.description, h1: s.h1, intro: s.intro,
      blocks: { sections: [...s.sections, ...sourcesSections(info, contents, contentDir)] } });
  }
  const index = contents.get("index") ?? contents.values().next().value;
  return { docs: docs.sort((a, b) => a.order - b.order), skipped, site: { name: info.name, description: index?.description ?? "" }, info };
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Payload 3 over REST: first admin (or login), pages upserted by slug, the site global. */
export async function pushPayload(base: string, creds: { email: string; password: string }, docs: CmsDoc[], site: CmsSiteDoc, http: Fetch = fetch): Promise<{ created: string[]; updated: string[]; extra: string[] }> {
  const b = base.replace(/\/+$/, "");
  const json = async (res: Response, what: string) => {
    const text = await res.text();
    if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  };
  const post = (path: string, body: unknown, token?: string, method = "POST") =>
    http(`${b}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `JWT ${token}` } : {}) }, body: JSON.stringify(body) });
  let res = await post("/api/users/login", creds);
  if (res.status === 401 || res.status === 400) {
    // a new CMS: the first user becomes its admin
    await json(await post("/api/users/first-register", creds), "creating the first CMS user");
    res = await post("/api/users/login", creds);
  }
  const token = (await json(res, "logging in to the CMS")).token as string;
  if (!token) throw new Error("the CMS login returned no token");
  const created: string[] = [], updated: string[] = [];
  for (const d of docs) {
    const q = `/api/pages?where[slug][equals]=${encodeURIComponent(d.slug)}&limit=1&depth=0`;
    const found = await json(await http(`${b}${q}`, { headers: { authorization: `JWT ${token}` } }), `looking up page ${d.slug}`);
    const id = found.docs?.[0]?.id;
    if (id !== undefined) { await json(await post(`/api/pages/${id}`, d, token, "PATCH"), `updating page ${d.slug}`); updated.push(d.slug); }
    else { await json(await post("/api/pages", d, token), `creating page ${d.slug}`); created.push(d.slug); }
  }
  await json(await post("/api/globals/site", site, token), "saving the site settings");
  const all = await json(await http(`${b}/api/pages?limit=500&depth=0`, { headers: { authorization: `JWT ${token}` } }), "listing pages");
  const extra = (all.docs ?? []).map((d: any) => d.slug).filter((s: string) => !docs.some((d) => d.slug === s));
  return { created, updated, extra };
}

export interface CheckResult { page: string; ok: boolean; problems: string[]; console?: string[]; errors?: string[]; diff?: { at: number; server: string[]; browser: string[] } | null }

/** React's production errors are numbers; these are the ones a site build meets (react.dev/errors/<n>). */
const REACT_ERRORS: Record<string, string> = {
  "418": "Hydration failed because the server rendered {0} didn't match the client. React threw the server's page away and rendered it again in the browser.",
  "419": "The server could not finish a Suspense boundary, so the browser rendered it instead.",
  "421": "A Suspense boundary received an update before it finished hydrating.",
  "422": "There was an error while hydrating this Suspense boundary; it was rendered again in the browser.",
  "423": "There was an error while hydrating; the whole page was rendered again in the browser.",
  "425": "Text content does not match the server-rendered HTML.",
};
export function decodeReactError(message: string): string | undefined {
  const m = /Minified React error #(\d+)(?:;[^?]*\?([^\s]*))?/.exec(message);
  if (!m) return undefined;
  const args = [...(m[2] ?? "").matchAll(/args\[\]=([^&]*)/g)].map((a) => decodeURIComponent(a[1]));
  const text = (REACT_ERRORS[m[1]] ?? `React error ${m[1]}`).replace(/\{(\d)\}/g, (_, i) => args[Number(i)] || "content");
  return `React error #${m[1]}: ${text} (https://react.dev/errors/${m[1]})`;
}

/** One report entry per distinct problem, with the pages it happens on, the hydration diff and console messages. */
function explain(results: CheckResult[], where: string): string[] {
  const groups = new Map<string, CheckResult[]>();
  for (const r of results) {
    const key = r.problems.find((x) => x.startsWith("script error")) ?? r.console?.[0] ?? r.problems[0] ?? "console errors";
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: string[] = [];
  for (const [key, rs] of groups) {
    const r = rs[0];
    out.push(`### ${where}: ${rs.length} page(s) (${rs.map((x) => `/${x.page}`).join(", ")})`, "", `- ${key}`);
    const decoded = decodeReactError(key);
    if (decoded) out.push(`- ${decoded}`);
    // React's development build explains a hydration failure in the error itself (which component, server vs client)
    const full = (r.errors ?? []).find((e) => e.includes("\n"));
    if (full) out.push("- The error in full:", "", "```", ...full.split("\n").slice(0, 60), "```", "");
    if (r.diff) out.push(`- First difference between the page the server sent and the page in the browser (element ${r.diff.at} of the outline; components that change themselves once loaded, such as a theme switch, also show up here):`, "", "```", "server sent:", ...r.diff.server, "", "browser has:", ...r.diff.browser, "```", "");
    else if (r.diff === null) out.push("- The page in the browser has the same elements as the page the server sent.");
    for (const c of r.console ?? []) out.push(`- console: ${c.replace(/\s+/g, " ").slice(0, 600)}`);
    out.push("");
  }
  return out;
}

export interface PublishDeps {
  /** create a project from the catalog (site_template create, with install); returns its folder */
  createProject(id: string, name: string, parent: string, vars: Record<string, string>): Promise<string>;
  run(cmd: string, cwd: string, env: Record<string, string>, timeoutS: number): Promise<{ code: number; output: string }>;
  /** start a server and wait until readyUrl answers */
  startServer(cmd: string, cwd: string, env: Record<string, string>, readyUrl: string, timeoutS: number): Promise<{ stop(): Promise<void>; log(): string }>;
  http?: Fetch;
  /** browser check of a built static site (routes relative to root); with diagnose: console errors and the hydration diff */
  pageCheck?(root: string, pages: string[], o?: { diagnose?: boolean }): Promise<CheckResult[]>;
  /** the same check against a running server (the front-end's development mode) */
  urlCheck?(base: string, paths: string[], o?: { diagnose?: boolean; timeoutMs?: number }): Promise<CheckResult[]>;
  progress?(stage: string, message: string): void;
}

export interface PublishOptions {
  /** the site folder whose content/ holds site.json, the page files and stack.json */
  outDir: string;
  /** where the CMS and front-end projects live (default: <outDir>-stack) */
  projectsDir?: string;
  cmsPort?: number;
  catalog?: TemplateEntry[];
  /** where the packs' overlay folders are (default: the harness's templates/packs) */
  packsDir?: string;
}

export interface PublishResult {
  ok: boolean; stack: StackChoice; cmsDir: string; webDir: string; distDir: string;
  pushed: { created: string[]; updated: string[]; extra: string[] }; skipped: { slug: string; why: string }[];
  pages: { slug: string; file: string; ok: boolean; problems: string[] }[]; reportPath: string;
}

/** Where a front-end build puts a page: dist/index.html, dist/crafts/index.html. */
export function builtFile(distDir: string, file: string): string {
  const f = file.replace(/\.html?$/, "");
  return f === "index" ? join(distDir, "index.html") : join(distDir, f, "index.html");
}

const decode = (s: string) => s.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export async function runPublish(o: PublishOptions, deps: PublishDeps): Promise<PublishResult> {
  const contentDir = join(o.outDir, "content");
  const stack = loadStack(contentDir);
  const look = loadLook(contentDir);   // the reference look (site look <url>): its brand colour goes to the front-end pack
  if (!stack) throw new Error(`no ${join(contentDir, "stack.json")}: choose the stack first (harness site stack)`);
  const catalog = o.catalog ?? loadCatalog();
  const cmsT = catalog.find((t) => t.id === stack.cms), webT = catalog.find((t) => t.id === stack.frontend);
  if (!cmsT || !webT) throw new Error(`the catalog has no ${!cmsT ? stack.cms : stack.frontend}`);
  if (cmsT.id !== "cms-payload") throw new Error(`publishing into ${cmsT.id} is not supported yet (cms-payload is)`);
  const progress = (s: string, m: string) => deps.progress?.(s, m);
  const { docs, skipped, site, info } = pageDocs(contentDir);
  if (!docs.length) throw new Error("no page passes its checks: nothing to publish");
  for (const s of skipped) progress("publish", `left out ${s.slug}: ${s.why}`);

  const base = (info.name.toLowerCase().replace(/['’]s\b/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "site").slice(0, 40);
  const parent = o.projectsDir ?? `${o.outDir.replace(/\/+$/, "")}-stack`;
  const port = String(o.cmsPort ?? cmsT.port ?? 3000);
  // loopback only: the CMS listens on 127.0.0.1 (not every network interface), and "localhost" may resolve to ::1
  const cmsUrl = `http://127.0.0.1:${port}`;
  const cmsDir = join(parent, `${base}-cms`), webDir = join(parent, `${base}-web`);
  if (!existsSync(join(cmsDir, "package.json"))) { progress("create", `${cmsT.id} → ${cmsDir}`); await deps.createProject(cmsT.id, `${base}-cms`, parent, { site_name: info.name, port }); }
  if (!existsSync(join(webDir, "package.json"))) { progress("create", `${webT.id} → ${webDir}`); await deps.createProject(webT.id, `${base}-web`, parent, { site_name: info.name, backend_url: cmsUrl, ...(look?.brand_color ? { brand_color: look.brand_color } : {}) }); }

  // the pack's own files (adapter, content model) are refreshed on every run, so a fixed pack reaches projects made
  // before the fix; they belong to the pack, not to the site (edit content in the CMS, not in these files)
  for (const [t, dir] of [[cmsT, cmsDir], [webT, webDir]] as const) {
    const src = t.overlay ? join(o.packsDir ?? join(TEMPLATES_DIR, "packs"), t.overlay) : "";
    if (src && existsSync(src)) cpSync(src, dir, { recursive: true, force: true });
  }
  // exact versions the catalog pins (advisory fixes) also on projects created before the pin
  for (const [t, dir] of [[cmsT, cmsDir], [webT, webDir]] as const) {
    if (!t.pins) continue;
    let deps0: Record<string, string> = {};
    try { deps0 = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).dependencies ?? {}; } catch { /* reported by the build */ }
    const off = Object.entries(t.pins).filter(([k, v]) => deps0[k] !== v);
    if (!off.length) continue;
    progress("pins", `${t.id}: ${off.map(([k, v]) => `${k} ${deps0[k] ?? "(none)"} → ${v}`).join(", ")}`);
    const r = await deps.run(`npm install --save-exact ${off.map(([k, v]) => `${k}@${v}`).join(" ")}`, dir, {}, 900);
    if (r.code !== 0) throw new Error(`pinning ${off.map(([k, v]) => `${k}@${v}`).join(", ")} in ${dir} failed:\n${r.output.split("\n").slice(-20).join("\n")}`);
  }
  // known advisories in what each project ships (listed in the report, not a failure)
  const audit: string[] = [];
  for (const [t, dir] of [[cmsT, cmsDir], [webT, webDir]] as const) {
    const r = await deps.run("npm audit --omit=dev --json", dir, {}, 180);
    try {
      const v = JSON.parse(r.output.slice(r.output.indexOf("{"))).vulnerabilities ?? {};
      const rows = Object.entries<any>(v).map(([name, x]) => `${x.severity} ${name}${x.fixAvailable === false ? " (no fix)" : ""}`);
      audit.push(`${t.id}: ${rows.length ? rows.join(", ") : "no known advisories"}`);
    } catch { audit.push(`${t.id}: npm audit gave no result`); }
  }
  for (const a of audit) progress("audit", a);

  // the CMS admin for this local site: generated once, kept in the CMS project's .env (never printed)
  const envFile = join(cmsDir, ".env");
  const envText = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  const val = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(envText)?.[1]?.replace(/^"|"$/g, "");
  const creds = { email: val("STITAP_ADMIN_EMAIL") ?? "site-admin@example.test", password: val("STITAP_ADMIN_PASSWORD") ?? randomBytes(18).toString("base64url") };
  if (!val("STITAP_ADMIN_PASSWORD")) writeFileSync(envFile, mergeEnv(envText, { STITAP_ADMIN_EMAIL: creds.email, STITAP_ADMIN_PASSWORD: creds.password }), { mode: 0o600 });

  progress("cms", `starting ${cmsT.id} on ${cmsUrl}`);
  const server = await deps.startServer(fill(cmsT.dev ?? "npm run dev", { port }), cmsDir, { PORT: port }, `${cmsUrl}/api/pages?limit=1&depth=0`, 600);
  const cmsEnv = { CMS_URL: cmsUrl, CMS_KIND: cmsT.id.replace(/^cms-/, "") };
  const distDir = join(webDir, webT.output ?? "dist");
  const route = (file: string) => builtFile("", file).replace(/^\/+/, "").replace(/index\.html$/, "");
  let pushed: PublishResult["pushed"];
  let build: { code: number; output: string };
  let pages: PublishResult["pages"];
  const diagnosis: string[] = [];
  // everything that may need the CMS (build, checks, the development-mode comparison) runs before it is stopped
  try {
    progress("push", `${docs.length} page(s) into ${cmsT.id}`);
    pushed = await pushPayload(cmsUrl, creds, docs, site, deps.http);
    progress("push", `created ${pushed.created.length}, updated ${pushed.updated.length}${pushed.extra.length ? `; in the CMS but not in this site: ${pushed.extra.join(", ")}` : ""}`);
    progress("build", `${webT.id}: ${webT.build ?? "npm run build"}`);
    build = await deps.run(webT.build ?? "npm run build", webDir, cmsEnv, 1200);
    pages = docs.map((d) => {
      const problems: string[] = [];
      const f = builtFile(distDir, d.file);
      if (!existsSync(f)) problems.push(`not built (${f})`);
      else {
        const html = decode(readFileSync(f, "utf8"));
        if (!html.includes(d.h1)) problems.push("the built page does not show its heading");
        if (/\bundefined\b|\[object Object\]/.test(html.replace(/<script[\s\S]*?<\/script>/g, ""))) problems.push("the built page shows 'undefined' or '[object Object]'");
      }
      return { slug: d.slug, file: d.file, ok: !problems.length, problems };
    });
    if (build.code !== 0) pages.forEach((p) => p.problems.push("the front-end build failed"));
    let checked: CheckResult[] = [];
    if (deps.pageCheck && build.code === 0) {
      try {
        // pages are opened at their routes (crafts/, not crafts/index.html), as a visitor's browser asks for them
        checked = await deps.pageCheck(distDir, docs.map((d) => route(d.file)), { diagnose: true });
        for (const r of checked) if (!r.ok) pages.find((p) => route(p.file) === r.page)?.problems.push(...r.problems.map((x) => `browser: ${x}`));
      } catch (e: any) { progress("check", `browser check skipped: ${e?.message ?? e}`); }
    }
    // a script error in the built site: say what it means, where the page changed, and whether development mode has it too
    const failing = checked.filter((r) => r.problems.some((x) => x.startsWith("script error")));
    if (failing.length) {
      progress("diagnose", `script errors on ${failing.length} page(s): decoding them and comparing with development mode`);
      diagnosis.push(...explain(failing, "built site"));
      if (deps.urlCheck && webT.dev) {
        const devPort = String(webT.port ?? 3100);
        const devBase = `http://127.0.0.1:${devPort}/`;
        let dev: Awaited<ReturnType<PublishDeps["startServer"]>> | undefined;
        try {
          dev = await deps.startServer(fill(webT.dev, { port: devPort }), webDir, { ...cmsEnv, PORT: devPort, HOST: "127.0.0.1" }, devBase, 300);
          const devResults = await deps.urlCheck(devBase, failing.map((r) => r.page), { diagnose: true, timeoutMs: 120_000 });
          const devFailing = devResults.filter((r) => !r.ok || r.console?.length);
          diagnosis.push(devFailing.length ? `Development mode (${fill(webT.dev, { port: devPort })}) shows problems too:` : `Development mode (${fill(webT.dev, { port: devPort })}) loads the same pages with no script or console errors: the problem is only in the production build.`);
          if (devFailing.length) diagnosis.push(...explain(devFailing, "development mode"));
        } catch (e: any) { diagnosis.push(`Development mode could not be checked: ${String(e?.message ?? e).split("\n")[0]}`); }
        finally { await dev?.stop(); }
      }
      for (const d of diagnosis) progress("diagnose", d.split("\n")[0]);
    }
  } finally {
    await server.stop();
    progress("cms", "stopped");
  }
  pages.forEach((p) => { p.ok = !p.problems.length; });
  const ok = build.code === 0 && pages.every((p) => p.ok);
  const reportPath = join(contentDir, "publish.md");
  writeFileSync(reportPath, [
    `# ${info.name}: published`, "",
    `Stack: ${stack.frontend} + ${stack.cms} (chosen by ${stack.by === "model" ? "the model" : "the harness"}: ${stack.reason})`, "",
    `Result: ${ok ? "every page built and checked" : "some pages have problems"}.`, "",
    `- CMS project: ${cmsDir} (admin at ${cmsUrl}/admin; login in its .env as STITAP_ADMIN_EMAIL / STITAP_ADMIN_PASSWORD)`,
    `- Front-end project: ${webDir}; built site: ${distDir}`,
    `- Pushed: ${pushed.created.length} created, ${pushed.updated.length} updated${pushed.extra.length ? `; also in the CMS: ${pushed.extra.join(", ")}` : ""}`,
    ...skipped.map((s) => `- Left out ${s.slug}: ${s.why}`), "",
    "## Known advisories (npm audit, production dependencies)", "", ...audit.map((a) => `- ${a}`), "",
    "| page | built | problems |", "|---|---|---|",
    ...pages.map((p) => `| ${p.file} | ${p.ok ? "yes" : "no"} | ${p.problems.join("; ").replace(/\|/g, "/")} |`), "",
    ...(diagnosis.length ? ["## Diagnosis", "", ...diagnosis, ""] : []),
    ...(build.code !== 0 ? ["## Build output (last lines)", "", "```", build.output.split("\n").slice(-40).join("\n"), "```", ""] : []),
  ].join("\n"));
  return { ok, stack, cmsDir, webDir, distDir, pushed, skipped, pages, reportPath };
}
