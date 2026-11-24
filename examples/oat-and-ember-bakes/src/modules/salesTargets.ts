/**
 * US0204: monthly sales targets per sales rep, achievement and the team leaderboard.
 */
export interface RepTarget { rep: string; month: string; targetInr: number }
export interface RepSale { rep: string; date: string; amountInr: number }
export interface Achievement { rep: string; targetInr: number; salesInr: number; pct: number; gapInr: number }

const salesOf = (sales: readonly RepSale[], rep: string, month: string): number => sales.filter((s) => s.rep === rep && s.date.startsWith(month)).reduce((a, s) => a + s.amountInr, 0);

export function achievement(targets: readonly RepTarget[], sales: readonly RepSale[], month: string): Achievement[] {
  return targets.filter((t) => t.month === month).map((t) => {
    const salesInr = salesOf(sales, t.rep, month);
    return { rep: t.rep, targetInr: t.targetInr, salesInr, pct: t.targetInr > 0 ? Math.round((100 * salesInr) / t.targetInr) : 0, gapInr: Math.max(0, t.targetInr - salesInr) };
  }).sort((a, b) => b.pct - a.pct);
}

export function leaderboard(sales: readonly RepSale[], month: string): { rep: string; salesInr: number }[] {
  const by = new Map<string, number>();
  for (const s of sales) if (s.date.startsWith(month)) by.set(s.rep, (by.get(s.rep) ?? 0) + s.amountInr);
  return [...by.entries()].map(([rep, salesInr]) => ({ rep, salesInr })).sort((a, b) => b.salesInr - a.salesInr);
}
