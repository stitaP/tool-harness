import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup, dist, story } from "./helpers.mjs";

test("goldfish review: EGM personas review cards with no earlier context, comment, report, and resolve with --apply", async () => {
  const { goldfishReview, loadEgm, egmRoot } = await import(dist("kanban/goldfish.js"));
  const egm = loadEgm(egmRoot());
  assert.match(egm.persona("implementation_readiness"), /Implementation Readiness Goldfish/);
  assert.match(egm.standard("implementation-readiness-standard"), /Zero-Decision Rule/);
  const t = await setup("kanban:\n  enforce_commit_keys: false\n");
  try {
    const K = t.rt.kanban;
    const c = story(K, { title: "Waiter table map", cwd: t.work, files: ["src/waiter.ts"] });
    K.update(c.key, { body: "USER STORY\nAs a waiter I want a table map.\n\nSTEPS\n1. Build it.", acceptance: ["map works"], test_cmd: "node --test tests/waiter.test.mjs" });
    const seen = [];
    const fake = async (system, user) => {
      seen.push({ system, user });
      if (/You are the Elephant/.test(system)) return JSON.stringify({ decisions: [{ finding: "vague step", action: "PROPOSE FIX", reason: "name the file and function" }], acceptance: ["GET /api/waiter/tables lists 24 tables with area and state"], test_cases: ["24 tables seeded -> 24 rows"] });
      return JSON.stringify({ findings: [{ severity: "Major", scope: "STEPS", finding: "\"Build it\" leaves every design choice to the implementer", guidance: "list the file, the exported functions and the route" }] });
    };
    const r = await goldfishReview(t.rt, { card: c.key, resolve: true, apply: true }, fake);
    assert.equal(r.reviewed, 2);                                   // implementation readiness + codebase details
    assert.ok(seen.every((x) => !/Elephant/.test(x.system) ? /Goldfish/.test(x.system) && /Mode: REVIEW/.test(x.system) : true));
    assert.ok(seen.some((x) => /Zero-Decision Rule/.test(x.system)));  // the EGM standard is in the reviewer's prompt
    assert.ok(seen.every((x) => x.user.includes("Waiter table map")));
    const card = K.get(c.key);
    assert.ok(card.comments.some((k) => /Goldfish review/.test(k.text) && /Build it/.test(k.text)));
    assert.deepEqual(card.acceptance, ["GET /api/waiter/tables lists 24 tables with area and state"]);
    assert.match(card.body, /GOLDFISH REVIEW CHANGES/);
    assert.equal(r.resolutions[0].applied, true);
    const md = readFileSync(r.report, "utf8");
    assert.match(md, /Action items/); assert.match(md, /Elephant-Goldfish Model \(Apache-2\.0\)/);
  } finally { await t.close(); }
});
