import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FOUNDERS_STORY_SUMMARY,
  PRODUCTION_AND_QUALITY,
  PACKAGING_AND_FULFILMENT,
  SHIPPING_AND_SUPPORT,
} from "../src/operations.ts";

test("founders story summary is captured from owner-approved facts", () => {
  assert.ok(FOUNDERS_STORY_SUMMARY.length > 0);
  assert.match(FOUNDERS_STORY_SUMMARY, /November 2026/);
  assert.match(FOUNDERS_STORY_SUMMARY, /Meera and Kabir/);
  assert.match(FOUNDERS_STORY_SUMMARY, /Visakhapatnam/);
  assert.match(FOUNDERS_STORY_SUMMARY, /100% eggless/);
  assert.match(FOUNDERS_STORY_SUMMARY, /zero artificial preservatives/);
});

test("production and quality process is captured from owner-approved facts", () => {
  assert.ok(PRODUCTION_AND_QUALITY.bakingMethod.length > 0);
  assert.match(PRODUCTION_AND_QUALITY.bakingMethod, /temperature-controlled convection deck ovens/);
  assert.equal(PRODUCTION_AND_QUALITY.restingPeriodHours, 12);
  assert.match(PRODUCTION_AND_QUALITY.qualityNote, /enrobing or core-filling/);
});

test("packaging and fulfilment facts are captured from owner-approved facts", () => {
  assert.ok(PACKAGING_AND_FULFILMENT.packaging.length > 0);
  assert.match(PACKAGING_AND_FULFILMENT.packaging, /food-grade, heat-sealed barrier pouches and rigid gift boxes/);
});

test("shipping threshold is free above INR 599 and flat INR 60 below", () => {
  assert.equal(PACKAGING_AND_FULFILMENT.freeShippingAboveInr, 599);
  assert.equal(PACKAGING_AND_FULFILMENT.flatShippingFeeBelowInr, 60);
});

test("dispatch within 24 hours across India", () => {
  assert.equal(SHIPPING_AND_SUPPORT.dispatchWindowHours, 24);
  assert.equal(SHIPPING_AND_SUPPORT.dispatchWindowAcrossIndia, true);
});

test("customer support details are captured from owner-approved facts", () => {
  assert.equal(SHIPPING_AND_SUPPORT.supportEmail, "hello@oatandember.in");
  assert.equal(SHIPPING_AND_SUPPORT.supportPhone, "+91 90000 12345");
});
