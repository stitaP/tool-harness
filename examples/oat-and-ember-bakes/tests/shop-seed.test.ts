// US0172 — `npm run shop:seed:check`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSeed, checkSeed } from "../apps/shop/src/admin/seed.ts";
import { FSSAI_LICENCE_PLACEHOLDER, GSTIN_PLACEHOLDER } from "../src/legalPlaceholder.ts";

test("shop seed: exactly the six owner SKUs, at the owner MRPs in paise, GST included", () => {
  const seed = buildSeed();
  assert.deepEqual(seed.map((p) => p.variants[0].sku), ["SKU-001", "SKU-002", "SKU-003", "SKU-004", "SKU-005", "SKU-006"]);
  assert.equal(seed[0].title, "Ragi Chocolate Cookies"); assert.equal(seed[0].variants[0].prices[0].amount, 22000);
  assert.equal(seed[0].handle, "ragi-chocolate-cookies"); assert.equal(seed[0].collection, "Oat & Ember Bakes");
  assert.deepEqual(checkSeed(seed, [GSTIN_PLACEHOLDER, FSSAI_LICENCE_PLACEHOLDER]), []);
});

test("shop seed: an extra SKU, a wrong price or a placeholder identifier is caught", () => {
  const seed = buildSeed();
  seed[1].variants[0].prices[0].amount = 1;
  seed.push({ ...seed[0], handle: "x", variants: [{ title: "x", sku: "SKU-777", prices: [{ currency_code: "inr", amount: 100 }] }] });
  (seed[2].metadata as Record<string, unknown>).note = `FSSAI ${FSSAI_LICENCE_PLACEHOLDER}`;
  const p = checkSeed(seed, [GSTIN_PLACEHOLDER, FSSAI_LICENCE_PLACEHOLDER]);
  assert.ok(p.some((x) => /expected 6 products/.test(x)));
  assert.ok(p.some((x) => /SKU-777 is not in the owner catalog/.test(x)));
  assert.ok(p.some((x) => /SKU-002 price differs/.test(x)));
  assert.ok(p.some((x) => /placeholder identifier/.test(x)));
});
