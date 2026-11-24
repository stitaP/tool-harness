/**
 * US0195: CRM and sales pipeline dashboard — leads, retailers, distributors, follow-ups and the pipeline, using the stages
 * of the ERPNext CRM forms (erpnext/crm/*.json, US0157). Chatbot customers (CRM "customer.upsert" events from US0191)
 * become website leads so chatbot-triggered opportunities appear in the pipeline.
 * TODO_OWNER: follow-up cadence (default: due when the date is today or earlier) and the real retailer/distributor lists.
 */
import type { WorkflowEvent } from "../tools/llm-chatbot/workflow.ts";

export const PIPELINE = ["New", "Qualified", "Proposal", "Negotiation", "Closed Won", "Closed Lost"] as const;
export type Stage = (typeof PIPELINE)[number];
export interface CrmRecord { kind: "lead" | "retailer" | "distributor"; name: string; status: string; pipeline_stage: Stage; next_follow_up?: string; source?: string }

export interface CrmDashboard {
  counts: Record<CrmRecord["kind"], number>;
  pipeline: Record<Stage, number>;
  byStatus: Record<CrmRecord["kind"], Record<string, number>>;
  followUpsDue: { name: string; kind: string; due: string }[];
  chatbotLeads: number;
  winRate: number | null;   // Closed Won / (Closed Won + Closed Lost)
}

/** Leads for chatbot customers that are not in the CRM yet (one per phone number). */
export function leadsFromChatbot(events: readonly WorkflowEvent[], existing: readonly CrmRecord[]): CrmRecord[] {
  const known = new Set(existing.map((r) => r.name));
  const phones = [...new Set(events.filter((e) => e.system === "crm" && e.type === "customer.upsert").map((e) => e.ref))];
  return phones.filter((p) => !known.has(`Chat customer ${p}`)).map((p) => ({ kind: "lead", name: `Chat customer ${p}`, status: "Open", pipeline_stage: "New", source: "Website" }));
}

export function crmDashboard(records: readonly CrmRecord[], today: string): CrmDashboard {
  const counts = { lead: 0, retailer: 0, distributor: 0 };
  const pipeline = Object.fromEntries(PIPELINE.map((s) => [s, 0])) as Record<Stage, number>;
  const byStatus = { lead: {}, retailer: {}, distributor: {} } as Record<CrmRecord["kind"], Record<string, number>>;
  for (const r of records) {
    counts[r.kind]++;
    if (!PIPELINE.includes(r.pipeline_stage)) throw new Error(`${r.name}: unknown pipeline stage ${r.pipeline_stage}`);
    pipeline[r.pipeline_stage]++;
    byStatus[r.kind][r.status] = (byStatus[r.kind][r.status] ?? 0) + 1;
  }
  const followUpsDue = records.filter((r) => r.next_follow_up && r.next_follow_up <= today && !r.pipeline_stage.startsWith("Closed"))
    .map((r) => ({ name: r.name, kind: r.kind, due: r.next_follow_up! })).sort((a, b) => a.due.localeCompare(b.due));
  const closed = pipeline["Closed Won"] + pipeline["Closed Lost"];
  return { counts, pipeline, byStatus, followUpsDue, chatbotLeads: records.filter((r) => r.name.startsWith("Chat customer ")).length, winRate: closed ? pipeline["Closed Won"] / closed : null };
}
