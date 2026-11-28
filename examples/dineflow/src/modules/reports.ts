// US0435: Operational reporting inputs for the owner dashboard.
// Aggregates sales (by menu item and station), kitchen/cook performance,
// stock usage and wastage, and wait-time estimate accuracy.
// Sales come from the bills in src/modules/orders.ts / billing.ts; a line's
// revenue is its paid amount after discounts; add-ons count with their item.

import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Bill, BillItem } from './orders.ts';
import { standardPrepMinutes } from './kitchenWorkflow.ts';
// US0435: operational reporting inputs — sales by item/station, cook stats,
// stock usage/wastage, wait-time accuracy. Aggregations are pure functions over
// records so the owner dashboard can call them per reporting date.
import type { PrepTimeRecord } from './wait-time.ts';

export const REPORTS_FILE = 'reports.json';

// ---------------------------------------------------------------------------
// Reporting configuration (data/reports.json)
// ---------------------------------------------------------------------------

export interface ReportPeriod {
  id: string;
  label: string;
  /** ISO date (YYYY-MM-DD) the period starts on. TODO_OWNER: real reporting periods. */
  from: string;
  /** ISO date (YYYY-MM-DD) the period ends on. TODO_OWNER: real reporting periods. */
  to: string;
}

export interface ReportsConfig {
  /** TODO_OWNER: real sales and reporting periods. */
  periods: ReportPeriod[];
  /** TODO_OWNER: menu category mappings (menu category -> report group). */
  categoryMappings: Record<string, string>;
  /** TODO_OWNER: reporting date ranges for the daily close. */
  dailyClose: { startHour: number; endHour: number };
  /** TODO_OWNER: station and cook identifiers used in reports. */
  stations: string[];
  cooks: string[];
}

export function defaultReportsConfig(): ReportsConfig {
  return {
    periods: [],
    categoryMappings: {},
    dailyClose: { startHour: 0, endHour: 24 },
    stations: [],
    cooks: [],
  };
}

export function defaultDataDir(): string {
  return join(process.cwd(), 'data');
}

export function loadReportsConfig(dir: string = defaultDataDir()): ReportsConfig {
  const file = join(dir, REPORTS_FILE);
  if (!existsSync(file)) return defaultReportsConfig();
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  return { ...defaultReportsConfig(), ...parsed };
}

/** Write-to-temp-then-rename so a crash never leaves a half-written file. */
export function saveReportsConfig(config: ReportsConfig, dir: string = defaultDataDir()): ReportsConfig {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, REPORTS_FILE);
  const tmp = join(dir, `.${REPORTS_FILE}.tmp`);
  writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', 'utf8');
  renameSync(tmp, file);
  return config;
}

// ---------------------------------------------------------------------------
// 1. Sales by menu item and station
// ---------------------------------------------------------------------------

export interface DailySalesRow {
  itemId: string;
  station: string;
  qty: number;
  revenueInr: number;
}

/** Station a menu item is cooked at (from data/stations.json mapping). */
export function stationForItem(itemId: string, stationMap: Record<string, string> = {}): string {
  return stationMap[itemId] ?? 'unassigned';
}

function dayOf(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Aggregate paid bills for one day, grouped by menu item and station.
 * A line's revenue is its paid amount after discounts (lineTotal); add-ons
 * count with their item (they appear as their own bill lines with itemId).
 */
export function dailySales(
  bills: Bill[],
  date: string,
  stationMap: Record<string, string> = {},
): DailySalesRow[] {
  const rows = new Map<string, DailySalesRow>();
  for (const bill of bills) {
    if (bill.status !== 'paid') continue;
    if (dayOf(bill.createdAt) !== date) continue;
    for (const line of bill.items) {
      const station = stationForItem(line.itemId, stationMap);
      const key = `${line.itemId}|${station}`;
      const row = rows.get(key) ?? { itemId: line.itemId, station, qty: 0, revenueInr: 0 };
      row.qty += line.quantity;
      row.revenueInr += line.lineTotal;
      rows.set(key, row);
    }
  }
  return [...rows.values()].map((r) => ({
    ...r,
    revenueInr: Math.round(r.revenueInr * 100) / 100,
  }));
}

// ---------------------------------------------------------------------------
// 2. Kitchen performance: cook stats from prep-time records
// ---------------------------------------------------------------------------

export interface CookStat {
  cookId: string;
  dishes: number;
  avgPrepMin: number;
  /** Dishes whose actual prep time exceeded standardPrepMinutes. */
  overStandard: number;
}

/**
 * Aggregate cook performance for one day from learned prep-time records.
 * avgPrepMin is the mean actual prep minutes; overStandard counts dishes
 * over the item's standardPrepMinutes.
 */
/** Default standard prep minutes when the item has no configured standard. */
export const DEFAULT_STANDARD_PREP_MIN = 10;

/**
 * Standard prep minutes for a menu item, read from data/menu.json.
 * Falls back to DEFAULT_STANDARD_PREP_MIN when the item is unknown or has no
 * prepMinutes (menu.json ships TODO_OWNER placeholder items only).
 */
function standardFor(itemId: string): number {
  try {
    const raw = JSON.parse(readFileSync(new URL('../../data/menu.json', import.meta.url), 'utf8'));
    const items: any[] = Array.isArray(raw) ? raw : (raw.items ?? []);
    const item = items.find((i) => i && i.id === itemId);
    if (item && typeof item.prepMinutes === 'number') return item.prepMinutes;
  } catch { /* fall through to default */ }
  return DEFAULT_STANDARD_PREP_MIN;
}

export function cookStats(records: PrepTimeRecord[], date: string): CookStat[] {
  const byCook = new Map<string, { total: number; dishes: number; over: number }>();
  for (const rec of records) {
    if (dayOf(rec.startedAt ?? rec.at) !== date) continue;
    const stat = byCook.get(rec.cookId) ?? { total: 0, dishes: 0, over: 0 };
    stat.total += rec.minutes;
    stat.dishes += 1;
    if (rec.minutes > standardFor(rec.itemId)) stat.over += 1;
    byCook.set(rec.cookId, stat);
  }
  return [...byCook.entries()].map(([cookId, s]) => ({
    cookId,
    dishes: s.dishes,
    avgPrepMin: Math.round((s.total / s.dishes) * 100) / 100,
    overStandard: s.over,
  }));
}

// ---------------------------------------------------------------------------
// 3. Stock usage and wastage inputs
// ---------------------------------------------------------------------------

export interface StockUsageRow {
  ingredientId: string;
  usedQty: number;
  wastedQty: number;
}

export interface StockMovement {
  ingredientId: string;
  kind: 'used' | 'wasted' | 'received';
  qty: number;
  at: string;
}

/** Aggregate stock movements for one day into usage and wastage per ingredient. */
export function stockUsage(movements: StockMovement[], date: string): StockUsageRow[] {
  const rows = new Map<string, StockUsageRow>();
  for (const m of movements) {
    if (dayOf(m.at) !== date) continue;
    if (m.kind === 'received') continue;
    const row = rows.get(m.ingredientId) ?? { ingredientId: m.ingredientId, usedQty: 0, wastedQty: 0 };
    if (m.kind === 'used') row.usedQty += m.qty;
    if (m.kind === 'wasted') row.wastedQty += m.qty;
    rows.set(m.ingredientId, row);
  }
  return [...rows.values()];
}

// ---------------------------------------------------------------------------
// 4. Wait-time estimate accuracy
// ---------------------------------------------------------------------------

export interface WaitAccuracyInput {
  orderId: string;
  /** The range shown to the customer. */
  shownMin: number;
  shownMax: number;
  /** Actual minutes from order to ready. */
  actualReadyMin: number;
  at: string;
}

export interface WaitAccuracy {
  orders: number;
  withinRange: number;
  early: number;
  late: number;
  pctWithin: number;
}

/**
 * "Within" = actual ready time between the shown min and max (inclusive).
 * early = ready before shownMin; late = ready after shownMax.
 */
export function waitAccuracy(inputs: WaitAccuracyInput[], date?: string): WaitAccuracy {
  const list = date ? inputs.filter((i) => dayOf(i.at) === date) : inputs;
  let withinRange = 0;
  let early = 0;
  let late = 0;
  for (const i of list) {
    if (i.actualReadyMin >= i.shownMin && i.actualReadyMin <= i.shownMax) withinRange += 1;
    else if (i.actualReadyMin < i.shownMin) early += 1;
    else late += 1;
  }
  const orders = list.length;
  return {
    orders,
    withinRange,
    early,
    late,
    pctWithin: orders === 0 ? 0 : Math.round((withinRange / orders) * 10000) / 100,
  };
}

// ---------------------------------------------------------------------------
// Convenience: load bills from the POS state file for a date.
// ---------------------------------------------------------------------------

export function loadBillsFromPosState(dir: string = defaultDataDir()): Bill[] {
  const file = join(dir, 'pos-state.json');
  if (!existsSync(file)) return [];
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  return (parsed.bills ?? []) as Bill[];
}

export type { Bill, BillItem };
