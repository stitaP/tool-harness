// Publishing into a CMS + front-end stack: content mapping, the Payload push, and the publish flow.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pipe = await import(new URL("../dist/site/pipeline.js", import.meta.url));
const publish = await import(new URL("../dist/site/publish.js", import.meta.url));
const stack = await import(new URL("../dist/site/stack.js", import.meta.url));

const FACTS = "# Research\n- Channapatna toys (Wikipedia): https://en.wikipedia.org/wiki/Channapatna_toys\n";
const SPEC = "# India's Handicraft Toys — test\n## Pages\n1. `index.html` — home: key facts strip\n2. `crafts.html` — crafts in a filterable grid (filter by material)\n3. `sources.html` — every source\n4. `about.html` — purpose\n";
const SRC = [{ label: "Channapatna toys: Wikipedia", url: "https://en.wikipedia.org/wiki/Channapatna_toys" }];
const page = (slug) => ({
  title: `Toys: ${slug} page`, description: `A ${slug} page about Indian handicraft toys and what the sources say about them.`,
  h1: `Handicraft toys & ${slug}`, intro: "Channapatna toys are wooden toys made in Karnataka, and this page summarises what the sources say.",
  sections: [{ heading: "What the sources say", paragraphs: ["Channapatna toys are made from wood, according to Wikipedia."] }],
  sources: slug === "about" ? [] : SRC,
  ...(slug === "index" ? { facts: { items: [{ label: "Traditional wood of Channapatna toys", value: "Wrightia tinctoria" }] } } : {}),
  ...(slug === "crafts" ? { grid: { items: [
    { title: "Channapatna", summary: "Lacquered wooden toys from Karnataka, according to Wikipedia.", material: "Wood" },
    { title: "Etikoppaka", summary: "Not yet sourced: lacquered wooden toys from Andhra Pradesh.", material: "Wood" },
    { title: "Krishnanagar", summary: "Not yet sourced: clay dolls made in West Bengal.", material: "Clay" },
  ] } } : {}),
});
const sourcesJson = { title: "Sources for this site", description: "Every source used on this site, grouped by page, with the facts still waiting for a source.", h1: "Sources", intro: "Each link supports the page it is listed under and was read from the research notes.", sections: [{ heading: "Pending research", paragraphs: ["No source yet for some topics."], bullets: ["Artisan numbers"] }] };
const reply = (o) => ({ content: JSON.stringify(o), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" });

async function builtSite() {
  const outDir = mkdtempSync(join(tmpdir(), "site-publish-"));
  const chat = async (req) => req.schema.name === "sources_page" ? reply(sourcesJson) : reply(page(/slug "(\w+)"/.exec(req.messages[1].content)[1]));
  const r = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0 }, { chat });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  return outDir;
}

/** An in-memory Payload: users (first-register, login), pages (find by slug, create, patch) and the site global. */
function fakePayload() {
  const state = { users: [], pages: [], site: null, calls: [] };
  let nextId = 1;
  const ok = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const http = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    state.calls.push(`${method} ${u.pathname}`);
    const body = init.body ? JSON.parse(init.body) : undefined;
    const authed = /^JWT tok-/.test(init.headers?.authorization ?? "");
    if (u.pathname === "/api/users/login") {
      const user = state.users.find((x) => x.email === body.email && x.password === body.password);
      return user ? ok({ token: `tok-${user.email}` }) : ok({ errors: [{ message: "The email or password provided is incorrect." }] }, 401);
    }
    if (u.pathname === "/api/users/first-register") {
      if (state.users.length) return ok({ errors: [{ message: "already registered" }] }, 403);
      state.users.push(body); return ok({ user: { email: body.email } });
    }
    if (!authed) return ok({ errors: [{ message: "unauthorized" }] }, 403);
    if (u.pathname === "/api/pages" && method === "GET") {
      const slug = u.searchParams.get("where[slug][equals]");
      return ok({ docs: slug ? state.pages.filter((p) => p.slug === slug) : state.pages });
    }
    if (u.pathname === "/api/pages" && method === "POST") { state.pages.push({ ...body, id: nextId++ }); return ok({ doc: body }, 201); }
    const m = /^\/api\/pages\/(\d+)$/.exec(u.pathname);
    if (m && method === "PATCH") { const p = state.pages.find((x) => x.id === Number(m[1])); Object.assign(p, body); return ok({ doc: p }); }
    if (u.pathname === "/api/globals/site" && method === "POST") { state.site = body; return ok({ result: body }); }
    return ok({ errors: [{ message: `no route ${method} ${u.pathname}` }] }, 404);
  };
  return { state, http };
}

test("pageDocs: every checked page becomes one CMS document; the grid keeps its filter keys and the sources page its generated links", async () => {
  const outDir = await builtSite();
  const { docs, skipped, site } = publish.pageDocs(join(outDir, "content"));
  assert.deepEqual(skipped, []);
  assert.deepEqual(docs.map((d) => d.slug), ["index", "crafts", "sources", "about"]);
  assert.deepEqual(docs.find((d) => d.slug === "crafts").blocks.grid.filterKeys, ["material"]);
  assert.ok(docs.find((d) => d.slug === "index").blocks.facts.items.length === 1);
  const src = docs.find((d) => d.slug === "sources");
  assert.ok(src.blocks.sections.some((s) => (s.links ?? []).some((l) => l.url === SRC[0].url)), "page sources listed on the sources page");
  assert.equal(site.name, "India's Handicraft Toys");
});

test("pushPayload creates the first admin, creates pages, then updates them (no duplicates) and saves the site global", async () => {
  const outDir = await builtSite();
  const { docs, site } = publish.pageDocs(join(outDir, "content"));
  const cms = fakePayload();
  const creds = { email: "site-admin@example.test", password: "pw-123456789" };
  const first = await publish.pushPayload("http://localhost:3000/", creds, docs, site, cms.http);
  assert.equal(first.created.length, 4);
  assert.equal(cms.state.users.length, 1);
  assert.ok(cms.state.calls.includes("POST /api/users/first-register"));
  const again = await publish.pushPayload("http://localhost:3000", creds, docs, site, cms.http);
  assert.deepEqual(again.created, []);
  assert.equal(again.updated.length, 4);
  assert.equal(cms.state.pages.length, 4);
  assert.equal(cms.state.site.name, "India's Handicraft Toys");
  await assert.rejects(publish.pushPayload("http://localhost:3000", { ...creds, password: "wrong-password" }, docs, site, cms.http), /creating the first CMS user: HTTP 403/);
});

test("runPublish: projects created once from the catalog, CMS started and always stopped, front-end built against it, each page checked", async () => {
  const outDir = await builtSite();
  writeFileSync(join(outDir, "content", "stack.json"), JSON.stringify({ kind: "content", frontend: "site-astrowind", cms: "cms-payload", reason: "Static Astro site reading Payload suits a content site.", by: "model", candidates: { frontends: ["site-astrowind"], cms: ["cms-payload"] } }));
  const projects = mkdtempSync(join(tmpdir(), "stack-"));
  const cms = fakePayload();
  const log = [];
  let stopped = 0;
  const deps = {
    createProject: async (id, name, parent, vars) => { log.push(`create ${id} ${name}`); mkdirSync(join(parent, name), { recursive: true }); writeFileSync(join(parent, name, "package.json"), "{}"); if (id === "site-astrowind") assert.equal(vars.backend_url, "http://127.0.0.1:3000"); return join(parent, name); },
    startServer: async (cmd, cwd, env, readyUrl) => { log.push(`start ${cmd}`); assert.match(readyUrl, /\/api\/pages/); return { stop: async () => { stopped++; }, log: () => "" }; },
    run: async (cmd, cwd, env) => {
      log.push(`run ${cmd}`);
      if (cmd.startsWith("npm audit")) return { code: 1, output: JSON.stringify({ vulnerabilities: cwd.endsWith("-cms") ? { next: { severity: "moderate", fixAvailable: { name: "next" } } } : {} }) };
      if (cmd.startsWith("npm install")) { writeFileSync(join(cwd, "package.json"), JSON.stringify({ dependencies: Object.fromEntries(cmd.split(" ").slice(3).map((x) => [x.slice(0, x.lastIndexOf("@")), x.slice(x.lastIndexOf("@") + 1)])) })); return { code: 0, output: "" }; }
      assert.equal(env.CMS_URL, "http://127.0.0.1:3000");
      // a front-end build: one HTML file per CMS page, showing its heading (escaped as the theme does)
      for (const p of cms.state.pages) {
        const f = publish.builtFile(join(cwd, "dist"), p.file);
        mkdirSync(join(f, ".."), { recursive: true });
        writeFileSync(f, `<html><body><h1>${p.h1.replace(/&/g, "&amp;")}</h1></body></html>`);
      }
      return { code: 0, output: "built" };
    },
    http: cms.http,
  };
  const r = await publish.runPublish({ outDir, projectsDir: projects }, deps);
  assert.equal(r.ok, true, JSON.stringify(r.pages));
  assert.deepEqual(log.slice(0, 2), ["create cms-payload india-handicraft-toys-cms", "create site-astrowind india-handicraft-toys-web"]);
  assert.equal(stopped, 1);
  const env = readFileSync(join(projects, "india-handicraft-toys-cms", ".env"), "utf8");
  assert.match(env, /^STITAP_ADMIN_PASSWORD=\S{20,}$/m);
  assert.match(readFileSync(r.reportPath, "utf8"), /site-astrowind \+ cms-payload \(chosen by the model/);
  assert.ok(log.includes("run npm install --save-exact next@16.4.6 sharp@0.35.5"), log.join("\n"));
  assert.match(readFileSync(r.reportPath, "utf8"), /## Known advisories[\s\S]*cms-payload: moderate next[\s\S]*site-astrowind: no known advisories/);

  // second run: projects kept, the same admin logs in, pages updated
  log.length = 0;
  const r2 = await publish.runPublish({ outDir, projectsDir: projects }, deps);
  assert.ok(!log.some((l) => l.startsWith("create")));
  assert.equal(r2.pushed.updated.length, 4);
  assert.equal(stopped, 2);

  // a failing build is reported on every page, and the CMS is still stopped
  const r3 = await publish.runPublish({ outDir, projectsDir: projects }, { ...deps, run: async (cmd, cwd, env) => (/^npm (audit|install)/.test(cmd) ? deps.run(cmd, cwd, env) : { code: 1, output: "error: build broke" }) });
  assert.equal(r3.ok, false);
  assert.equal(stopped, 3);
  assert.match(readFileSync(r3.reportPath, "utf8"), /error: build broke/);
});

test("the catalog offers three front-ends (Astro, Nuxt UI, Next.js) on cms-payload for a content site, and the packs' files exist", () => {
  const packs = stack.contentPacks();
  const sl = stack.shortlist(packs, "content", 4096);
  assert.deepEqual(sl.pairs.map(([f, c]) => `${f.id}+${c.id}`).sort(), ["site-astrowind+cms-payload", "site-next-tailwind+cms-payload", "site-nuxt-ui+cms-payload"]);
  assert.deepEqual(stack.shortlist(packs, "content", 3300).pairs.map(([f]) => f.id).sort(), ["site-astrowind", "site-nuxt-ui"], "Next.js needs more memory to build");
  const cat = JSON.parse(readFileSync(new URL("../templates/catalog.json", import.meta.url), "utf8")).templates;
  for (const id of ["site-astrowind", "site-nuxt-ui", "site-next-tailwind"]) {
    const t = cat.find((x) => x.id === id);
    assert.ok(t.build && t.output && t.source.commit && t.env.CMS_URL, id);
  }
  const dir = new URL("../templates/packs/", import.meta.url).pathname;
  for (const f of ["frontend-astrowind/src/lib/cms.ts", "frontend-astrowind/src/components/CmsPage.astro", "frontend-astrowind/src/pages/[slug].astro", "cms-payload/src/collections/Pages.ts", "cms-payload/stitap-setup.mjs",
    "frontend-nuxt-ui/app/components/CmsPage.vue", "frontend-nuxt-ui/app/composables/useCms.ts", "frontend-nuxt-ui/app/pages/[slug].vue",
    "frontend-next-tailwind/components/cms/CmsPage.tsx", "frontend-next-tailwind/scripts/cms-sync.mjs", "frontend-next-tailwind/app/[slug]/page.tsx"]) assert.ok(existsSync(join(dir, f)), f);
});

test("the Payload pack's setup script adds the Pages collection and Site global to payload.config.ts, once", async () => {
  const { execFileSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "payload-cfg-"));
  mkdirSync(join(dir, "src"));
  const cfg = `import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { Users } from './collections/Users'
import { Media } from './collections/Media'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
  },
  collections: [Users, Media],
  editor: lexicalEditor(),
  secret: process.env.PAYLOAD_SECRET || '',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || '' } }),
  sharp,
  plugins: [],
})
`;
  writeFileSync(join(dir, "src", "payload.config.ts"), cfg);
  const script = new URL("../templates/packs/cms-payload/stitap-setup.mjs", import.meta.url).pathname;
  execFileSync("node", [script], { cwd: dir });
  const out = readFileSync(join(dir, "src", "payload.config.ts"), "utf8");
  assert.match(out, /import \{ Media \} from '.\/collections\/Media'\nimport \{ Pages \} from '.\/collections\/Pages'\nimport \{ Site \} from '.\/globals\/Site'/);
  assert.match(out, /collections: \[Pages, Users, Media\],\n  globals: \[Site\],/);
  execFileSync("node", [script], { cwd: dir });
  assert.equal(readFileSync(join(dir, "src", "payload.config.ts"), "utf8"), out, "running it again changes nothing");
});

test("the Next.js pack's cms-sync reads pages and the site record from Payload into data/cms.json, and fails clearly when the CMS is down", async () => {
  const http = await import("node:http");
  const { execFile } = await import("node:child_process");
  const run = (cwd, env) => new Promise((res) => execFile("node", [new URL("../templates/packs/frontend-next-tailwind/scripts/cms-sync.mjs", import.meta.url).pathname], { cwd, env: { ...process.env, ...env } }, (err, stdout, stderr) => res({ code: err ? err.code ?? 1 : 0, out: stdout + stderr })));
  const server = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/api/pages")) res.end(JSON.stringify({ docs: [
      { slug: "crafts", file: "crafts.html", nav: "Crafts", order: 1, title: "Crafts", description: "d", h1: "All crafts", intro: "i", blocks: { grid: { items: [], filterKeys: ["material"] } } },
      { slug: "index", file: "index.html", nav: "Home", order: 0, title: "Home", description: "d", h1: "Toys", intro: "i", blocks: "{\"sections\":[]}" },
    ] }));
    else if (req.url.startsWith("/api/globals/site")) res.end(JSON.stringify({ name: "India's Handicraft Toys", description: "toys" }));
    else { res.statusCode = 404; res.end("{}"); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dir = mkdtempSync(join(tmpdir(), "next-sync-"));
  mkdirSync(join(dir, "data"));
  try {
    const r = await run(dir, { CMS_URL: `http://127.0.0.1:${server.address().port}` });
    assert.equal(r.code, 0, r.out);
    const snap = JSON.parse(readFileSync(join(dir, "data", "cms.json"), "utf8"));
    assert.deepEqual(snap.pages.map((p) => p.slug), ["index", "crafts"], "sorted by order");
    assert.deepEqual(snap.pages[0].blocks, { sections: [] }, "JSON stored as text is parsed");
    assert.equal(snap.site.name, "India's Handicraft Toys");
  } finally { server.close(); }
  const down = await run(dir, { CMS_URL: "http://127.0.0.1:9" });
  assert.notEqual(down.code, 0);
  assert.match(down.out, /fetch failed|ECONNREFUSED/);
});

test("React's minified errors are decoded with their arguments", () => {
  assert.match(publish.decodeReactError("Minified React error #418; visit https://react.dev/errors/418?args[]=HTML&args[]= for the full message"), /#418: Hydration failed because the server rendered HTML didn't match the client/);
  assert.match(publish.decodeReactError("Minified React error #999; visit x"), /React error 999/);
  assert.equal(publish.decodeReactError("TypeError: x is undefined"), undefined);
});

test("a script error in the built site is diagnosed: decoded, the hydration diff, and development mode compared, before the CMS stops", async () => {
  const outDir = await builtSite();
  writeFileSync(join(outDir, "content", "stack.json"), JSON.stringify({ kind: "content", frontend: "site-astrowind", cms: "cms-payload", reason: "Static Astro site reading Payload suits a content site.", by: "model", candidates: { frontends: ["site-astrowind"], cms: ["cms-payload"] } }));
  const projects = mkdtempSync(join(tmpdir(), "stack-diag-"));
  const cms = fakePayload();
  const order = [];
  const err = "script error: Minified React error #418; visit https://react.dev/errors/418?args[]=HTML&args[]= for the full message";
  const r = await publish.runPublish({ outDir, projectsDir: projects }, {
    createProject: async (id, name, parent) => { mkdirSync(join(parent, name), { recursive: true }); writeFileSync(join(parent, name, "package.json"), "{}"); return join(parent, name); },
    startServer: async (cmd, cwd, env, readyUrl) => {
      const what = cwd.endsWith("-cms") ? "cms" : "dev";
      if (what === "dev") { assert.equal(env.HOST, "127.0.0.1"); assert.match(cmd, /--host 127\.0\.0\.1/); assert.equal(env.CMS_URL, "http://127.0.0.1:3000"); }
      order.push(`start ${what}`);
      return { stop: async () => { order.push(`stop ${what}`); }, log: () => "" };
    },
    run: async (cmd, cwd) => {
      if (/^npm (audit|install)/.test(cmd)) return { code: 0, output: "{}" };
      for (const p of cms.state.pages) { const f = publish.builtFile(join(cwd, "dist"), p.file); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, `<h1>${p.h1.replace(/&/g, "&amp;")}</h1>`); }
      return { code: 0, output: "built" };
    },
    pageCheck: async (root, pages, o) => {
      assert.ok(o.diagnose);
      assert.ok(pages.includes("") && pages.includes("crafts/"), `routes, not files: ${pages}`);
      return pages.map((page) => ({ page, ok: false, problems: [err], console: [], diff: { at: 7, server: ["<body>", "  <div hidden>"], browser: ["<body>", "  <header>"] } }));
    },
    urlCheck: async (base, paths) => { order.push("dev check"); assert.equal(base, "http://127.0.0.1:4321/"); return paths.map((page) => ({ page, ok: true, problems: [], console: [], diff: null })); },
    http: cms.http,
  });
  assert.equal(r.ok, false);
  assert.deepEqual(order, ["start cms", "start dev", "dev check", "stop dev", "stop cms"]);
  const report = readFileSync(r.reportPath, "utf8");
  assert.match(report, /## Diagnosis[\s\S]*built site: 4 page\(s\) \(\/, \/crafts\/, \/sources\/, \/about\/\)/);
  assert.match(report, /#418: Hydration failed because the server rendered HTML didn't match the client/);
  assert.match(report, /server sent:\n<body>\n  <div hidden>\n\nbrowser has:\n<body>\n  <header>/);
  assert.match(report, /no script or console errors: the problem is only in the production build/);
});

test("the browser check's outline diff finds the element a script changed after load", async (t) => {
  const pc = await import(new URL("../dist/tools/pagecheck.js", import.meta.url));
  if (!pc.pageCheckAvailable()) return t.skip("Playwright is not installed");
  const dir = mkdtempSync(join(tmpdir(), "diff-site-"));
  mkdirSync(join(dir, "about"));
  const body = "<p>Enough visible text to count as a real page for the checker, more than eighty characters in all here.</p>";
  writeFileSync(join(dir, "index.html"), `<!doctype html><html><head><title>x</title></head><body><main><h1>Same</h1>${body}</main></body></html>`);
  writeFileSync(join(dir, "about", "index.html"), `<!doctype html><html><head><title>x</title></head><body><main><h1>Before</h1>${body}</main><script>document.querySelector("h1").outerHTML = "<h2>After</h2>"</script></body></html>`);
  const [same, changed] = await pc.checkPages(dir, ["", "about/"], { diagnose: true });
  assert.equal(same.diff, null);
  assert.ok(changed.diff, "a difference");
  assert.ok(changed.diff.server.some((l) => l.includes('<h1> "Before"')), changed.diff.server.join("\n"));
  assert.ok(changed.diff.browser.some((l) => l.includes('<h2> "After"')), changed.diff.browser.join("\n"));
});
