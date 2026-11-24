// US0191 (`npm test -- chatbotOrder`) and US0192 (`npm test -- chatbotRefund`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatbotWorkflow } from "../harness/tools/llm-chatbot/workflow.ts";

const now = () => new Date("2026-11-22T12:00:00Z");
const call = (name: string, args: object) => ({ function: { name, arguments: JSON.stringify(args) } });
const order = { sku: "SKU-001", quantity: 2, fulfilment: "delivery", pincode: "530000", customer_name: "Asha", phone: "9876543210" };

test("chatbotOrder: a chat order becomes a captured order pending payment and starts the CRM and ERP workflows", () => {
  const w = new ChatbotWorkflow(now);
  const r = w.handle(call("capture_order", order), "chat-1");
  assert.equal(r.ok, true); assert.equal(r.ref, "CB-00001");
  assert.match(r.reply, /2 × Ragi Chocolate Cookies, ₹440 \(GST included\)/);
  assert.equal(w.orders[0].status, "pending_payment"); assert.equal(w.orders[0].source, "chatbot");
  assert.deepEqual(w.events.map((e) => `${e.system}:${e.type}`), ["crm:customer.upsert", "erp:sales_order.draft"]);
  assert.equal(w.gateway.get(w.orders[0].payment_id).amount_paise, 44000);
});

test("chatbotOrder: a paid chat order is marked ready for the bridge; bad or unknown tool calls are refused", () => {
  const w = new ChatbotWorkflow(now);
  w.handle(call("capture_order", order), "chat-1");
  assert.throws(() => w.markPaid("CB-00001"), /not paid/);
  w.gateway.confirm(w.orders[0].payment_id, "success@upi");
  assert.equal(w.markPaid("CB-00001").status, "paid");
  assert.equal(w.handle(call("capture_order", { ...order, price: 1 }), "chat-2").ok, false);
  assert.equal(w.handle(call("delete_everything", {}), "chat-2").ok, false);
  assert.equal(w.handle({ function: { name: "capture_order", arguments: "{oops" } }, "chat-2").ok, false);
});

test("chatbotRefund: a captured refund waits for approval and shows on the dashboard; approval returns the money", () => {
  const w = new ChatbotWorkflow(now);
  w.handle(call("capture_order", order), "chat-1");
  w.gateway.confirm(w.orders[0].payment_id, "success@upi"); w.markPaid("CB-00001");
  const r = w.handle(call("capture_refund", { order_id: "CB-00001", reason: "packet arrived open" }), "chat-1");
  assert.equal(r.ok, true); assert.match(r.reply, /no money moves until it is approved/);
  assert.equal(w.metrics().pending_refunds, 1);
  assert.equal(w.gateway.get(w.orders[0].payment_id).status, "paid");
  const done = w.decideRefund(r.ref!, "approved", "owner");
  assert.equal(done.status, "refunded");
  assert.deepEqual(w.metrics(), { captured_orders: 1, paid_orders: 1, pending_refunds: 0, refunded_paise: 44000 });
  assert.ok(w.events.some((e) => e.type === "refund.paid"));
});

test("chatbotRefund: refunds for unpaid orders are refused and the approval step cannot be disabled", () => {
  const w = new ChatbotWorkflow(now);
  w.handle(call("capture_order", order), "chat-1");
  assert.equal(w.handle(call("capture_refund", { order_id: "CB-00001", reason: "changed my mind" }), "chat-1").ok, false);
  assert.throws(() => w.disableApproval(), /cannot be disabled/);
});
