/**
 * REUSE FIRST (US0418): copied from the owner's earlier project
 * <tool-harness>/examples/oat-and-ember-bakes/src/modules/finance.ts
 * (US0201: the finance team's daily summary). Prices include 18% GST, so the
 * GST inside a total is total × 18 / 118. Structure kept; names adapted to
 * DineFlow POS bills where used by dayClose.ts.
 */
export interface SaleLine { order_id: string; total_inr: number; status: "paid" | "pending_payment" | "refunded"; refunded_inr?: number; date: string }
export interface DailySummary { date: string; orders: number; paid: number; pending: number; grossInr: number; refundsInr: number; netInr: number; gstInr: number; pendingInr: number }

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** The GST inside a GST-inclusive amount. */
export function gstIncluded(grossInr: number, ratePct = 18): number { return r2((grossInr * ratePct) / (100 + ratePct)); }

export function dailySummary(lines: readonly SaleLine[], date: string): DailySummary {
  const day = lines.filter((l) => l.date === date);
  const received = day.filter((l) => l.status === "paid" || l.status === "refunded");
  const grossInr = r2(received.reduce((a, l) => a + l.total_inr, 0));
  const refundsInr = r2(day.reduce((a, l) => a + (l.refunded_inr ?? 0), 0));
  const pending = day.filter((l) => l.status === "pending_payment");
  const netInr = r2(grossInr - refundsInr);
  return { date, orders: day.length, paid: day.filter((l) => l.status === "paid").length, pending: pending.length, grossInr, refundsInr, netInr, gstInr: gstIncluded(netInr), pendingInr: r2(pending.reduce((a, l) => a + l.total_inr, 0)) };
}
