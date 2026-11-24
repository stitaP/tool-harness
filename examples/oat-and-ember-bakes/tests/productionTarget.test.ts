import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PRODUCTION_DAILY_TARGET,
  PRODUCTION_TARGET_PER_SKU,
  PRODUCTION_DAILY_TARGET_BY_SKU,
  PRODUCTION_DAILY_TARGET_TOTAL,
} from "../src/productionTarget.ts";
import { APPROVED_SKUS } from "../src/catalog.ts";

test("daily production target is the owner-approved 600 packets per day", () => {
  assert.equal(PRODUCTION_DAILY_TARGET, 600);
  assert.equal(PRODUCTION_DAILY_TARGET_TOTAL, 600);
});

test("per-SKU production target is the owner-approved 100 packets per SKU", () => {
  assert.equal(PRODUCTION_TARGET_PER_SKU, 100);
});

test("each of the six owner-approved SKUs has a target of 100 packets", () => {
  assert.equal(APPROVED_SKUS.length, 6);
  for (const sku of APPROVED_SKUS) {
    assert.equal(PRODUCTION_DAILY_TARGET_BY_SKU[sku.id], 100);
  }
});

test("daily production target aligns with the owner-approved catalog", () => {
  const total = APPROVED_SKUS.reduce(
    (sum, sku) => sum + (PRODUCTION_DAILY_TARGET_BY_SKU[sku.id] ?? 0),
    0,
  );
  assert.equal(total, PRODUCTION_DAILY_TARGET);
});
