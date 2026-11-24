// US01518 — run by the card's check: `npm test -- checkout` (every test name contains "checkout").
// Owner data (spec line 38): free shipping on orders above ₹599, flat ₹60 below ₹599.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isFreeShipping, shippingFeeFor, shippingRule } from "../src/modules/checkout.ts";

const config = JSON.parse(readFileSync(new URL("../src/config/shipping.json", import.meta.url), "utf8"));

test("checkout: orders above ₹599 ship free", () => {
  for (const total of [600, 599.01, 1200, 5000]) {
    assert.equal(shippingFeeFor(total), 0, `₹${total}`);
    assert.equal(isFreeShipping(total), true, `₹${total}`);
  }
});

test("checkout: orders below ₹599 pay the flat ₹60", () => {
  for (const total of [1, 150, 450, 598.99]) {
    assert.equal(shippingFeeFor(total), 60, `₹${total}`);
    assert.equal(isFreeShipping(total), false, `₹${total}`);
  }
});

test("checkout: an order of exactly ₹599 is not 'above ₹599', so it pays shipping", () => {
  assert.equal(shippingFeeFor(599), 60);
  assert.equal(isFreeShipping(599), false);
});

test("checkout: the rule comes from the shipping config with the owner's numbers", () => {
  assert.deepEqual(shippingRule, { freeShippingAboveInr: 599, flatShippingFeeBelowInr: 60, currency: "INR" });
  assert.equal(config.shipping.freeShippingAboveInr, shippingRule.freeShippingAboveInr);
  assert.equal(config.shipping.flatShippingFeeBelowInr, shippingRule.flatShippingFeeBelowInr);
});
