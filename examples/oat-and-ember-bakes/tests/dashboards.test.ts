// US0193 (`npm test -- trendingDashboard`) and US0195 (`npm test -- crmDashboard`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rankDemand } from "../harness/dashboards/trending.ts";
import { crmDashboard, leadsFromChatbot, type CrmRecord } from "../harness/dashboards/crm.ts";
import type { CapturedOrder } from "../harness/tools/llm-chatbot/workflow.ts";

const o = (sku: string, quantity: number, status: "pending_payment" | "paid" = "pending_payment") =>
  ({ order_id: `X-${sku}-${quantity}`, intake: { session_id: "s", sku, quantity, fulfilment: "pickup", customer_name: "T", phone: "9000000000" }, amount_paise: 1, payment_id: "p", status, source: "chatbot" }) as CapturedOrder;

test("trendingDashboard: three cookies with chatbot orders are ranked by captured demand", () => {
  const rows = rankDemand([o("SKU-002", 1), o("SKU-005", 4), o("SKU-001", 2), o("SKU-005", 1)]);
  assert.deepEqual(rows.map((r) => [r.rank, r.sku, r.packs, r.orders]), [[1, "SKU-005", 5, 2], [2, "SKU-001", 2, 1], [3, "SKU-002", 1, 1]]);
  assert.equal(rows[0].name, "Crunchy Millet Cookies — Butterscotch");
});

test("trendingDashboard: the ranking source can be paid orders only", () => {
  assert.deepEqual(rankDemand([o("SKU-002", 9), o("SKU-004", 1, "paid")], "paid").map((r) => r.sku), ["SKU-004"]);
});

test("crmDashboard: leads, retailers, distributors, follow-ups and pipeline from CRM records", () => {
  const recs: CrmRecord[] = [
    { kind: "lead", name: "Cafe Sample Nagar", status: "Contacted", pipeline_stage: "Qualified", next_follow_up: "2026-11-20" },
    { kind: "retailer", name: "MVP Supermart", status: "Active", pipeline_stage: "Closed Won" },
    { kind: "distributor", name: "Coastal Foods", status: "Negotiation", pipeline_stage: "Negotiation", next_follow_up: "2026-11-25" },
    { kind: "lead", name: "Lost Lead", status: "Lost", pipeline_stage: "Closed Lost", next_follow_up: "2026-11-01" },
  ];
  const d = crmDashboard(recs, "2026-11-22");
  assert.deepEqual(d.counts, { lead: 2, retailer: 1, distributor: 1 });
  assert.equal(d.pipeline.Qualified, 1); assert.equal(d.winRate, 0.5);
  assert.deepEqual(d.followUpsDue.map((f) => f.name), ["Cafe Sample Nagar"], "closed records and future dates are not due");
  assert.equal(d.byStatus.lead.Contacted, 1);
  assert.throws(() => crmDashboard([{ ...recs[0], pipeline_stage: "Bogus" as never }], "2026-11-22"), /unknown pipeline stage/);
});

test("crmDashboard: chatbot customers become website leads once each", () => {
  const ev = [{ at: "", system: "crm" as const, type: "customer.upsert", ref: "9111111111" }, { at: "", system: "crm" as const, type: "customer.upsert", ref: "9111111111" }];
  const leads = leadsFromChatbot(ev, []);
  assert.equal(leads.length, 1); assert.equal(leads[0].source, "Website"); assert.equal(leads[0].pipeline_stage, "New");
  assert.equal(leadsFromChatbot(ev, leads).length, 0);
});
