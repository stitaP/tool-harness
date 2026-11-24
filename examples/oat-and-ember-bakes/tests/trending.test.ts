// US01519 — run by `npm test -- trending`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { storefrontTrending, type Trend } from "../src/lib/trending.ts";
const loadTrends = (): Trend[] => JSON.parse(readFileSync(new URL("../src/data/trending.json", import.meta.url), "utf8")).trends;

test("trending: nothing is shown until the owner approves a trend (approved list enforced)", () => {
  const trends = loadTrends();
  assert.ok(trends.length >= 6, "many worldwide trends are proposed");
  assert.ok(trends.every((t) => t.approved === false && t.source.startsWith("https://")), "proposals with sources, none approved yet");
  assert.deepEqual(storefrontTrending(trends), []);
});

test("trending: approved trends appear by rank, capped, with the shop's matching cookies", () => {
  const trends: Trend[] = loadTrends().map((t) => ({ ...t, approved: ["berry", "brookie", "banana"].includes(t.id) }));
  const shown = storefrontTrending(trends, 2);
  assert.deepEqual(shown.map((s) => s.id), ["brookie", "berry"]);
  assert.deepEqual(shown[0].ourCookies, ["Delight Chocoflow Cookies"]);
  assert.deepEqual(shown[1].ourCookies, ["Strawberry Cookies"]);
  assert.deepEqual(storefrontTrending(trends, 10).find((s) => s.id === "banana")?.ourCookies, []);
});
