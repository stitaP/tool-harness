// Site pipeline: JSON extraction, source-URL provenance, the page schema, the model loop and the site tools.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import * as fsMod from "node:fs";
const require_fs = () => fsMod;
import { tmpdir } from "node:os";
import { join } from "node:path";

const pipe = await import(new URL("../dist/site/pipeline.js", import.meta.url));
const site = await import(new URL("../dist/site/static-site.js", import.meta.url));
const tools = await import(new URL("../dist/tools/site.js", import.meta.url));

const FACTS = `# Research
- Channapatna toys (Wikipedia): https://en.wikipedia.org/wiki/Channapatna_toys
- Channapatna GI listing: https://www.indianbusinessportal.in/GIProducts/7462551/11117499/gitagged-channapatna-toy
- The Toys Quality Control Order came into force on 2020-09-01 (1 September 2020); a later step followed in 2021-01.
`;
const SPEC = "# India's Handicraft Toys — test\n## Pages\n1. `index.html` — home: cards linking to each craft family, latest facts strip\n2. `crafts.html` — all crafts in a filterable grid (filter by material and state), each card with a summary\n3. One page per family: `wooden.html`, `clay.html`, `puppets.html`\n4. `industry.html` — sector facts and a timeline, every figure with year and source\n5. `sources.html` — every source, with the date it was checked\n6. `about.html` — purpose\n## Requirements\n- `notes.html` is not a page\n";
const SRC = [{ label: "Channapatna toys: Wikipedia", url: "https://en.wikipedia.org/wiki/Channapatna_toys" }];
const BLOCKS = {
  index: {
    cards: { items: [{ title: "Wooden toys", text: "Channapatna and the other wooden toys, with what the sources say.", link: "wooden.html" }, { title: "Clay toys", text: "Clay and terracotta toys, with what the sources say about them.", link: "clay.html" }] },
    facts: { items: [{ label: "Traditional wood of Channapatna toys", value: "Wrightia tinctoria" }] },
  },
  crafts: { grid: { items: [
    { title: "Channapatna", summary: "Lacquered wooden toys from Karnataka, according to Wikipedia.", material: "Wood", state: "Karnataka" },
    { title: "Etikoppaka", summary: "Not yet sourced: lacquered wooden toys from Andhra Pradesh.", material: "Wood", state: "Andhra Pradesh" },
    { title: "Krishnanagar", summary: "Not yet sourced: clay dolls made in West Bengal.", material: "Clay", state: "West Bengal" },
  ] } },
  industry: {
    facts: { items: [{ label: "Toys Quality Control Order in force from", value: "1 September", year: "2020" }] },
    timeline: { items: [{ date: "2021-01", text: "A later step that the facts would describe." }, { date: "2020-09-01", text: "The Toys Quality Control Order came into force." }] },
  },
};
const page = (slug) => ({ ...(BLOCKS[slug] ?? {}),
  title: `Channapatna toys: ${slug} page`, description: `A ${slug} page about Channapatna toys and what the sources say about them.`,
  h1: `Channapatna toys (${slug})`, intro: "Channapatna toys are wooden toys made in Karnataka, and this page summarises what the sources say.",
  sections: [{ heading: "What the sources say", paragraphs: ["Channapatna toys are traditionally made from Wrightia tinctoria wood, according to Wikipedia."], bullets: ["Not yet sourced: current artisan numbers"] }],
  sources: slug === "about" ? [] : SRC,
});
const sourcesJson = { title: "Sources for this site", description: "Every source used on this site, grouped by page, with the facts still waiting for a source.", h1: "Sources", intro: "Each link supports the page it is listed under and was read from the research notes.", sections: [{ heading: "Pending research", paragraphs: ["No source yet for these topics."], bullets: ["Kondapalli: GI year"] }] };

test("extractJson reads the object from fenced or chatty replies and ignores braces inside strings", () => {
  assert.deepEqual(pipe.extractJson('Here you go:\n```json\n{"a": "x } y", "b": [1]}\n```'), { a: "x } y", b: [1] });
  assert.throws(() => pipe.extractJson("no object here"), /no JSON/);
});

test("source URLs must come from the facts file", () => {
  const allowed = pipe.allowedUrls(FACTS);
  assert.ok(allowed.has("https://en.wikipedia.org/wiki/Channapatna_toys"));
  const p = pipe.sourceProblems({ sources: [{ label: "made up", url: "https://example.com/x" }] }, allowed);
  assert.equal(p.length, 1);
  assert.match(p[0], /not a URL in the facts file/);
});

test("the page schema rejects a missing field and a non-https source", () => {
  const bad = { ...page("index"), sources: [{ label: "x", url: "http://plain.example" }] };
  delete bad.intro;
  const errs = site.validate(site.pageSchema, bad);
  assert.ok(errs.some((e) => /intro: required/.test(e)));
  assert.ok(errs.some((e) => /must be an https:\/\/ address/.test(e)));
});

test("pipeline: a bad reply is retried with the problem, every page is written and the checker passes", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "site-pipe-"));
  const calls = [];
  let indexTries = 0;
  const deps = {
    chat: async (req) => {
      const user = req.messages.find((m) => m.role === "user").content;
      const slug = /slug "(\w+)"/.exec(user)[1];
      calls.push({ slug, hasSchema: !!req.schema, prompt: user });
      if (req.schema?.name === "sources_page") return { content: JSON.stringify(sourcesJson), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
      if (slug === "index" && indexTries++ === 0) return { content: "Sorry, here is some text instead of JSON.", finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
      return { content: JSON.stringify(page(slug)), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
    },
  };
  const r = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 1 }, deps);
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.equal(r.pages.find((p) => p.slug === "index").attempts, 2, "index needed a second attempt");
  assert.ok(calls.every((c) => c.hasSchema), "every call is schema-constrained");
  assert.match(calls.filter((c) => c.slug === "index")[1].prompt, /PREVIOUS REPLY/, "the retry carries the previous reply and the problem");
  for (const f of ["index.html", "crafts.html", "wooden.html", "clay.html", "puppets.html", "industry.html", "sources.html", "about.html"]) assert.ok(existsSync(join(outDir, f)), f);
  assert.match(readFileSync(join(outDir, "report.md"), "utf8"), /all pages pass the site checker/);
});

test("site_content rejects a made-up URL and writes a valid page; site_build then passes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "site-tool-"));
  const { mkdirSync, writeFileSync } = await import("node:fs");
  mkdirSync(join(dir, "specs"), { recursive: true });
  writeFileSync(join(dir, "specs", "research-notes.md"), FACTS);
  site.saveSite(join(dir, "content"), site.siteFromSpec(SPEC));
  const bad = { ...page("index"), sources: [{ label: "Channapatna toys: invented", url: "https://invented.example/page" }] };
  const rej = await tools.siteContentTool.handler({ action: "write", site: dir, page: "index", data: JSON.stringify(bad) }, {});
  assert.match(rej, /not saved/);
  assert.match(rej, /not a URL in the facts file/);
  const ok = await tools.siteContentTool.handler({ action: "write", site: dir, page: "index", data: JSON.stringify(page("index")) }, {});
  assert.match(ok, /saved index.json/);
  for (const s of ["crafts", "wooden", "clay", "puppets", "industry", "about"]) await tools.siteContentTool.handler({ action: "write", site: dir, page: s, data: JSON.stringify(page(s)) }, {});
  writeFileSync(join(dir, "content", "sources.json"), JSON.stringify(sourcesJson));
  const built = await tools.siteBuildTool.handler({ site: dir }, {});
  assert.match(built, /^PASS/, built);
});

test("pipeline: a stopped run resumes (saved pages are kept) and the page-specific text comes after the shared text", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "site-resume-"));
  const prompts = [];
  const deps = { chat: async (req) => {
    const user = req.messages.find((m) => m.role === "user").content;
    prompts.push(user);
    const slug = /slug "(\w+)"/.exec(user)[1];
    return { content: JSON.stringify(req.schema.name === "sources_page" ? sourcesJson : page(slug)), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
  } };
  const first = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0 }, deps);
  assert.equal(first.ok, true, JSON.stringify(first.problems));
  assert.ok(prompts[0].startsWith("SPEC:"), "shared spec first");
  assert.ok(prompts[0].indexOf("PAGE:") > prompts[0].indexOf("FACTS:"), "the page comes after the facts");
  const before = prompts.length;
  const again = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0 }, deps);
  assert.equal(again.ok, true);
  assert.equal(prompts.length, before, "no model call: every page was kept");
  await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0, fresh: true }, deps);
  assert.equal(prompts.length, before * 2, "--fresh writes every page again");
});

test("site board: one card per page with harness-written checks and the site tools; a placeholder page never passes", async () => {
  const { setup } = await import("./helpers.mjs");
  const { createSiteBoard } = await import(new URL("../dist/site/board.js", import.meta.url));
  const { badShell } = await import(new URL("../dist/kanban/board.js", import.meta.url));
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { execSync } = await import("node:child_process");
  const t = await setup();
  try {
    const proj = t.work;
    mkdirSync(join(proj, "specs"), { recursive: true });
    writeFileSync(join(proj, "specs", "design.md"), SPEC);
    writeFileSync(join(proj, "specs", "research-notes.md"), FACTS);
    const r = createSiteBoard(t.rt, { spec: join(proj, "specs", "design.md"), project: proj });
    const cards = r.cards.slice(1).map((k) => t.rt.kanban.get(k));
    assert.equal(cards.length, 8);
    for (const c of cards) {
      assert.deepEqual(c.tools, ["site_content", "site_build", "read_file", "terminal"]);
      assert.equal(badShell(c.test_cmd), null, c.test_cmd);
    }
    const src = cards.find((c) => c.title.includes("sources.html"));
    assert.equal(src.depends_on.length, 7, "sources waits for every other page");
    assert.match(cards[0].body, /home/, "the card quotes the spec's line for its page");
    const index = cards.find((c) => c.title.includes("(index.html)"));
    const run = (cmd) => { try { execSync(cmd, { cwd: proj, stdio: "pipe", shell: "/bin/sh" }); return 0; } catch (e) { return e.status ?? 1; } };
    await tools.siteBuildTool.handler({ site: proj }, {});
    assert.notEqual(run(index.test_cmd), 0, "placeholder index fails its card check");
    await tools.siteContentTool.handler({ action: "write", site: proj, page: "index", data: JSON.stringify(page("index")) }, {});
    await tools.siteBuildTool.handler({ site: proj }, {});
    assert.equal(run(index.test_cmd), 0, "real index passes while the other pages are still placeholders");
  } finally { await t.close(); }
});

test("siteFromSpec: the name and the pages come from the spec, so any site works (a bakery with no sources page)", async () => {
  const spec = "# Rosie's Bakery — small business site\n\n## Pages\n- `menu.html` — breads and cakes\n- `visit-us.html` — address and hours\n\n## Style\nwarm colours\n";
  const info = site.siteFromSpec(spec);
  assert.equal(info.name, "Rosie's Bakery");
  assert.deepEqual(info.pages.map((p) => [p.slug, p.file, p.nav]), [["index", "index.html", "Home"], ["menu", "menu.html", "Menu"], ["visit-us", "visit-us.html", "Visit us"]]);
  assert.throws(() => site.siteFromSpec("# Nothing\n## Goal\nno pages"), /no pages/);
  const outDir = mkdtempSync(join(tmpdir(), "site-bakery-"));
  const facts = "Bakery facts: https://example.org/rosies-bakery\n";
  const deps = { chat: async (req) => {
    const slug = /slug "([\w-]+)"/.exec(req.messages.find((m) => m.role === "user").content)[1];
    return { content: JSON.stringify({ title: `Rosie's Bakery ${slug}`, description: `The ${slug} page of Rosie's Bakery, a small neighbourhood bakery.`, h1: `Rosie's ${slug}`,
      intro: "Rosie's Bakery bakes bread every morning, and this page tells you about it.", sections: [{ heading: "Today", paragraphs: ["Fresh bread from seven in the morning, every day except Monday."] }],
      sources: [{ label: "Rosie's Bakery facts", url: "https://example.org/rosies-bakery" }] }), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
  } };
  const r = await pipe.runSitePipeline({ spec, facts, outDir, maxFixRounds: 0 }, deps);
  assert.equal(r.ok, true, JSON.stringify(r.problems) + r.reportPath);
  assert.deepEqual(r.pages.map((p) => p.file), ["index.html", "menu.html", "visit-us.html"]);
  assert.match(readFileSync(join(outDir, "menu.html"), "utf8"), /<a href="visit-us.html">Visit us<\/a>/);
  assert.match(readFileSync(join(outDir, "menu.html"), "utf8"), /<title>Rosie&#39;s Bakery menu<\/title>/, "the title names the site already: nothing appended");
});

test("a name the checker finds without a source is listed on the sources page as unverified, with no model call", async () => {
  const dir = mkdtempSync(join(tmpdir(), "site-unsourced-"));
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync(join(dir, "content"), { recursive: true });
  const info = site.siteFromSpec(SPEC);
  site.saveSite(join(dir, "content"), info);
  for (const p of info.pages) {
    if (p.slug === "sources") continue;
    const c = page(p.slug);
    if (p.slug === "wooden") c.sections[0].bullets = ["Not yet sourced: Bankura terracotta horses"];
    writeFileSync(join(dir, "content", `${p.slug}.json`), JSON.stringify(c));
  }
  writeFileSync(join(dir, "content", "sources.json"), JSON.stringify(sourcesJson));
  const r = site.buildSite({ contentDir: join(dir, "content"), outDir: dir });
  assert.equal(r.ok, true, r.checkerOutput);
  assert.ok(r.unsourced.includes("Bankura"), r.unsourced.join(", "));
  const html = readFileSync(join(dir, "sources.html"), "utf8");
  assert.match(html, /Named on this site, no source yet[\s\S]*<li>Bankura<\/li>/);
});


test("requirements come from each page's line in the spec", () => {
  const info = site.siteFromSpec(SPEC);
  const req = Object.fromEntries(info.pages.map((p) => [p.slug, p.requires]));
  assert.deepEqual(req.index.blocks.sort(), ["cards", "facts"]);
  assert.deepEqual(req.crafts, { blocks: ["grid"], filterKeys: ["material", "state"] });
  assert.deepEqual(req.industry.blocks.sort(), ["facts", "timeline"]);
  assert.equal(req.industry.factYears, true);
  assert.deepEqual(req.wooden.blocks, []);
  // the real toy-crafts spec lines
  assert.deepEqual(site.requirementsFor("`crafts.html` — all crafts in a filterable grid (filter by material and state), each card with a short summary."), { blocks: ["grid"], filterKeys: ["material", "state"] });
  assert.deepEqual(site.requirementsFor("`index.html` — home: hero, what makes Indian handicraft toys special, cards linking to each craft family, latest facts strip.").blocks.sort(), ["cards", "facts"]);
});

test("each page's schema requires its blocks: a missing grid, a card link to no page and a fact without a year are rejected", () => {
  const info = site.siteFromSpec(SPEC);
  const P = (slug) => info.pages.find((p) => p.slug === slug);
  const noGrid = { ...page("crafts") }; delete noGrid.grid;
  assert.ok(site.validate(site.pageSchemaFor(info, P("crafts")), noGrid).some((e) => /\$\.grid: required/.test(e)));
  const noState = page("crafts"); noState.grid = { items: noState.grid.items.map(({ state, ...x }) => x) };
  assert.ok(site.validate(site.pageSchemaFor(info, P("crafts")), noState).some((e) => /state: required/.test(e)));
  const badLink = page("index"); badLink.cards = { items: [{ ...badLink.cards.items[0], link: "nowhere.html" }, badLink.cards.items[1]] };
  assert.ok(site.validate(site.pageSchemaFor(info, P("index")), badLink).some((e) => /link: must be one of/.test(e)));
  const noYear = page("industry"); noYear.facts = { items: [{ label: "A figure with no year at all", value: "12" }] };
  assert.ok(site.validate(site.pageSchemaFor(info, P("industry")), noYear).some((e) => /year: required/.test(e)));
  assert.deepEqual(site.validate(site.pageSchemaFor(info, P("industry")), page("industry")), []);
});

test("theme: the grid gets filters and filter.js, the timeline is in date order, and every page has a skip link, social tags, a favicon and valid structure", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "site-theme-"));
  const deps = { chat: async (req) => {
    const slug = /slug "(\w+)"/.exec(req.messages.find((m) => m.role === "user").content)[1];
    return { content: JSON.stringify(req.schema.name === "sources_page" ? sourcesJson : page(slug)), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
  } };
  const r = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS + "\nchecked 2026-11-16\n", outDir, maxFixRounds: 0, baseUrl: "https://toys.example.org/" }, deps);
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  const crafts = readFileSync(join(outDir, "crafts.html"), "utf8");
  assert.match(crafts, /<select data-filter="material"><option value="">All<\/option><option value="clay">Clay<\/option><option value="wood">Wood<\/option><\/select>/);
  assert.match(crafts, /data-material="wood" data-state="karnataka"/);
  assert.match(crafts, /<script src="js\/filter.js" defer><\/script>/);
  assert.ok(existsSync(join(outDir, "js", "filter.js")));
  const industry = readFileSync(join(outDir, "industry.html"), "utf8");
  assert.ok(industry.indexOf("2020-09-01") < industry.indexOf("2021-01"), "timeline sorted by date");
  assert.match(industry, /<time datetime="2020-09-01">/);
  assert.match(industry, /fact-year">\(2020\)/);
  const index = readFileSync(join(outDir, "index.html"), "utf8");
  for (const re of [/class="skip-link" href="#main"/, /<main id="main">/, /property="og:title"/, /rel="icon" href="data:image\/svg\+xml,/, /application\/ld\+json/, /property="og:url" content="https:\/\/toys.example.org\/"/, /class="card"><h3><a href="wooden.html">/])
    assert.match(index, re);
  assert.doesNotMatch(index, /filter\.js/, "no filter script on a page without a grid");
  for (const f of ["index.html", "crafts.html", "industry.html", "sources.html", "404.html"]) assert.deepEqual(site.htmlProblems(readFileSync(join(outDir, f), "utf8")), [], f);
  assert.match(readFileSync(join(outDir, "sources.html"), "utf8"), /\(checked 2026-11-16\)/);
  assert.match(readFileSync(join(outDir, "robots.txt"), "utf8"), /Sitemap: https:\/\/toys.example.org\/sitemap.xml/);
  assert.match(readFileSync(join(outDir, "sitemap.xml"), "utf8"), /<loc>https:\/\/toys.example.org\/crafts.html<\/loc>/);
  assert.match(readFileSync(join(outDir, "report.md"), "utf8"), /crafts.html: grid \(filter by material, state\)/);
});

test("filter.js hides the items that do not match the chosen values and updates the count", () => {
  const mk = (attrs) => ({ hidden: false, getAttribute: (k) => attrs[k] });
  const items = [mk({ "data-material": "wood", "data-state": "karnataka" }), mk({ "data-material": "clay", "data-state": "west-bengal" }), mk({ "data-material": "wood", "data-state": "andhra-pradesh" })];
  const material = { value: "", getAttribute: () => "material" }, state = { value: "", getAttribute: () => "state" };
  let onChange;
  const form = { querySelectorAll: () => [material, state], addEventListener: (_e, f) => { onChange = f; } };
  const count = { textContent: "" };
  const document = { querySelector: (q) => (q === ".filters" ? form : count), querySelectorAll: () => items };
  new Function("document", site.FILTER_JS)(document);
  assert.equal(count.textContent, "3 of 3 shown");
  material.value = "wood"; onChange();
  assert.deepEqual(items.map((i) => i.hidden), [false, true, false]);
  state.value = "karnataka"; onChange();
  assert.deepEqual(items.map((i) => i.hidden), [false, true, true]);
  assert.equal(count.textContent, "1 of 3 shown");
});

test("HTML check finds unclosed tags, duplicate ids, missing alt text and skipped heading levels; theme contrast passes WCAG AA", () => {
  const p = site.htmlProblems('<main><h1>a</h1><h3>b</h3><p id="x"><span id="x"></p><img src="a.png"></main>');
  assert.ok(p.some((x) => /duplicate id "x"/.test(x)));
  assert.ok(p.some((x) => /heading level jumps from h1 to h3/.test(x)));
  assert.ok(p.some((x) => /no alt text/.test(x)));
  assert.ok(p.some((x) => /<span> is not closed/.test(x)));
  for (const row of site.themeContrast()) assert.ok(row.ok, `${row.pair} ${row.ratio}`);
  assert.ok(site.contrast("#000000", "#ffffff") > 20.9);
});

test("--check-links warns about a source that no longer answers; --commit puts the site in git, and an unchanged rebuild makes no new commit", async () => {
  const { execFileSync } = await import("node:child_process");
  const outDir = mkdtempSync(join(tmpdir(), "site-commit-"));
  const deps = {
    chat: async (req) => {
      const slug = /slug "(\w+)"/.exec(req.messages.find((m) => m.role === "user").content)[1];
      return { content: JSON.stringify(req.schema.name === "sources_page" ? sourcesJson : page(slug)), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
    },
    probe: async (url) => (url.includes("wikipedia") ? 200 : 404),
  };
  const facts = FACTS + "- Old page: https://gone.example.org/page\n";
  const r = await pipe.runSitePipeline({ spec: SPEC, facts, outDir, maxFixRounds: 0, checkLinks: true, commit: true }, deps);
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.deepEqual(r.warnings, [], "only cited sources are probed, and wikipedia answers 200");
  assert.ok(r.commit, "a commit was made");
  const log = () => execFileSync("git", ["log", "--oneline"], { cwd: outDir, encoding: "utf8" }).trim().split("\n");
  assert.equal(log().length, 1);
  assert.match(log()[0], /site build: 8\/8 pages pass/);
  const again = await pipe.runSitePipeline({ spec: SPEC, facts, outDir, maxFixRounds: 0, commit: true }, deps);
  assert.equal(again.commit, undefined, "nothing changed, nothing committed");
  assert.equal(log().length, 1);
  const bad = { ...deps, probe: async () => 404 };
  const r3 = await pipe.runSitePipeline({ spec: SPEC, facts, outDir, maxFixRounds: 0, checkLinks: true }, bad);
  assert.ok(r3.warnings.some((w) => /answered 404/.test(w)));
});

test("a value cut off at its length limit and an implausible year are rejected with words the model can act on; the server never sees x- keywords", () => {
  const info = site.siteFromSpec(SPEC);
  const ind = info.pages.find((p) => p.slug === "industry");
  const schema = site.pageSchemaFor(info, ind);
  const cut = page("industry"); cut.facts = { items: [{ label: "Channapatna artisans in 2011", value: "x".repeat(100), year: "2011" }] };
  assert.ok(site.validate(schema, cut).some((e) => /reaches the 100-character limit, so it is cut off/.test(e)));
  const old = page("industry"); old.timeline = { items: [{ date: "0003-03-15", text: "Roots in the 3rd century BCE, says Wikipedia." }] };
  assert.ok(site.validate(schema, old).some((e) => /0003 is not a plausible year/.test(e)));
  const sent = JSON.stringify(pipe.forServer(schema));
  assert.doesNotMatch(sent, /x-years/);
  assert.match(sent, /"pattern"/, "standard keywords stay");
});

test("resume redoes a page written under different page rules, and --redo forces named pages", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "site-redo-"));
  const asked = [];
  const deps = { chat: async (req) => {
    const slug = /slug "(\w+)"/.exec(req.messages.find((m) => m.role === "user").content)[1];
    asked.push(slug);
    return { content: JSON.stringify(req.schema.name === "sources_page" ? sourcesJson : page(slug)), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
  } };
  await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0 }, deps);
  asked.length = 0;
  await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0, redo: ["about"] }, deps);
  assert.deepEqual(asked, ["about"], "only the named page");
  // the spec now asks the about page for cards: its schema changes, so its saved content (valid before) is written again
  asked.length = 0;
  const spec2 = SPEC.replace("`about.html` — purpose", "`about.html` — purpose, with cards linking to the main pages");
  const { writeFileSync } = await import("node:fs");
  const deps2 = { chat: async (req) => {
    const slug = /slug "(\w+)"/.exec(req.messages.find((m) => m.role === "user").content)[1];
    asked.push(slug);
    const c = req.schema.name === "sources_page" ? sourcesJson : { ...page(slug), ...(slug === "about" ? { cards: BLOCKS.index.cards } : {}) };
    return { content: JSON.stringify(c), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" };
  } };
  const r = await pipe.runSitePipeline({ spec: spec2, facts: FACTS, outDir, maxFixRounds: 0 }, deps2);
  assert.deepEqual(asked, ["about"], "only the page whose rules changed");
  assert.equal(r.ok, true, JSON.stringify(r.problems));
});

test("a figure or year that is in neither the facts nor the spec is rejected (2010 for 2011)", () => {
  const facts = "As of October 2011, 254 artisans worked in home units and 50 in factories. https://en.wikipedia.org/wiki/Channapatna_toys";
  const allowed = new Set([...pipe.numbersIn(facts), ...pipe.numbersIn("Pages: 6 pages")]);
  const ok = { timeline: { items: [{ date: "2011", text: "254 artisans worked in home units and 50 in factories." }] }, sources: [{ label: "Wikipedia 2011", url: "https://en.wikipedia.org/wiki/Channapatna_toys" }] };
  assert.deepEqual(pipe.numberProblems(ok, allowed), []);
  const bad = { timeline: { items: [{ date: "2010", text: "About 1,200 artisans worked in the cluster." }] } };
  const p = pipe.numberProblems(bad, allowed);
  assert.ok(p.some((x) => /figure 2010 is not in the FACTS/.test(x)));
  assert.ok(p.some((x) => /figure 1200 is not in the FACTS/.test(x)), "1,200 is read as 1200");
});

test("the facts' check date comes from a line that says so, not from a fact's own date", () => {
  assert.equal(pipe.factsDateIn("> Research notes from the design run (sandboxed browser, 2026-11-16).\nIn force from 2020-09-01."), "2026-11-16");
  assert.equal(pipe.factsDateIn("The order came into force on 2020-09-01.\nchecked 2026-11-16"), "2026-11-16");
  assert.equal(pipe.factsDateIn("The order came into force on 2020-09-01."), undefined);
});

test("the browser title does not repeat the site name", () => {
  const info = { name: "India's Handicraft Toys", pages: [{ slug: "index", file: "index.html", nav: "Home" }] };
  assert.equal(site.fullTitle(info, "India's Handicraft Toys"), "India's Handicraft Toys");
  assert.equal(site.fullTitle(info, "Clay toys"), "Clay toys | India's Handicraft Toys");
});

test("two pages with the same title or description are flagged so the later one is written again", () => {
  const dir = mkdtempSync(join(tmpdir(), "site-dup-"));
  const info = site.siteFromSpec(SPEC);
  site.saveSite(join(dir, "content"), info);
  const { writeFileSync } = require_fs();
  for (const p of info.pages) {
    if (p.slug === "sources") continue;
    const c = page(p.slug);
    if (p.slug === "crafts") { c.title = page("index").title; c.description = page("index").description; }
    writeFileSync(join(dir, "content", `${p.slug}.json`), JSON.stringify(c));
  }
  writeFileSync(join(dir, "content", "sources.json"), JSON.stringify(sourcesJson));
  const r = site.buildSite({ contentDir: join(dir, "content"), outDir: dir });
  const crafts = r.pages.find((p) => p.slug === "crafts");
  assert.ok(crafts.problems.some((x) => /same title as index.html/.test(x)), crafts.problems.join("; "));
  assert.ok(crafts.problems.some((x) => /same description as index.html/.test(x)));
  assert.deepEqual(r.pages.find((p) => p.slug === "index").problems, [], "the first page keeps its title");
});
