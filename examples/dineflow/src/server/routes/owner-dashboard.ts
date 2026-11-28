/**
 * US0419: Owner live sales dashboard — server route + SSE event channel.
 *
 * Serves a snapshot of the whole owner view (live sales, tables, kitchen load
 * per cook, wait time, stock alerts, staff, menu/prices, reports, day close,
 * settings, accounts, roles) at GET /api/owner/dashboard and pushes live
 * updates over the SSE channel (ownerSse), reusing the SSEManager from
 * src/modules/events.ts (US0403) and the roles list from src/modules/roles.ts.
 *
 * Data files (JSON under DATA_DIR, default ./data):
 *   pos-bills.json, tables.json, kots.json, stock.json, staff.json,
 *   menu.json, reports.json, accounts.json, settings.json, day-close.json
 *
 * Owner inputs not yet supplied are marked TODO_OWNER (see header of
 * src/modules/roles.ts): owner session authentication is checked by the
 * console shell, not here.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SSEManager } from '../../modules/events.ts';
import { ROLE_KEYS } from '../../modules/roles.ts';
// REUSE FIRST: leaderboard() vendored from the owner's earlier project
// oat-and-ember-bakes src/modules/salesTargets.ts (now src/modules/salesTargets.ts)
// — used to rank kitchen load per cook, sorted descending by load exactly
// like leaderboard() sorts by salesInr.
import { leaderboard } from '../../modules/salesTargets.ts';

const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), 'data');

/** One SSE channel for the owner dashboard screen. */
export const ownerSse = new SSEManager();

/** Push a live owner-dashboard event to every subscribed screen. */
export function pushOwnerEvent(event: string, payload: unknown): void {
  ownerSse.publishJson(event, payload);
}

function readJson<T>(name: string, fallback: T): T {
  try {
    const p = join(DATA_DIR, name);
    if (!existsSync(p)) return fallback;
    return JSON.parse(readFileSync(p, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

interface PosBill {
  id: string;
  date?: string;
  createdAt?: string;
  totalInr?: number;
  total?: number;
  channel?: string;
  payment?: string;
  status?: string;
}
interface TableRec { id: string; state: string; channel?: string }
interface KotRec { id: string; cook?: string; status: string; createdAt?: string }
interface StockRec { sku: string; name?: string; left: number; threshold: number }
interface StaffRec { name: string; role: string; status: string }
interface MenuRec { id: string; name?: string; priceInr?: number; price?: number; available?: boolean }
interface ReportRec { id: string; title: string; at?: string }
interface AccountRec { login: string; role: string }
interface SettingsRec { name?: string; [k: string]: unknown }
interface DayCloseRec { closed?: boolean; date?: string; [k: string]: unknown }

export interface DashboardState {
  sales: {
    orders: number;
    totalInr: number;
    byChannel: Record<string, number>;
    byPayment: Record<string, number>;
  };
  tables: TableRec[];
  kitchen: { cook: string; load: number; kots: string[] }[];
  waitMinutes: number;
  stockAlerts: StockRec[];
  staff: StaffRec[];
  menu: MenuRec[];
  reports: ReportRec[];
  dayClose: DayCloseRec;
  settings: SettingsRec;
  accounts: AccountRec[];
  roles: string[];
}

const OPEN_KOT_STATUSES = new Set(['queued', 'cooking', 'ready', 'pending', 'open']);

/** Build the full owner dashboard snapshot from the JSON data files. */
export function buildDashboardState(): DashboardState {
  const today = new Date().toISOString().slice(0, 10);
  const bills = readJson<PosBill[]>('pos-bills.json', []);
  const dayBills = bills.filter((b) => {
    const d = (b.date ?? b.createdAt ?? '').slice(0, 10);
    return d === today || d === '';
  });

  const byChannel: Record<string, number> = {};
  const byPayment: Record<string, number> = {};
  let totalInr = 0;
  for (const b of dayBills) {
    const amount = b.totalInr ?? b.total ?? 0;
    totalInr += amount;
    const ch = b.channel ?? 'dine-in';
    byChannel[ch] = (byChannel[ch] ?? 0) + amount;
    const pay = b.payment ?? 'cash';
    byPayment[pay] = (byPayment[pay] ?? 0) + amount;
  }

  const tables = readJson<TableRec[]>('tables.json', []);
  const kots = readJson<KotRec[]>('kots.json', []);
  const openKots = kots.filter((k) => OPEN_KOT_STATUSES.has(k.status));
  const byCook = new Map<string, { cook: string; load: number; kots: string[] }>();
  for (const k of openKots) {
    const cook = k.cook ?? 'unassigned';
    let entry = byCook.get(cook);
    if (!entry) {
      entry = { cook, load: 0, kots: [] };
      byCook.set(cook, entry);
    }
    entry.load += 1;
    entry.kots.push(k.id);
  }
  // Rank cooks by load descending via the vendored leaderboard() pattern.
  const kitchen = leaderboard(
    [...byCook.values()].map((e) => ({ staff: e.cook, date: '2026-01-01', amountInr: e.load })),
    '2026-01',
  ).map(({ staff, salesInr }) => byCook.get(staff)!);

  // Wait time = age of the oldest open KOT, in whole minutes.
  let waitMinutes = 0;
  for (const k of openKots) {
    if (!k.createdAt) continue;
    const ageMin = (Date.now() - new Date(k.createdAt).getTime()) / 60000;
    if (ageMin > waitMinutes) waitMinutes = Math.floor(ageMin);
  }

  const stock = readJson<StockRec[]>('stock.json', []);
  const stockAlerts = stock.filter((s) => s.left <= s.threshold);

  const staff = readJson<StaffRec[]>('staff.json', []);
  const menu = readJson<MenuRec[]>('menu.json', []);
  const reports = readJson<ReportRec[]>('reports.json', []);
  const dayClose = readJson<DayCloseRec>('day-close.json', { closed: false });
  const settings = readJson<SettingsRec>('settings.json', {});
  const accounts = readJson<AccountRec[]>('accounts.json', []);

  return {
    sales: { orders: dayBills.length, totalInr, byChannel, byPayment },
    tables,
    kitchen,
    waitMinutes,
    stockAlerts,
    staff,
    menu,
    reports,
    dayClose,
    settings,
    accounts,
    roles: [...ROLE_KEYS],
  };
}

/** GET /api/owner/dashboard — snapshot JSON for the owner screen. */
export async function handleOwnerDashboard(
  _req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
): Promise<void> {
  const state = buildDashboardState();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, state }));
}

/** GET /api/owner/dashboard/events — SSE stream of live owner events. */
export function handleOwnerDashboardEvents(
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
): void {
  ownerSse.subscribe(req, res);
}
