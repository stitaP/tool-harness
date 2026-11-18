// Automated research for the site pipeline: search ranking, passages, quote checks, the research loop and --research.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const research = await import(new URL("../dist/site/research.js", import.meta.url));
const pipe = await import(new URL("../dist/site/pipeline.js", import.meta.url));

const BANKURA_URL = "https://en.wikipedia.org/wiki/Bankura_horse";
const BANKURA_PAGE = `# Bankura horse - Wikipedia
Source: ${BANKURA_URL}

The Bankura horse is a terracotta horse made in Panchmura in Bankura district, West Bengal. It received a GI tag in 2018.
Bankura horses are handicraft toys sold across India. The town also has a railway station. Bankura is a district in West Bengal. It has many villages.
Unrelated text about weather follows here.`;

const reply = (obj) => ({ content: JSON.stringify(obj), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" });

test("search hits: shops, social media and pages that do not name the topic are dropped; encyclopedias and official pages first", () => {
  const hits = [
    { title: "Bankura horse toy - buy online", url: "https://www.amazon.in/bankura-horse", snippet: "Bankura horse handicraft" },
    { title: "Some blog", url: "https://blog.example.com/a", snippet: "Bankura horse handicraft toy" },
    { title: "Bankura horse - Wikipedia", url: BANKURA_URL, snippet: "terracotta handicraft" },
    { title: "Weather today", url: "https://weather.example.com/", snippet: "rain" },
    { title: "Bankura horse", url: "http://plain.example.org/x", snippet: "not https" },
  ];
  const r = research.rankHits(hits, "Bankura", "India handicraft toys");
  assert.deepEqual(r.map((h) => h.url), [BANKURA_URL, "https://blog.example.com/a"]);
});

test("passages keep only the sentences that name the topic, with their neighbours, within the budget", () => {
  const p = research.passagesAbout(BANKURA_PAGE, "Bankura", "India handicraft toys", 1800);
  assert.ok(p.length >= 1);
  assert.ok(p.join(" ").includes("Panchmura"));
  assert.ok(!p.join(" ").includes("weather follows"), p.join(" | "));
  assert.equal(research.passagesAbout(BANKURA_PAGE, "Kinnal", "India handicraft toys", 1800).length, 0);
  const tight = research.passagesAbout(BANKURA_PAGE, "Bankura", "India handicraft toys", 60);
  assert.equal(tight.length, 1);
});

test("a fact is kept only when its quote is on the page, it names the topic and its figures are in the quote", () => {
  const sources = [{ n: 1, url: BANKURA_URL, title: "Bankura horse", passages: research.passagesAbout(BANKURA_PAGE, "Bankura", "India handicraft toys", 1800) }];
  const good = { source: 1, quote: "It received a GI tag in 2018.", fact: "The Bankura horse received a GI tag in 2018." };
  assert.deepEqual(research.findingProblems(good, sources, "Bankura"), []);
  assert.match(research.findingProblems({ ...good, quote: "It received a GI tag in 2017 after a long wait." }, sources, "Bankura")[0], /not in SOURCE 1 word for word/);
  assert.match(research.findingProblems({ ...good, fact: "The Bankura horse received a GI tag in 2017." }, sources, "Bankura")[0], /2017, which the quote does not/);
  assert.match(research.findingProblems({ ...good, fact: "It received a geographical indication tag." }, sources, "Bankura")[0], /must name Bankura/);
  assert.match(research.findingProblems({ ...good, source: 4 }, sources, "Bankura")[0], /does not exist/);
  // punctuation and case differences in the quote do not matter, but it must be a whole sentence (not a table row)
  assert.deepEqual(research.findingProblems({ ...good, quote: "it received a GI-tag in 2018." }, sources, "Bankura"), []);
  assert.match(research.findingProblems({ ...good, quote: "It received a GI tag in 2018" }, sources, "Bankura")[0], /whole sentence/);
});

test("research: a made-up quote is sent back once, verified facts are saved, a topic with no readable page gets none", async () => {
  const dir = mkdtempSync(join(tmpdir(), "site-research-"));
  const prompts = [];
  let tries = 0;
  const deps = {
    search: async (q) => /Bankura/.test(q) ? [{ title: "Bankura horse - Wikipedia", url: BANKURA_URL, snippet: "terracotta" }] : [{ title: "Kinnal - shop", url: "https://www.amazon.in/kinnal", snippet: "Kinnal" }],
    read: async (url) => { assert.equal(url, BANKURA_URL); return BANKURA_PAGE; },
    chat: async (req) => {
      assert.equal(req.schema.name, "research_facts");
      assert.ok(!JSON.stringify(req.schema.schema).includes('"x-'));
      prompts.push(req.messages[1].content);
      if (tries++ === 0) return reply({ facts: [
        { source: 1, quote: "The Bankura horse is a terracotta horse made in Panchmura in Bankura district, West Bengal.", fact: "The Bankura horse is a terracotta horse made in Panchmura, West Bengal." },
        { source: 1, quote: "Bankura horses were first made in 1650 by royal order.", fact: "Bankura horses were first made in 1650." },
      ] });
      return reply({ facts: [{ source: 1, quote: "It received a GI tag in 2018.", fact: "The Bankura horse received a GI tag in 2018." }] });
    },
  };
  const r = await research.runResearch({ topics: ["Bankura", "Kinnal"], context: "India handicraft toys", contentDir: dir, checked: "2026-11-17" }, deps);
  assert.equal(r.calls, 2);
  assert.match(prompts[0], /TOPIC: Bankura[\s\S]*SOURCE 1: Bankura horse - Wikipedia/);
  assert.match(prompts[1], /not in SOURCE 1 word for word/);
  const [bankura, kinnal] = r.results;
  assert.equal(bankura.findings.length, 2);
  assert.ok(bankura.findings.every((f) => f.url === BANKURA_URL));
  assert.equal(kinnal.findings.length, 0);
  const md = readFileSync(join(dir, "research.md"), "utf8");
  assert.match(md, /## Bankura \(checked 2026-11-17\)/);
  assert.match(md, /Source: \[Bankura horse - Wikipedia\]\(https:\/\/en\.wikipedia\.org\/wiki\/Bankura_horse\)/);
  assert.ok(!md.includes("Kinnal"), "a topic without facts adds nothing to the FACTS");
  assert.ok(!md.includes("1650"));
  assert.deepEqual(research.foundTopics(research.loadResearch(dir)), ["Bankura"]);
});

test("context words and the search context come from the site name", () => {
  assert.equal(research.contextFromName("India's Handicraft Toys"), "India Handicraft Toys");
  assert.deepEqual(research.contextWords("India Handicraft Toys"), ["handicraft", "toy"]);
});

// --- the pipeline with --research ---------------------------------------------------------------------------------

const FACTS = `# Research
- Channapatna toys (Wikipedia): https://en.wikipedia.org/wiki/Channapatna_toys
`;
const SPEC = "# India's Handicraft Toys — test\n## Pages\n1. `index.html` — home\n2. `wooden.html` — wooden toys\n3. `sources.html` — every source, with the date it was checked\n4. `about.html` — purpose\n";
const SRC = [{ label: "Channapatna toys: Wikipedia", url: "https://en.wikipedia.org/wiki/Channapatna_toys" }];
const page = (slug, extra = {}) => ({
  title: `Handicraft toys: ${slug} page`, description: `A ${slug} page about Indian handicraft toys and what the sources say about them.`,
  h1: `Handicraft toys (${slug})`, intro: "Channapatna toys are wooden toys made in Karnataka, and this page summarises what the sources say.",
  sections: [{ heading: "What the sources say", paragraphs: ["Channapatna toys are made from wood, according to Wikipedia."], bullets: [slug === "wooden" ? "Not yet sourced: Bankura" : "More to come"] }],
  sources: slug === "about" ? [] : SRC, ...extra,
});
const sourcesJson = { title: "Sources for this site", description: "Every source used on this site, grouped by page, with the facts still waiting for a source.", h1: "Sources", intro: "Each link supports the page it is listed under and was read from the research notes.", sections: [{ heading: "Pending research", paragraphs: ["No source yet for some topics."], bullets: ["Artisan numbers"] }] };

test("--research looks up the names without a source, writes again the pages that name them and lists the research on the sources page", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "site-pipe-research-"));
  const log = [];
  const deps = {
    search: async () => [{ title: "Bankura horse - Wikipedia", url: BANKURA_URL, snippet: "terracotta toy" }],
    read: async () => BANKURA_PAGE,
    chat: async (req) => {
      const user = req.messages.find((m) => m.role === "user").content;
      if (req.schema.name === "research_facts") { log.push("research"); return reply({ facts: [{ source: 1, quote: "It received a GI tag in 2018.", fact: "The Bankura horse received a GI tag in 2018." }] }); }
      if (req.schema.name === "sources_page") { log.push("sources"); return reply(sourcesJson); }
      const slug = /slug "(\w+)"/.exec(user)[1];
      log.push(slug);
      if (slug === "wooden" && user.includes("# Automated research")) {
        assert.match(user, /The Bankura horse received a GI tag in 2018/);
        assert.match(user, /sourced facts about Bankura/);
        return reply(page("wooden", {
          sections: [{ heading: "Terracotta horses", paragraphs: ["The Bankura horse received a GI tag in 2018, according to Wikipedia."] }],
          sources: [...SRC, { label: "Bankura horse: Wikipedia", url: BANKURA_URL }],
        }));
      }
      return reply(page(slug));
    },
  };
  const r = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 1, research: true, today: "2026-11-17" }, deps);
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.deepEqual(r.researched, [{ topic: "Bankura", facts: 1 }]);
  assert.deepEqual(log.filter((x) => x === "wooden").length, 2, log.join(","));
  assert.ok(log.indexOf("research") < log.lastIndexOf("wooden"));
  const html = readFileSync(join(outDir, "sources.html"), "utf8");
  assert.match(html, /Found by automated research[\s\S]*Bankura: Bankura horse - Wikipedia \(checked 2026-11-17\)/);
  assert.ok(!/Named on this site, no source yet/.test(html), "Bankura now has a source");
  assert.match(readFileSync(join(outDir, "wooden.html"), "utf8"), /GI tag in 2018/);
  assert.match(readFileSync(r.reportPath, "utf8"), /## Research in this run[\s\S]*Bankura: 1 fact\(s\) kept/);

  // a second run keeps every page (each was written knowing the research) and looks nothing up again
  log.length = 0;
  const again = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 1, research: true }, deps);
  assert.equal(again.ok, true, JSON.stringify(again.problems));
  assert.deepEqual(log, []);
});

test("a page saved before research named a topic found since: the next build writes it again (no --research needed)", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "site-pipe-research2-"));
  const seen = [];
  const chat = async (req) => {
    if (req.schema.name === "sources_page") return reply(sourcesJson);
    const slug = /slug "(\w+)"/.exec(req.messages[1].content)[1];
    seen.push(slug);
    return reply(page(slug));
  };
  await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0 }, { chat });
  await research.runResearch({ topics: ["Bankura"], context: "India handicraft toys", contentDir: join(outDir, "content"), checked: "2026-11-17" }, {
    search: async () => [{ title: "Bankura horse - Wikipedia", url: BANKURA_URL, snippet: "terracotta toy" }],
    read: async () => BANKURA_PAGE,
    chat: async () => reply({ facts: [{ source: 1, quote: "It received a GI tag in 2018.", fact: "The Bankura horse received a GI tag in 2018." }] }),
  });
  seen.length = 0;
  const r = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0 }, { chat });
  assert.deepEqual(seen, ["wooden"], "only the page that names Bankura is written again");
  assert.ok(existsSync(join(outDir, "content", "research-used.json")));
  assert.equal(r.pages.find((p) => p.slug === "wooden").attempts, 1);
});

test("--research on saved pages looks the names up first, so the page naming them is written once", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "site-pipe-research3-"));
  const log = [];
  const chat = async (req) => {
    if (req.schema.name === "research_facts") { log.push("research"); return reply({ facts: [{ source: 1, quote: "It received a GI tag in 2018.", fact: "The Bankura horse received a GI tag in 2018." }] }); }
    if (req.schema.name === "sources_page") return reply(sourcesJson);
    const slug = /slug "(\w+)"/.exec(req.messages[1].content)[1];
    log.push(slug);
    return reply(page(slug));
  };
  const web = { search: async () => [{ title: "Bankura horse - Wikipedia", url: BANKURA_URL, snippet: "terracotta toy" }], read: async () => BANKURA_PAGE };
  await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 0 }, { chat });
  log.length = 0;
  const r = await pipe.runSitePipeline({ spec: SPEC, facts: FACTS, outDir, maxFixRounds: 1, research: true }, { chat, ...web });
  assert.deepEqual(log, ["research", "wooden"], log.join(","));
  assert.deepEqual(r.researched, [{ topic: "Bankura", facts: 1 }]);
});

test("a page that names the place but not the site's subject (the city, a film) is skipped, and the encyclopedia finds the craft", async () => {
  const dir = mkdtempSync(join(tmpdir(), "site-research-subject-"));
  const CITY = "https://en.wikipedia.org/wiki/Varanasi", FILM = "https://en.wikipedia.org/wiki/Varanasi_(film)", CRAFT = "https://en.wikipedia.org/wiki/Varanasi_lacquerware";
  const pages = {
    [CITY]: "Varanasi is a city on the Ganges. Varanasi has many temples and ghats.",
    [FILM]: "Varanasi is a 2027 film. Varanasi was shot in the city.",
    [CRAFT]: "Varanasi lacquerware toys are made of wood and coloured with lac. The craft of Varanasi toys is centuries old.",
  };
  const read = [];
  const r = await research.runResearch({ topics: ["Varanasi"], context: "India Handicraft Toys", contentDir: dir, checked: "2026-11-17" }, {
    search: async () => [{ title: "Varanasi - Wikipedia", url: CITY, snippet: "city" }, { title: "Varanasi (film)", url: FILM, snippet: "film" }],
    encyclopedia: async (q) => { assert.match(q, /Varanasi handicraft toy/); return [{ title: "Varanasi lacquerware", url: CRAFT, snippet: "lacquerware toys" }]; },
    read: async (u) => { read.push(u); return pages[u]; },
    chat: async (req) => {
      assert.match(req.messages[1].content, /SOURCE 1: Varanasi lacquerware/);
      assert.ok(!/SOURCE 2/.test(req.messages[1].content), "the city and film pages are not sources");
      return reply({ facts: [{ source: 1, quote: "Varanasi lacquerware toys are made of wood and coloured with lac.", fact: "Varanasi lacquerware toys are wooden toys coloured with lac." }] });
    },
  });
  assert.equal(read[0], CRAFT, "the hit naming the subject is read first");
  assert.equal(r.results[0].findings.length, 1);
  assert.ok(r.results[0].tried.some((t) => /names Varanasi but not India Handicraft Toys/.test(t.note)));
});

test("a miscopied source URL gets the exact URL from the facts in its error", () => {
  const allowed = pipe.allowedUrls("PDF: https://www.bis.gov.in/wp-content/uploads/2020/03/Toy_QC_order.pdf and https://en.wikipedia.org/wiki/Kinnal");
  const p = pipe.sourceProblems({ sources: [{ label: "x", url: "https://www.bis.gov.in/wp-content/uploads/2020/03/Toy_QCO_order.pdf" }, { label: "y", url: "https://example.com/made-up" }] }, allowed);
  assert.match(p[0], /the facts have "https:\/\/www\.bis\.gov\.in\/wp-content\/uploads\/2020\/03\/Toy_QC_order\.pdf"/);
  assert.match(p[1], /not a URL in the facts file/);
});
