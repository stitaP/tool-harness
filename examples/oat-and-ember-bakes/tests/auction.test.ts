// US01521 — run by `npm test -- auction`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ReverseAuction, auctionModule } from "../src/modules/auction.ts";

const T = Date.parse("2026-11-22T10:00:00Z"), MIN = 60_000;
const mk = () => new ReverseAuction("Sprouted ragi flour (per kg)", T, 30 * MIN, ["Vendor A", "Vendor B", "Vendor C"], { minStepInr: 0.5, extendWithinMs: 2 * MIN, extendByMs: 2 * MIN, reservePriceInr: 70 });

test("auction: bids push the price down, each beating the best by the minimum step", () => {
  const a = mk();
  assert.throws(() => a.bid("Vendor A", 80, T - MIN), /scheduled/);
  a.bid("Vendor A", 80, T + MIN);
  a.bid("Vendor B", 79, T + 2 * MIN);
  assert.throws(() => a.bid("Vendor C", 78.8, T + 3 * MIN), /at least ₹0.5 below/);
  a.bid("Vendor C", 68, T + 4 * MIN);
  assert.equal(a.best()?.vendor, "Vendor C");
  assert.equal(a.state, "open");
});

test("auction: a late bid extends the close, then the lowest bid under the reserve wins", () => {
  const a = mk();
  a.bid("Vendor A", 75, T + MIN);
  a.bid("Vendor B", 69, T + 29 * MIN);
  assert.equal(a.closesAt, T + 31 * MIN, "extended by 2 minutes");
  assert.equal(a.tick(T + 30 * MIN), "open");
  assert.equal(a.tick(T + 31 * MIN), "closed");
  assert.deepEqual(a.result(), { winner: "Vendor B", priceInr: 69, reason: "lowest bid" });
  assert.deepEqual(a.events.map((e) => e.type), ["opened", "bid", "bid", "extended", "closed"]);
});

test("auction: unqualified vendors are refused and a best price above the reserve wins nothing", () => {
  const a = mk();
  assert.throws(() => a.bid("Vendor Z", 60, T + MIN), /not qualified/);
  a.bid("Vendor A", 75, T + MIN);
  a.tick(T + 31 * MIN);
  assert.match(a.result().reason, /above the reserve/);
});

test("auction: the module can be switched off", () => {
  const a = mk();
  auctionModule.enabled = false;
  try {
    assert.throws(() => mk(), /switched off/);
    assert.throws(() => a.bid("Vendor A", 75, T + MIN), /switched off/);
  } finally { auctionModule.enabled = true; }
});
