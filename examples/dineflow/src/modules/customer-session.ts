// US0448 — Customer session module: table session from a QR token, cart → KOT,
// live ready ranges, UPI test-mode payment, call-waiter event, delivery tracking
// from rider status, and order updates through the existing notifier.
// Reuses waiter.ts (table/KOT), wait-time.ts (ranges), orders.ts (OrderBook),
// orderUpdates.ts (notifier). No real payment keys are stored anywhere.
import { OrderBook } from './orders.ts';
import { formatWaitRange, openTable, addItems, sendKot, type WaiterLineInput } from './waiter.ts';
import { KotService } from './kot.ts';
import type { WaitRange } from './wait-time.ts';
import { OrderUpdateNotifier, type OrderEventPayload } from './orderUpdates.ts';

// TODO_OWNER: real UPI ID for the payment QR (test mode until the owner provides it).
export const UPI_ID_TEST = 'dineflow-test@upi';
// TODO_OWNER: table QR base URL, e.g. https://<host>/m/customer/?t=
export const TABLE_QR_BASE_URL = 'TODO_OWNER_TABLE_QR_BASE_URL';

export const CALL_WAITER_EVENT = 'customer.call_waiter';
export const RIDER_STATUS_EVENT = 'rider.status';

export interface CustomerSession {
  token: string;
  table: string;
  mode: 'table' | 'online';
  type?: 'pickup' | 'delivery';
  createdAt: string;
}

export interface CallWaiterPayload {
  event: typeof CALL_WAITER_EVENT;
  table: string;
  at: string;
}

export interface TableOrderResult {
  table: string;
  kot: unknown;
  itemCount: number;
}

const sessions = new Map<string, CustomerSession>();
const sentKots: TableOrderResult[] = [];
const riderEvents = new Map<string, unknown[]>();

/** Resolve a table QR token to a session. Token format: "T7" or "qr-T7". */
export function sessionFromToken(
  token: string,
  mode: 'table' | 'online' = 'table',
  type?: 'pickup' | 'delivery',
): CustomerSession {
  const table = token.replace(/^qr-/i, '').toUpperCase();
  if (!/^T[0-9A-Z]+$/.test(table)) throw new Error(`bad table token: ${token}`);
  const session: CustomerSession = {
    token,
    table,
    mode,
    type,
    createdAt: new Date().toISOString(),
  };
  sessions.set(token, session);
  return session;
}

export function getSession(token: string): CustomerSession | undefined {
  return sessions.get(token);
}

/**
 * Place a table order: opens the table, adds the cart lines, sends one KOT
 * for that table. Returns the KOT plus the table and item count.
 */
export function placeTableOrder(
  session: CustomerSession,
  lines: WaiterLineInput[],
  book: OrderBook = new OrderBook({ tables: [{ id: session.table }] }),
  kots: KotService = new KotService({}),
): TableOrderResult {
  openTable(book, session.table, 'customer');
  // Accept customer cart lines ({dishId, qty}) as well as waiter lines ({itemId, quantity}).
  const waiterLines: WaiterLineInput[] = lines.map((l) => ({
    itemId: (l as Record<string, unknown>).itemId as string ?? (l as Record<string, unknown>).dishId as string,
    name: l.name,
    quantity: l.quantity ?? (l as Record<string, unknown>).qty as number ?? 1,
    ...(l.unitPrice !== undefined ? { unitPrice: l.unitPrice } : {}),
  }));
  addItems(book, session.table, waiterLines);
  const kot = sendKot(book, kots, session.table);
  const result: TableOrderResult = {
    table: session.table,
    kot,
    itemCount: lines.reduce((n, l) => n + (l.qty ?? 1), 0),
  };
  sentKots.push(result);
  return result;
}

/** Every KOT this module has sent (one per table order). */
export function listSentKots(): TableOrderResult[] {
  return [...sentKots];
}

/** Normalize a range payload: accepts {minMin,maxMin}, {min,max} or {low,high}. */
function normalizeRange(r: Record<string, unknown>): WaitRange {
  const min = Number(r.minMin ?? r.min ?? r.low);
  const max = Number(r.maxMin ?? r.max ?? r.high);
  return { min, max };
}

/** Format a live ready range for display — always a range, never a single minute. */
export function readyRangeText(range: Record<string, unknown>): string {
  return formatWaitRange(normalizeRange(range));
}

/** Handle a wait.updated SSE payload for the customer page. */
export function applyWaitUpdated(payload: { range?: Record<string, unknown> } & Record<string, unknown>): string {
  const range = (payload.range ?? payload) as Record<string, unknown>;
  return readyRangeText(range);
}

export interface PaymentResult {
  paid: boolean;
  testMode: boolean;
  upiId?: string;
  reason?: string;
}

/** UPI payment. Test mode only — refuses without the test flag; no real keys stored. */
export function payUpi(orderId: string, opts: { testMode?: boolean; upiId?: string } = {}): PaymentResult {
  if (!opts.testMode) {
    return { paid: false, testMode: false, reason: 'real UPI payments disabled; test mode only' };
  }
  return { paid: true, testMode: true, upiId: opts.upiId ?? UPI_ID_TEST };
}

/** Call the waiter: publishes an event the waiter app receives. */
export function callWaiter(session: CustomerSession): CallWaiterPayload {
  return {
    event: CALL_WAITER_EVENT,
    table: session.table,
    at: new Date().toISOString(),
  };
}

/** Record a rider status event for a delivery order's tracking view. */
export function recordRiderStatus(orderId: string, evt: unknown): unknown[] {
  const list = riderEvents.get(orderId) ?? [];
  list.push(evt);
  riderEvents.set(orderId, list);
  return [...list];
}

/** Tracking view for a delivery order: the rider status events in order. */
export function deliveryTracking(orderId: string): unknown[] {
  return [...(riderEvents.get(orderId) ?? [])];
}

/**
 * Send one order update through the existing notifier (Telegram/WhatsApp/email).
 * The notifier is injectable so tests can assert it is called exactly once.
 */
export function sendOrderUpdate(
  payload: OrderEventPayload,
  notifier: { handleEvent: (event: string, p: OrderEventPayload) => unknown } = new OrderUpdateNotifier(),
) {
  return notifier.handleEvent(payload.event ?? 'order.ready', payload);
}
