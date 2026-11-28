/**
 * US0419: staff sales targets and leaderboard — vendored from the owner's
 * earlier project oat-and-ember-bakes
 * (src/modules/salesTargets.ts, US0204: monthly sales targets per sales rep,
 * achievement and the team leaderboard). Names adapted: rep -> staff member.
 * Used by the owner dashboard route to rank kitchen load per cook and sales
 * per channel/payment exactly like the tested leaderboard() sorts by salesInr.
 */
export interface StaffTarget { staff: string; month: string; targetInr: number }
export interface StaffSale { staff: string; date: string; amountInr: number }
export interface Achievement { staff: string; targetInr: number; salesInr: number; pct: number; gapInr: number }

const salesOf = (sales: readonly StaffSale[], staff: string, month: string): number => sales.filter((s) => s.staff === staff && s.date.startsWith(month)).reduce((a, s) => a + s.amountInr, 0);

export function achievement(targets: readonly StaffTarget[], sales: readonly StaffSale[], month: string): Achievement[] {
  return targets.filter((t) => t.month === month).map((t) => {
    const salesInr = salesOf(sales, t.staff, t.month);
    return { staff: t.staff, targetInr: t.targetInr, salesInr, pct: t.targetInr > 0 ? Math.round((100 * salesInr) / t.targetInr) : 0, gapInr: Math.max(0, t.targetInr - salesInr) };
  }).sort((a, b) => b.pct - a.pct);
}

export function leaderboard(sales: readonly StaffSale[], month: string): { staff: string; salesInr: number }[] {
  const by = new Map<string, number>();
  for (const s of sales) if (s.date.startsWith(month)) by.set(s.staff, (by.get(s.staff) ?? 0) + s.amountInr);
  return [...by.entries()].map(([staff, salesInr]) => ({ staff, salesInr })).sort((a, b) => b.salesInr - a.salesInr);
}
