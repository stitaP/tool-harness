// US0175 — `npm run refund:intake:check`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RefundDesk } from "../services/orders/src/refund-intake.ts";
import { TestGateway } from "../src/modules/payments.ts";

const now = new Date("2026-11-22T12:00:00Z");
function paidOrder() {
  const g = new TestGateway(); const pi = g.createIntent("ORD-2001", 64000); g.confirm(pi.id, "success@upi");
  return { g, info: { order_id: "ORD-2001", payment_id: pi.id, lines: [{ sku: "SKU-003", quantity: 2 }] } };
}

test("refund intake: a refund on a Delight Chocoflow order returns refund context only (no order, no money)", () => {
  const { g, info } = paidOrder(); const desk = new RefundDesk(g);
  const r = desk.capture({ order_id: "ORD-2001", sku: "SKU-003", quantity: 1, reason: "box arrived crushed" }, info, "chat-9", now);
  assert.ok(!("errors" in r));
  if ("errors" in r) return;
  assert.equal(r.status, "pending_approval"); assert.equal(r.amount_paise, 32000);
  assert.equal(g.get(info.payment_id).status, "paid", "no money moved");
  assert.equal(desk.pending().length, 1);
});

test("refund intake: money goes back only after a named person approves", () => {
  const { g, info } = paidOrder(); const desk = new RefundDesk(g);
  const r = desk.capture({ order_id: "ORD-2001", reason: "wrong flavour" }, info, "chat-9", now) as { id: string };
  assert.throws(() => desk.execute(r.id), /needs a person's approval/);
  assert.throws(() => desk.decide(r.id, "approved", " "), /must be named/);
  desk.decide(r.id, "approved", "owner");
  assert.equal(desk.execute(r.id).status, "refunded");
  assert.equal(g.get(info.payment_id).status, "refunded");
});

test("refund intake: unknown orders, missing reasons and too many packs are refused", () => {
  const { g, info } = paidOrder(); const desk = new RefundDesk(g);
  const bad = desk.capture({ order_id: "ORD-9999", reason: "x" }, undefined, "chat-1", now);
  assert.ok("errors" in bad && bad.errors.some((e) => /no paid order/.test(e)) && bad.errors.some((e) => /reason/.test(e)));
  const many = desk.capture({ order_id: "ORD-2001", sku: "SKU-003", quantity: 5, reason: "all stale" }, info, "chat-1", now);
  assert.ok("errors" in many && many.errors.some((e) => /more packs than were ordered/.test(e)));
});
