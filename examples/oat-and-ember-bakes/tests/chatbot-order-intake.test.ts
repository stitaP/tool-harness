// US0171 — `npm run validate:chatbot-order-intake`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHATBOT_TOOLS, validateOrderIntake } from "../packages/chatbot/src/schemas/order-intake.ts";

test("order intake: a complete chat order validates against the owner catalog", () => {
  const r = validateOrderIntake({ sku: "SKU-001", quantity: 2, fulfilment: "delivery", pincode: "530000", customer_name: "Asha", phone: "+91 98765 43210" }, "chat-1");
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.intake, { session_id: "chat-1", sku: "SKU-001", quantity: 2, fulfilment: "delivery", pincode: "530000", customer_name: "Asha", phone: "9876543210" });
});

test("order intake: the bot may not set prices or payment, and bad details are refused", () => {
  const r = validateOrderIntake({ sku: "SKU-999", quantity: 0, fulfilment: "delivery", customer_name: "A", phone: "12345", price: 1 }, "chat-2");
  assert.equal(r.ok, false);
  if (!r.ok) {
    for (const m of [/may not set price/, /unknown cookie SKU-999/, /quantity/, /6-digit pincode/, /customer_name/, /Indian mobile/]) assert.ok(r.errors.some((e) => m.test(e)), String(m));
  }
  assert.equal(validateOrderIntake({ sku: "SKU-003", quantity: 1, fulfilment: "pickup", customer_name: "Ravi", phone: "9123456780" }, "chat-3").ok, true);
});

test("order intake: the LLM's tool schemas list only catalog SKUs and no price field", () => {
  const order = CHATBOT_TOOLS[0].function.parameters;
  assert.deepEqual([...order.properties.sku.enum], ["SKU-001", "SKU-002", "SKU-003", "SKU-004", "SKU-005", "SKU-006"]);
  assert.ok(!("price" in order.properties) && !("amount" in order.properties));
  assert.match(CHATBOT_TOOLS[1].function.description, /never return money/);
});
