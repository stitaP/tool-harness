// US0174 — `npm run bridge:medusa-erpnext:test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Bridge, type ShopOrder } from "../services/bridges/medusa-to-erpnext.ts";
import { TestGateway } from "../src/modules/payments.ts";

const mapping = JSON.parse(readFileSync(new URL("../services/bridges/mapping.json", import.meta.url), "utf8"));
const order: ShopOrder = { id: "ORD-1001", created_at: "2026-11-22T10:00:00Z", customer: { name: "Asha", phone: "9876543210" }, fulfilment: "delivery", pincode: "530000",
  lines: [{ sku: "SKU-001", quantity: 2 }, { sku: "SKU-006", quantity: 1 }] };

test("bridge: an unpaid order creates no ERPNext sales order", () => {
  const g = new TestGateway(); const b = new Bridge(mapping);
  const pi = g.createIntent(order.id, 67000);
  assert.equal(b.toSalesOrder(order, pi), null);
  assert.equal(b.toSalesOrder(order, g.confirm(pi.id, "failure@upi")), null);
});

test("bridge: a paid order becomes one Sales Order with catalog items, GST-inclusive rates and the payment reference", () => {
  const g = new TestGateway(); const b = new Bridge(mapping);
  const pi = g.createIntent(order.id, 67000); g.confirm(pi.id, "success@upi");
  const so = b.toSalesOrder(order, g.get(pi.id))!;
  assert.equal(so.doctype, "Sales Order"); assert.equal(so.po_no, "ORD-1001"); assert.equal(so.grand_total, 670);
  assert.deepEqual(so.items.map((i) => [i.item_code, i.qty, i.rate]), [["SKU-001", 2, 220], ["SKU-006", 1, 230]]);
  assert.equal(so.delivery_date, "2026-11-24"); assert.equal(so.custom_payment_ref, pi.id); assert.equal(so.taxes_included, true);
  assert.equal(b.toSalesOrder(order, g.get(pi.id)), null, "bridged once; a retry creates nothing");
});

test("bridge: a payment that does not match the order total is refused", () => {
  const g = new TestGateway(); const b = new Bridge(mapping);
  const pi = g.createIntent(order.id, 50000); g.confirm(pi.id, "success@upi");
  assert.throws(() => b.toSalesOrder(order, g.get(pi.id)), /paid ₹500 but the order totals ₹670/);
});
