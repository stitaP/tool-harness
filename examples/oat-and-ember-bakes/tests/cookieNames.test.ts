// US01513 — run by the card's check: `npm test -- cookieNames` (every test name contains "cookieNames").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APPROVED_SKUS } from "../src/catalog.ts";
import { REPLACED_COOKIE_NAMES, customerFacingName, lookupCookieName, replacedNamesIn } from "../src/lib/cookieNames.ts";

const data = JSON.parse(readFileSync(new URL("../src/data/cookies.json", import.meta.url), "utf8"));

test("cookieNames: a search for an old name says it was replaced and lists the current range", () => {
  const r = lookupCookieName("badam cookies");
  assert.equal(r.status, "replaced");
  if (r.status !== "replaced") return;
  assert.equal(r.name, "Badam Cookies");
  assert.deepEqual(r.current, APPROVED_SKUS.map((s) => s.name));
  assert.match(r.message, /no longer made/);
});

test("cookieNames: current catalog names are found as they are (case and plural tolerant)", () => {
  const r = lookupCookieName("  ragi chocolate cookie ");
  assert.equal(r.status, "current");
  if (r.status === "current") assert.equal(r.sku.id, "SKU-001");
  assert.equal(lookupCookieName("Coconut cookies").status, "unknown");
});

test("cookieNames: customer-facing names are always the catalog names, never an old one", () => {
  for (const s of APPROVED_SKUS) {
    assert.equal(customerFacingName(s.id), s.name);
    assert.deepEqual(replacedNamesIn(s.name), [], `${s.name} must not count as a replaced name`);
  }
  assert.throws(() => customerFacingName("SKU-999"));
});

test("cookieNames: a text that still uses an old name is caught; current names are not", () => {
  assert.deepEqual(replacedNamesIn("Try our Ragi Chocolate Cookies and Strawberry Cookies"), []);
  assert.deepEqual(replacedNamesIn("Fresh milk cookies and vanilla cookies today"), ["Vanilla Cookies", "Milk Cookies"]);
});

test("cookieNames: the JSON data matches the code and invents no mapping", () => {
  assert.deepEqual(data.replaced_names, [...REPLACED_COOKIE_NAMES]);
  assert.equal(data.mapping, null);
});
