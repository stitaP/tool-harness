import { test } from "node:test";
import assert from "node:assert/strict";
import { OrderHub, customerStage } from "../src/modules/orderHub.ts";
import { checkClaim, ClaimDesk } from "../src/modules/payClaims.ts";
import { Notifier, messageFor } from "../src/modules/notify.ts";

test("order hub: one timeline per order, references link back to the order, staff-only events hidden from customers", () => {
  const h = new OrderHub();
  h.add("WEB-00004", "placed", "Order placed", { at: new Date("2026-11-24T10:00:00Z") });
  h.add("WEB-00004", "screenshot", "Screenshot SC-0001", { ref: "SC-0001", at: new Date("2026-11-24T10:05:00Z") });
  h.add("WEB-00004", "paid", "Paid", { ref: "432918765012", at: new Date("2026-11-24T10:06:00Z") });
  h.add("WEB-00004", "note", "Finance checked the amount", { public: false, at: new Date("2026-11-24T10:06:30Z") });
  h.add("WEB-00004", "ticket", "Ticket T-00003", { ref: "T-00003", at: new Date("2026-11-24T11:00:00Z") });
  assert.deepEqual(h.timeline("WEB-00004").map((e) => e.kind), ["placed", "screenshot", "paid", "note", "ticket"]);
  assert.equal(h.timeline("WEB-00004", { publicOnly: true }).some((e) => e.kind === "note"), false);
  assert.equal(h.orderOf("432918765012"), "WEB-00004"); assert.equal(h.orderOf("T-00003"), "WEB-00004"); assert.equal(h.orderOf("nope"), undefined);
  h.link("WEB-00004", "ticket", "T-00003");
  assert.deepEqual(h.linked("WEB-00004").ticket, ["T-00003"]);
  assert.throws(() => h.add("X-1", "note", "x"), /not an order id/);
});

test("customer stage follows payment, delivery and refund", () => {
  assert.equal(customerStage({ status: "pending_payment" }).label, "Waiting for payment");
  assert.equal(customerStage({ status: "paid", fulfilment: "delivery" }, { status: "packed" }).step, 2);
  assert.equal(customerStage({ status: "paid" }, { status: "out_for_delivery" }).label, "Out for delivery");
  assert.equal(customerStage({ status: "paid" }, { status: "delivered" }).step, 4);
  assert.equal(customerStage({ status: "paid" }, { status: "delivered" }, { status: "executed" }).label, "Refunded");
});

test("screenshot claims: a matching success screen has no problems; wrong amount, failed, reused UTR are flagged", () => {
  const o = { total: 860, order_id: "WEB-00004" };
  assert.deepEqual(checkClaim({ utr: "432918765012", amount: 860, status: "success", payee_vpa: "oatember@ptys" }, o, new Set(), "oatember@ptys"), []);
  const p = checkClaim({ utr: "432918765012", amount: 500, status: "failed", payee_vpa: "other@ybl" }, o, new Set(["432918765012"]), "oatember@ptys");
  assert.equal(p.length, 4);
  assert.match(checkClaim({ utr: null, amount: null, status: "unknown" }, o, new Set()).join("|"), /no 12-digit UTR.*no amount.*does not say/);
  const d = new ClaimDesk();
  const c = d.add("WEB-00004", { utr: "432918765012", amount: 860, status: "success" }, "sc1.png", []);
  assert.throws(() => d.decide(c.id, "rejected", "Farah"), /needs a note/);
  d.decide(c.id, "confirmed", "Farah");
  assert.throws(() => d.decide(c.id, "confirmed", "Farah"), /already confirmed/);
  const n = d.add("WEB-00005", { utr: null, amount: 380, status: "success" }, "sc2.png", ["no 12-digit UTR found on the screenshot"]);
  assert.throws(() => d.decide(n.id, "confirmed", "Farah"), /without a UTR/);
  assert.equal(d.open().length, 1);
});

test("notifier: in-app always, Telegram after the customer starts the bot, paid WhatsApp stays off unless turned on", async () => {
  const sent: any[] = [];
  const fake = (async (url: string, init?: any) => {
    if (url.includes("/getUpdates")) return new Response(JSON.stringify({ ok: true, result: [{ update_id: 7, message: { text: "/start AbC123xyz", chat: { id: 555 } } }, { update_id: 8, message: { text: "/start unknown99", chat: { id: 6 } } }] }));
    sent.push({ url, body: init?.body ? JSON.parse(init.body) : null }); return new Response(JSON.stringify({ ok: true }));
  }) as typeof fetch;
  const n = new Notifier({ telegramToken: "t0k", telegramBot: "oatember_bot", telegramApi: "http://tg", whatsappToken: "w", whatsappPhoneId: "1", whatsappOn: false }, fake);
  assert.equal(n.channels().telegram.free, true); assert.equal(n.channels().whatsapp.free, false); assert.equal(n.channels().whatsapp.on, false);
  assert.equal(n.telegramLink("WEB-00004", "AbC123xyz"), "https://t.me/oatember_bot?start=AbC123xyz");
  assert.deepEqual(await n.pollTelegram(), ["WEB-00004"]);
  n.setContact({ order_id: "WEB-00004", phone: "9876543210", whatsapp: true, email: "a@example.com" });
  const out = await n.send("WEB-00004", messageFor("paid", { order_id: "WEB-00004" }, { utr: "432918765012" }));
  assert.deepEqual(out.map((m) => m.channel), ["inapp", "telegram", "email"]);   // no WhatsApp: it costs money and is off
  assert.equal(sent.at(-1).body.chat_id, "555"); assert.match(sent.at(-1).body.text, /UTR 432918765012/);
  assert.equal(n.forOrder("WEB-00004").length, 4);   // the welcome on Telegram + 3
  assert.match(messageFor("out_for_delivery", { order_id: "WEB-00004" }, { code: "5479", van: "EV-01" }), /code is 5479/);
});
