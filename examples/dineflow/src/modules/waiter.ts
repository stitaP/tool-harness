// US0406: Waiter phone-app module. Table map, order at the table, KOTs through
// the existing KOT module, per-dish ready ranges from the wait-time estimator,
// mark served and call for the bill. Every change publishes an SSE event.
import type { SSEManager } from './events.ts';
import {
  assertTransition, type OrderBook, type OrderItemInput,
} from './orders.ts';
import type { KotService, Kot } from './kot.ts';
import type { WaitRange } from './wait-time.ts';

export const TABLE_OPENED_EVENT = 'table.opened';
export const KOT_SENT_EVENT = 'kot.sent';
export const DISH_SERVED_EVENT = 'dish.served';
export const TABLE_BILL_CALLED_EVENT = 'table.bill_called';

export interface WaiterLineInput {
  itemId: string;
  name: string;
  quantity: number;
  unitPrice?: number;
  variant?: string;
  addOns?: string[];
  note?: string;
}

export interface WaiterTableView {
  id: string;
  area: string;
  state: string;
  /** Waiter-facing state: free | ordering | waiting | eating | bill_called. */
  waiterState: string;
  waiterId: string | null;
  currentOrderId: string | null;
}

export interface WaiterDishView {
  lineId: string;
  itemId: string;
  name: string;
  quantity: number;
  served: boolean;
  ready: string | null;
}

/** "10-14 min" — a range, never a single exact minute (spec line 95). */
export function formatWaitRange(range: WaitRange): string {
  return `${range.min}-${range.max} min`;
}

function publish(sse: SSEManager | undefined, event: string, payload: Record<string, unknown>): void {
  if (!sse) return;
  sse.publishJson(event, { ...payload, at: new Date().toISOString() });
}

// Waiter-facing state derived from the OrderBook table state.
const WAITER_STATE: Record<string, string> = {
  free: 'free',
  seated: 'ordering',
  ordered: 'waiting',
  food_served: 'eating',
  bill_asked: 'bill_called',
  paid: 'free',
};

/** All tables with area and waiter-facing state. */
export function tableMap(book: OrderBook): WaiterTableView[] {
  return book.listTables().map((t) => ({
    id: t.id,
    area: t.area,
    state: t.state,
    waiterState: WAITER_STATE[t.state] ?? t.state,
    waiterId: (t as { waiterId?: string }).waiterId ?? null,
    currentOrderId: (t as { currentOrderId?: string }).currentOrderId ?? null,
  }));
}

// Pending order lines per table, taken at the table before the KOT is sent.
const pending = new Map<string, { orderId: string; waiterId: string; lines: OrderItemInput[] }>();
const servedLines = new Map<string, Set<string>>();
let orderSeq = 0;

/** Seat a table and open a pending order: free -> seated (waiter view "ordering"). */
export function openTable(book: OrderBook, tableId: string, waiterId: string, sse?: SSEManager): WaiterTableView {
  const t = book.getTable(tableId);
  assertTransition(t.state, 'seated');
  const orderId = `WT-${String(++orderSeq).padStart(5, '0')}`;
  pending.set(tableId, { orderId, waiterId, lines: [] });
  servedLines.set(orderId, new Set());
  book.seat(tableId, waiterId);
  publish(sse, TABLE_OPENED_EVENT, { tableId, orderId, waiterId });
  return tableMap(book).find((x) => x.id === tableId)!;
}

/** Add item lines to the table's pending order. */
export function addItems(book: OrderBook, tableId: string, lines: WaiterLineInput[]): void {
  const p = pending.get(tableId);
  if (!p) throw new Error(`table ${tableId} has no open order`);
  for (const l of lines) {
    p.lines.push({
      itemId: l.itemId,
      name: l.name,
      quantity: l.quantity,
      ...(l.unitPrice !== undefined ? { unitPrice: l.unitPrice } : {}),
      ...(l.variant ? { variant: l.variant } : {}),
      ...(l.addOns?.length ? { addOns: l.addOns } : {}),
      ...(l.note ? { note: l.note } : {}),
    });
  }
}

/** Send one KOT with all pending lines; table -> ordered (waiter view "waiting"). */
export function sendKot(book: OrderBook, kots: KotService, tableId: string, sse?: SSEManager): Kot {
  const p = pending.get(tableId);
  if (!p) throw new Error(`table ${tableId} has no open order`);
  if (!p.lines.length) throw new Error(`table ${tableId} has no items to send`);
  const kot = kots.generateKot({ orderId: p.orderId, items: p.lines, tableId, by: p.waiterId });
  book.transition(tableId, 'ordered', p.waiterId);
  publish(sse, KOT_SENT_EVENT, { tableId, orderId: p.orderId, kotId: kot.id });
  p.lines = [];
  return kot;
}

/** Mark one dish served; when all lines are served the table is eating. */
export function markServed(book: OrderBook, kots: KotService, tableId: string, lineId: string, sse?: SSEManager): void {
  const p = pending.get(tableId);
  if (!p) throw new Error(`table ${tableId} has no open order`);
  servedLines.get(p.orderId)!.add(lineId);
  publish(sse, DISH_SERVED_EVENT, { tableId, orderId: p.orderId, lineId });
  const all = kots.kotsForOrder(p.orderId).every((k) =>
    k.items.every((_, i) => servedLines.get(p.orderId)!.has(`${k.id}:${i}`)));
  if (all) {
    book.transition(tableId, 'food_served', p.waiterId);
  }
}

/** Call for the bill: table -> bill_asked; the cashier POS sees it over SSE. */
export function callBill(book: OrderBook, tableId: string, sse?: SSEManager): WaiterTableView {
  const p = pending.get(tableId);
  book.transition(tableId, 'bill_asked', p?.waiterId);
  publish(sse, TABLE_BILL_CALLED_EVENT, { tableId, orderId: p?.orderId ?? null });
  return tableMap(book).find((x) => x.id === tableId)!;
}

/** Per-dish view for a table: ready range from the estimator, never one minute. */
export function dishViews(
  kots: KotService,
  orderId: string,
  estimate: (itemId: string) => WaitRange | null,
): WaiterDishView[] {
  const kot = kots.kotsForOrder(orderId).at(-1);
  if (!kot) return [];
  const served = servedLines.get(orderId) ?? new Set<string>();
  return kot.items.map((line, i) => {
    const lineId = `${kot.id}:${i}`;
    const range = estimate(line.itemId);
    return {
      lineId,
      itemId: line.itemId,
      name: line.name,
      quantity: line.quantity,
      served: served.has(lineId),
      ready: range ? formatWaitRange(range) : null,
    };
  });
}
