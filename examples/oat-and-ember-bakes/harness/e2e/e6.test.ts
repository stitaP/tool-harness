// US0196 — end-to-end check of the chatbot workflows and dashboards: `npm test -- e2eE6`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ChatbotWorkflow } from "../tools/llm-chatbot/workflow.ts";
import { Bridge } from "../../services/bridges/medusa-to-erpnext.ts";
import { trendingDashboard } from "../dashboards/trending.ts";
import { crmDashboard, leadsFromChatbot, type CrmRecord } from "../dashboards/crm.ts";
import { renderDashboards } from "../dashboards/render.ts";

const now = () => new Date("2026-11-22T12:00:00Z");
const call = (name: string, args: object) => ({ function: { name, arguments: JSON.stringify(args) } });
const mapping = JSON.parse(readFileSync(new URL("../../services/bridges/mapping.json", import.meta.url), "utf8"));
const trends = JSON.parse(readFileSync(new URL("../../src/data/trending.json", import.meta.url), "utf8")).trends.map((t: { id: string }) => ({ ...t, approved: t.id === "brookie" }));

test("e2eE6: chatbot order → payment → ERPNext sales order → trending and CRM dashboards", () => {
  const w = new ChatbotWorkflow(now); const bridge = new Bridge(mapping);
  const person = (phone: string) => ({ fulfilment: "pickup", customer_name: "Test", phone });
  w.handle(call("capture_order", { sku: "SKU-003", quantity: 3, ...person("9000000001") }), "t1");
  w.handle(call("capture_order", { sku: "SKU-001", quantity: 1, ...person("9000000002") }), "t2");
  w.handle(call("capture_order", { sku: "SKU-003", quantity: 1, ...person("9000000003") }), "t3");
  const o = w.orders[0];
  w.gateway.confirm(o.payment_id, "success@upi"); w.markPaid(o.order_id);
  const so = bridge.toSalesOrder({ id: o.order_id, created_at: now().toISOString(), customer: { name: "Test", phone: "9000000001" }, fulfilment: "pickup", lines: [{ sku: "SKU-003", quantity: 3 }] }, w.gateway.get(o.payment_id));
  assert.equal(so?.grand_total, 960);
  const t = trendingDashboard(w.orders, trends);
  assert.deepEqual(t.demand.map((d) => [d.sku, d.packs]), [["SKU-003", 4], ["SKU-001", 1]]);
  assert.deepEqual(trendingDashboard(w.orders, trends, "paid").demand.map((d) => d.sku), ["SKU-003"]);
  const crm: CrmRecord[] = [{ kind: "retailer", name: "Vizag Bakery Mart", status: "Negotiation", pipeline_stage: "Negotiation", next_follow_up: "2026-11-21" }];
  const all = [...crm, ...leadsFromChatbot(w.events, crm)];
  const c = crmDashboard(all, "2026-11-22");
  assert.equal(c.chatbotLeads, 3); assert.equal(c.pipeline.New, 3); assert.deepEqual(c.followUpsDue.map((f) => f.name), ["Vizag Bakery Mart"]);
  const html = renderDashboards(t, c, w.metrics());
  assert.match(html, /Delight Chocoflow Cookies/); assert.match(html, /Brookies/);
});

test("e2eE6: chatbot refund → pending on the dashboard → owner approves → refunded", () => {
  const w = new ChatbotWorkflow(now);
  w.handle(call("capture_order", { sku: "SKU-006", quantity: 2, fulfilment: "pickup", customer_name: "Test", phone: "9000000004" }), "t4");
  w.gateway.confirm(w.orders[0].payment_id, "success@upi"); w.markPaid(w.orders[0].order_id);
  const r = w.handle(call("capture_refund", { order_id: w.orders[0].order_id, reason: "stale biscuits" }), "t4");
  assert.equal(w.metrics().pending_refunds, 1);
  w.decideRefund(r.ref!, "approved", "owner");
  assert.deepEqual(w.metrics(), { captured_orders: 1, paid_orders: 1, pending_refunds: 0, refunded_paise: 46000 });
});
