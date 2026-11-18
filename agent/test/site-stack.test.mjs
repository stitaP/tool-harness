// Stack choice: the catalog shortlist, the model's pick from it, and the harness's fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const stack = await import(new URL("../dist/site/stack.js", import.meta.url));

const packsDir = mkdtempSync(join(tmpdir(), "packs-"));
for (const d of ["astro-adapter", "nuxt-adapter", "payload-model", "strapi-model"]) mkdirSync(join(packsDir, d));
const entry = (id, content) => ({ id, title: id, category: "website", framework: "x", status: "adapted", license: "MIT", upstream: "u", source: { type: "create", command: "c", creates: "x" }, ...(content ? { content } : {}) });
const CATALOG = [
  entry("site-astro", { role: "frontend", fits: ["content", "blog"], reads: ["cms-payload", "cms-strapi"], memory_mb: 900, looks: "Tailwind theme", adapter: "astro-adapter" }),
  entry("site-nuxt", { role: "frontend", fits: ["content"], reads: ["cms-strapi"], memory_mb: 1400, looks: "Nuxt UI", adapter: "nuxt-adapter" }),
  entry("site-noadapter", { role: "frontend", fits: ["content"], reads: ["cms-payload"], memory_mb: 100, looks: "x", adapter: "missing" }),
  entry("cms-payload", { role: "cms", fits: ["content", "blog", "store"], memory_mb: 1200, looks: "admin UI", adapter: "payload-model" }),
  entry("cms-strapi", { role: "cms", fits: ["content", "blog"], memory_mb: 700, looks: "admin UI", adapter: "strapi-model" }),
  entry("shop", null),
];
const SPEC = "# India's Handicraft Toys — test\n## Pages\n1. `index.html` — home with key facts\n2. `crafts.html` — crafts in a filterable grid\n3. `sources.html` — every source\n";
const reply = (o) => ({ content: JSON.stringify(o), finishReason: "stop", usage: { input: 1, output: 1 }, model: "x" });

test("only packs with a content adapter are offered, paired when the front-end reads the CMS and both fit the memory budget", () => {
  const packs = stack.contentPacks(CATALOG, packsDir);
  assert.deepEqual(packs.map((p) => p.id), ["site-astro", "site-nuxt", "cms-payload", "cms-strapi"]);
  const sl = stack.shortlist(packs, "content", 2200);
  assert.deepEqual(sl.pairs.map(([f, c]) => `${f.id}+${c.id}`), ["site-astro+cms-payload", "site-astro+cms-strapi", "site-nuxt+cms-strapi"]);
  assert.deepEqual(stack.shortlist(packs, "content", 1800).pairs.map(([f, c]) => `${f.id}+${c.id}`), ["site-astro+cms-strapi"]);
  assert.equal(stack.siteKind(SPEC), "content");
  assert.equal(stack.siteKind("A shop: product pages, cart and checkout with payment, order tracking"), "store");
});

test("the model picks from the shortlist (schema enum); a pair that does not work is sent back, then the harness falls back", async () => {
  const seen = [];
  const good = await stack.chooseStack({ spec: SPEC, catalog: CATALOG, packsDir, budgetMb: 4000 }, { chat: async (req) => {
    seen.push(req);
    return reply({ frontend: "site-nuxt", cms: "cms-strapi", reason: "Nuxt UI looks polished and reads Strapi, which suits a content site." });
  } });
  assert.equal(good.by, "model");
  assert.equal(`${good.frontend}+${good.cms}`, "site-nuxt+cms-strapi");
  const props = seen[0].schema.schema.properties;
  assert.deepEqual(props.frontend.enum, ["site-astro", "site-nuxt"]);
  assert.deepEqual(props.cms.enum, ["cms-payload", "cms-strapi"]);

  let calls = 0;
  const bad = await stack.chooseStack({ spec: SPEC, catalog: CATALOG, packsDir, budgetMb: 4000 }, { chat: async (req) => {
    calls++;
    if (calls === 2) assert.match(req.messages[1].content, /site-nuxt cannot read cms-payload/);
    return reply({ frontend: "site-nuxt", cms: "cms-payload", reason: "Nuxt with Payload would be a fine choice for this site." });
  } });
  assert.equal(calls, 2);
  assert.equal(bad.by, "fallback");
  assert.equal(`${bad.frontend}+${bad.cms}`, "site-astro+cms-strapi", "the lightest working pair");
  assert.match(bad.note, /cannot read/);
});

test("no pair fits: the error says why", async () => {
  await assert.rejects(stack.chooseStack({ spec: SPEC, catalog: CATALOG, packsDir, budgetMb: 500 }, { chat: async () => reply({}) }), /no front-end and CMS pair .* within 500 MB/);
});
