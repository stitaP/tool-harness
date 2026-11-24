// US01525 — run by the card's check: `npm test -- payments` (every test name contains "payments").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { READINESS, TestGateway, canGoLive, toPaise } from "../src/modules/payments.ts";

test("payments: the readiness checklist blocks going live until the owner inputs are done", () => {
  const r = canGoLive();
  assert.equal(r.live, false);
  assert.ok(r.missing.includes("licence") && r.missing.includes("bank_upi") && r.missing.includes("deployment"));
  assert.deepEqual(READINESS.filter((i) => i.owner_input).map((i) => i.id), ["licence", "bank_upi", "deployment"]);
  assert.equal(canGoLive(READINESS.map((i) => ({ ...i, status: "done" as const }))).live, true);
});

test("payments: a test UPI payment is created once per order and paid with the success VPA", () => {
  const g = new TestGateway(() => new Date("2026-11-22T10:00:00Z"));
  const a = g.createIntent("SO-0001", toPaise(220));
  assert.equal(a.amount_paise, 22000); assert.equal(a.mode, "test"); assert.equal(a.status, "created");
  assert.equal(g.createIntent("SO-0001", toPaise(220)).id, a.id, "retrying the same order returns the same payment");
  assert.equal(g.confirm(a.id, "success@upi").status, "paid");
  assert.throws(() => g.confirm(a.id, "success@upi"), /already paid/);
  assert.deepEqual(g.events.map((e) => e.type), ["intent.created", "payment.paid"]);
});

test("payments: a failed payment cannot be refunded; refunds never exceed what was paid", () => {
  const g = new TestGateway();
  const f = g.createIntent("SO-0002", 18000);
  assert.equal(g.confirm(f.id, "failure@upi").status, "failed");
  assert.throws(() => g.refund(f.id, 100), /only a paid payment/);
  const p = g.createIntent("SO-0003", 32000);
  g.confirm(p.id, "success@upi");
  assert.equal(g.refund(p.id, 12000).status, "partially_refunded");
  assert.throws(() => g.refund(p.id, 20001), /exceeds/);
  assert.equal(g.refund(p.id, 20000).status, "refunded");
});

test("payments: bad amounts are refused", () => {
  const g = new TestGateway();
  assert.throws(() => g.createIntent("SO-0004", 0), /positive whole number/);
  assert.throws(() => g.createIntent("SO-0005", 10.5), /positive whole number/);
});

test("payments: the licence status doc records the RBI figures, the test-mode decision and the owner inputs", () => {
  const doc = readFileSync(new URL("../docs/payments/licence-status.md", import.meta.url), "utf8");
  for (const s of ["₹15 crore", "₹25 crore", "test mode only", "TODO_OWNER", "instead of Razorpay"]) assert.ok(doc.includes(s), s);
});
