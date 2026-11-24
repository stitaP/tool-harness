/**
 * US01515: daily production packaging and fulfilment facts.
 *
 * Owner-approved daily production target: 600 packets per day, split into
 * 100 packets per SKU across the six owner-approved SKUs (owner data given
 * 2026-11-18, .stitap/design/design-2026-11-18/source.md).
 */

/** Daily production packaging and fulfilment target: 600 packets per day. */
export const PRODUCTION_DAILY_TARGET = 600;

/** Packets per SKU target: 100 packets per SKU. */
export const PRODUCTION_TARGET_PER_SKU = 100;

/** Number of owner-approved SKUs the daily target is split across. */
export const PRODUCTION_APPROVED_SKU_COUNT = 6;

export interface DailyProductionTarget {
  packetsPerDay: number;
  perSkuPackets: number;
  skuCount: number;
}

export interface DailyProductionRecord {
  date: string; // YYYY-MM-DD
  actualPackets: number;
  dispatchedPackets: number;
  defectPackets: number;
}

export interface DailyProductionState {
  target: DailyProductionTarget;
  records: DailyProductionRecord[];
}

export const DEFAULT_DAILY_PRODUCTION_TARGET: DailyProductionTarget = {
  packetsPerDay: PRODUCTION_DAILY_TARGET,
  perSkuPackets: PRODUCTION_TARGET_PER_SKU,
  skuCount: PRODUCTION_APPROVED_SKU_COUNT,
};

export function dailyTargetTotal(t: DailyProductionTarget = DEFAULT_DAILY_PRODUCTION_TARGET): number {
  return t.packetsPerDay;
}

export function perSkuTargetTotal(t: DailyProductionTarget = DEFAULT_DAILY_PRODUCTION_TARGET): number {
  return t.perSkuPackets * t.skuCount;
}

export function variance(actualPackets: number, target: DailyProductionTarget = DEFAULT_DAILY_PRODUCTION_TARGET): number {
  return actualPackets - target.packetsPerDay;
}

export function recordFor(date: string, actualPackets: number, dispatchedPackets = 0, defectPackets = 0): DailyProductionRecord {
  return { date, actualPackets, dispatchedPackets, defectPackets };
}

export function isFulfilled(record: DailyProductionRecord, target: DailyProductionTarget = DEFAULT_DAILY_PRODUCTION_TARGET): boolean {
  const produced = record.actualPackets - record.defectPackets;
  const dispatched = record.dispatchedPackets;
  return produced >= target.packetsPerDay && dispatched >= produced;
}

export function createDailyProductionState(): DailyProductionState {
  return { target: DEFAULT_DAILY_PRODUCTION_TARGET, records: [] };
}
