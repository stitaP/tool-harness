// US01520 — run by `npm test -- search`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIndex, milletSearch, search } from "../src/lib/search.ts";

test("search: millet cookies are found from the recipes (ragi, foxtail, jowar, bajra)", () => {
  const millet = buildIndex().filter((d) => d.millet).map((d) => d.sku.id);
  assert.deepEqual(millet, ["SKU-001", "SKU-004", "SKU-005"]);
  assert.deepEqual(milletSearch().map((r) => r.id).sort(), ["SKU-001", "SKU-004", "SKU-005"]);
  assert.deepEqual(milletSearch().find((r) => r.id === "SKU-001")?.millets, ["ragi", "finger millet"]);
});

test("search: the owner's own phrases find the right cookie", () => {
  assert.deepEqual(search("Ragi Chocolate cookie").map((s) => s.id), ["SKU-001"]);
  assert.deepEqual(search("Butterscotch Millets cookie").map((s) => s.id), ["SKU-005"]);
  assert.deepEqual(search("Mango Malt cookie").map((s) => s.id), ["SKU-004"]);
});

test("search: filters for millet, eggless and price work together", () => {
  assert.deepEqual(search("chocolate", { millet: true }).map((s) => s.id), ["SKU-001"]);
  assert.deepEqual(search("cookies", { millet: true, maxPriceInr: 210 }).map((s) => s.id).sort(), ["SKU-004", "SKU-005"]);
  assert.ok(search("cookies", { eggless: true }).length >= 1);
  assert.deepEqual(search("pistachio"), []);
});
