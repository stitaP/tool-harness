// US0176 — run by `npm test -- upiDirect`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { UpiDirectProvider, orderRef, refValid, upiLink, type UpiConfig } from "../src/modules/upi.ts";
import { parseStatement, reconcile } from "../src/modules/statement.ts";
import { ChatbotWorkflow } from "../harness/tools/llm-chatbot/workflow.ts";
import { Bridge } from "../services/bridges/medusa-to-erpnext.ts";

const cfg: UpiConfig = { payee_vpa: "oatandember@examplebank", payee_name: "Oat & Ember Bakes", merchant_category_code: "5462", ref_prefix: "CC", link_valid_hours: 24, amount_match_window_hours: 48 };
const now = () => new Date("2026-11-22T10:00:00Z");

test("upiDirect: each order gets a UPI link with the company UPI ID, the exact amount and a checked order reference", () => {
  const p = new UpiDirectProvider(cfg, now);
  const a = p.createIntent("SO-1", 44000);
  assert.equal(a.ref, "CC-00001-1"); assert.ok(refValid(a.ref)); assert.equal(refValid("CC-00001-2"), false);
  assert.equal(a.link, "upi://pay?pa=oatandember%40examplebank&pn=Oat%20%26%20Ember%20Bakes&am=440.00&cu=INR&tn=Order%20CC-00001-1&tr=CC-00001-1&mc=5462");
  assert.equal(p.createIntent("SO-1", 44000).id, a.id, "one link per order");
  assert.equal(orderRef("CC", 42), "CC-00042-4");
});

test("upiDirect: live links are refused until the owner sets the real UPI ID", () => {
  const owner = JSON.parse(readFileSync(new URL("../config/payments/upi.json", import.meta.url), "utf8"));
  assert.equal(owner.payee_vpa, "TODO_OWNER");
  assert.throws(() => upiLink(owner, "CC-00001-1", 1000), /UPI ID is not set/);
});

const HDFC = `Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
22/11/26,UPI-ASHA K-asha@okaxis-412345678901-CC-00001-1 cookies,0000412345678901,22/11/26,,440.00,10440.00
22/11/26,UPI-RAVI-ravi@ybl-498765432109-PAYMENT FROM PHONE,0000498765432109,22/11/26,,320.00,10760.00
22/11/26,NEFT CR-SOMEONE-INVOICE 77,N3261234567,22/11/26,,5000.00,15760.00
22/11/26,ELECTRICITY BILL,,22/11/26,1200.00,,14560.00`;

test("upiDirect: an HDFC statement marks the referenced order paid, flags an amount-only match and lists the rest", () => {
  const p = new UpiDirectProvider(cfg, now);
  const a = p.createIntent("SO-1", 44000);
  const b = p.createIntent("SO-2", 32000);
  const rows = parseStatement(HDFC);
  assert.equal(rows.length, 3, "the debit row is ignored");
  assert.equal(rows[0].utr, "412345678901"); assert.deepEqual(rows[0].refs, ["CC-00001-1"]);
  const r = reconcile(p, rows);
  assert.deepEqual(r.paid.map((x) => x.payment.order_id), ["SO-1"]);
  assert.equal(p.get(a.id).paid_utr, "412345678901");
  assert.deepEqual(r.probable.map((x) => x.payment.order_id), ["SO-2"], "₹320 without a reference: owner confirms");
  assert.equal(p.get(b.id).status, "created");
  assert.match(r.unmatched[0].why, /no pending order/);
  assert.equal(reconcile(p, rows).paid.length, 0, "running the same statement again pays nothing twice");
});

test("upiDirect: SBI and ICICI layouts, squeezed references and a wrong amount", () => {
  const sbi = `Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance
22 Nov 2026,22 Nov 2026,BY TRANSFER-UPI/CR/412300001111/CUST/CC000022/,TRANSFER FROM 4123,,"1,280.00","20,000.00"`;
  const icici = `S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )
1,22/11/2026,22/11/2026,-,UPI/412399998888/CC-00001-1/okicici,0,400.00,1000`;
  const p = new UpiDirectProvider(cfg, now);
  p.createIntent("SO-A", 44000); p.createIntent("SO-B", 128000);
  const s = parseStatement(sbi);
  assert.deepEqual(s[0].refs, ["CC-00002-2"]); assert.equal(s[0].credit_paise, 128000);
  assert.deepEqual(reconcile(p, s).paid.map((x) => x.payment.order_id), ["SO-B"]);
  const i = reconcile(p, parseStatement(icici));
  assert.match(i.unmatched[0].why, /₹400 received for ₹440/);
});

test("upiDirect: one bank credit cannot pay two orders, and refunds are recorded with the owner's UTR after approval", () => {
  const p = new UpiDirectProvider(cfg, now);
  const a = p.createIntent("SO-1", 44000), b = p.createIntent("SO-2", 44000);
  p.markPaid(a.id, "412345678901", "manual");
  assert.throws(() => p.markPaid(b.id, "412345678901", "manual"), /already paid another order/);
  assert.throws(() => p.refund(b.id, 100, "X"), /only a paid payment/);
  assert.equal(p.refund(a.id, 22000, "REF412300009999").status, "partially_refunded");
});

test("upiDirect: the chatbot, bridge and refund desk work with direct UPI", () => {
  const p = new UpiDirectProvider(cfg, now);
  const w = new ChatbotWorkflow(now, p);
  const r = w.handle({ function: { name: "capture_order", arguments: JSON.stringify({ sku: "SKU-006", quantity: 1, fulfilment: "pickup", customer_name: "Asha", phone: "9876543210" }) } }, "chat-1");
  assert.match(r.reply, /Pay by UPI to confirm: upi:\/\/pay\?pa=oatandember%40examplebank&.*am=230\.00/);
  const o = w.orders[0];
  p.markPaid(o.payment_id, "412300001234", "statement", 23000);
  w.markPaid(o.order_id);
  const so = new Bridge(JSON.parse(readFileSync(new URL("../services/bridges/mapping.json", import.meta.url), "utf8")))
    .toSalesOrder({ id: o.order_id, created_at: now().toISOString(), customer: { name: "Asha", phone: "9876543210" }, fulfilment: "pickup", lines: [{ sku: "SKU-006", quantity: 1 }] }, p.get(o.payment_id));
  assert.equal(so?.grand_total, 230);
  const rf = w.handle({ function: { name: "capture_refund", arguments: JSON.stringify({ order_id: o.order_id, reason: "broken pack" }) } }, "chat-1");
  assert.equal(w.decideRefund(rf.ref!, "approved", "owner").status, "approved", "approved, waiting for the owner to send it from the bank app");
  assert.equal(w.refunds.execute(rf.ref!, "REF412300005555").status, "refunded");
  assert.equal(p.get(o.payment_id).refunds[0].utr, "REF412300005555");
});
