/**
 * US0193: trending cookies dashboard — which of the shop's cookies are in demand, from chatbot captures and paid orders,
 * next to the worldwide trends the owner approved (src/data/trending.json, US01519). Ranks drive production and
 * marketing; the ranking source is configurable (captures, paid orders, or both).
 */
import { APPROVED_SKUS } from "../../src/catalog.ts";
import { storefrontTrending, type Trend } from "../../src/lib/trending.ts";
import type { CapturedOrder } from "../tools/llm-chatbot/workflow.ts";

export type RankingSource = "captured" | "paid" | "both";
export interface DemandRow { sku: string; name: string; packs: number; orders: number; rank: number }

/** Shop cookies ranked by demand (packs, then orders); cookies with no demand are left out. */
export function rankDemand(orders: readonly CapturedOrder[], source: RankingSource = "both"): DemandRow[] {
  const use = orders.filter((o) => source === "both" || (source === "paid" ? o.status === "paid" : true));
  const by = new Map<string, { packs: number; orders: number }>();
  for (const o of use) { const r = by.get(o.intake.sku) ?? { packs: 0, orders: 0 }; r.packs += o.intake.quantity; r.orders += 1; by.set(o.intake.sku, r); }
  return [...by].sort((a, b) => b[1].packs - a[1].packs || b[1].orders - a[1].orders || a[0].localeCompare(b[0]))
    .map(([sku, r], i) => ({ sku, name: APPROVED_SKUS.find((s) => s.id === sku)?.name ?? sku, packs: r.packs, orders: r.orders, rank: i + 1 }));
}

export interface TrendingDashboard { source: RankingSource; demand: DemandRow[]; worldwide: { title: string; ourCookies: string[] }[] }

export function trendingDashboard(orders: readonly CapturedOrder[], trends: readonly Trend[], source: RankingSource = "both"): TrendingDashboard {
  return { source, demand: rankDemand(orders, source), worldwide: storefrontTrending(trends, 6).map((t) => ({ title: t.title, ourCookies: t.ourCookies })) };
}
