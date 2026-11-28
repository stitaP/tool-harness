// US0411: Cashier dine-in order capture and table state machine (epic MF041 / E2).
// Plain TypeScript module in src/modules/, no dependencies, JSON persistence under
// data/ via the shared jsonStore (US0401).
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 19: one outlet, 24 tables (indoor, rooftop), takeaway counter, own delivery 6 km.
//   line 73: order types dine-in, takeaway, delivery, online. Table map with states
//            (free, seated, ordered, food served, bill asked, paid).
//
// Reuse (owner's rule — copy and adapt, do not rewrite):
//   - examples/oat-and-ember-bakes/src/modules/orderHub.ts: the per-order timeline
//     and cross-workflow references pattern (OrderHub.add/link/timeline/orderOf)
//     is adapted here as the order timeline + KOT reference (KotRef).
//   - examples/oat-and-ember-bakes/apps/console/server.mjs shopOrder(): the order
//     creation pattern (validate items -> id from a sequence -> record -> notify)
//     is adapted in OrderBook.placeOrder().
//   - Raktim94/nodedr-restaurant-pos concepts (dine-in order against a table, KOT
//     per order, table state transitions) are copied into this shared module without
//     forking the repo.
//
// Table areas (indoor/rooftop grouping) come from the demo placeholder config
// (US0407). TODO_OWNER: whether the restaurant really uses indoor and rooftop
// seating and how those areas are grouped into tables — asked on ticket US0411;
// until the owner answers, the US0407 demo placeholder areas are used.
//
// US0412: takeaway / delivery / online counter orders and basic bill creation.
// The delivery-fee rule is adapted from the owner's earlier checkout rules
// (examples/oat-and-ember-bakes/src/modules/checkout.ts: a config-driven flat
// fee with a free-above threshold); the concrete restaurant delivery fee is a
// TODO_OWNER placeholder asked on ticket US0412.

import {
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../lib/jsonStore.ts';
import type { PlaceholderConfig } from '../services/placeholderConfig.ts';
// REUSE FIRST (US0412): the delivery fee rule is read from a config JSON copied
// and adapted from the owner's earlier project
// examples/oat-and-ember-bakes/src/config/shipping.json + src/modules/checkout.ts
// (US01518: config-driven flat fee with a free-above threshold, so the POS
// offer never drifts from the approved numbers).
import deliveryConfig from '../config/delivery.json' with { type: 'json' };

// ---------------------------------------------------------------------------
// Table states (spec line 73) and the allowed transitions between them.
// ---------------------------------------------------------------------------

export type TableState =
  | 'free'
  | 'seated'
  | 'ordered'
  | 'food_served'
  | 'bill_asked'
  | 'paid';

export const TABLE_STATES: TableState[] = [
  'free',
  'seated',
  'ordered',
  'food_served',
  'bill_asked',
  'paid',
];

/**
 * Allowed table state transitions (spec line 73 state list, cashier/waiter flow):
 *   free -> seated            (guests seated at the table)
 *   seated -> ordered         (order placed)
 *   seated -> free            (guests left without ordering)
 *   ordered -> food_served    (kitchen marks dishes done / waiter marks served)
 *   food_served -> bill_asked (waiter calls for the bill)
 *   bill_asked -> paid        (cashier takes the payment)
 *   bill_asked -> food_served (more dishes arrived after the bill was asked)
 *   paid -> free              (table cleared for the next guests)
 */
export const TABLE_TRANSITIONS: Record<TableState, TableState[]> = {
  free: ['seated'],
  seated: ['ordered', 'free'],
  ordered: ['food_served'],
  food_served: ['bill_asked'],
  bill_asked: ['paid', 'food_served'],
  paid: ['free'],
};

export function isTableState(value: unknown): value is TableState {
  return typeof value === 'string' && (TABLE_STATES as string[]).includes(value);
}

export function canTransition(from: TableState, to: TableState): boolean {
  return TABLE_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TableState, to: TableState): void {
  if (!canTransition(from, to)) {
    throw new Error(`invalid table state transition: ${from} -> ${to}`);
  }
}

// ---------------------------------------------------------------------------
// Orders, order items and KOTs (kitchen order tickets).
// ---------------------------------------------------------------------------

export type OrderType = 'dine-in' | 'takeaway' | 'delivery' | 'online';

export const ORDER_TYPES: OrderType[] = ['dine-in', 'takeaway', 'delivery', 'online'];

export function isOrderType(value: unknown): value is OrderType {
  return typeof value === 'string' && (ORDER_TYPES as string[]).includes(value);
}

/** An item as the cashier sends it; a bare string is accepted as an item id. */
export type OrderItemInput =
  | string
  | { itemId: string; name?: string; quantity?: number; unitPrice?: number };

export interface OrderItem {
  itemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export type OrderStatus = 'open' | 'served' | 'bill_asked' | 'paid' | 'cancelled';

export interface KotItem {
  itemId: string;
  name: string;
  quantity: number;
}

export type KotStatus = 'pending' | 'prepared';

export interface Kot {
  id: string;
  orderId: string;
  tableId: string;
  items: KotItem[];
  status: KotStatus;
  createdAt: string;
}

/** Per-order timeline event — adapted from the owner's OrderHub (orderHub.ts). */
export type TimelineKind =
  | 'placed'
  | 'kot'
  | 'served'
  | 'bill_asked'
  | 'bill_created'
  | 'paid'
  | 'table_state'
  | 'note';

export interface TimelineEvent {
  at: string;
  kind: TimelineKind;
  text: string;
  ref?: string;
  by?: string;
}

export interface DineInOrder {
  id: string;
  type: OrderType;
  /** Absent for counter orders (takeaway / delivery / online) — no table. */
  tableId?: string;
  items: OrderItem[];
  status: OrderStatus;
  total: number;
  createdAt: string;
  kotId: string;
  timeline: TimelineEvent[];
}

export interface TableView {
  id: string;
  seats: number;
  area: string;
  state: TableState;
  currentOrderId?: string;
}

// ---------------------------------------------------------------------------
// US0412: Bills (basic bill record per order: type, line items, totals, status).
// No full payment flow yet — a bill starts 'open'.
// ---------------------------------------------------------------------------

export type BillStatus = 'open' | 'paid' | 'cancelled';

export interface BillItem {
  itemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Bill {
  id: string;
  /** The order this bill belongs to, when it was created from an order. */
  orderId?: string;
  type: OrderType;
  items: BillItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: BillStatus;
  createdAt: string;
  by?: string;
}

/**
 * Delivery fee rule — adapted from the owner's checkout shipping rules
 * (oat-and-ember-bakes/src/modules/checkout.ts): a flat fee below a threshold,
 * free above it. Only delivery orders carry the fee; dine-in, takeaway and
 * online orders never do.
 *
 * TODO_OWNER: the real delivery fee / free-delivery threshold for this
 * restaurant (asked on ticket US0412 — whether delivery orders carry a
 * delivery fee or rider charge and how much). Until the owner answers, the
 * demo placeholder flat fee of INR 50 with no free-above threshold is used.
 */
export interface DeliveryFeeRule {
  flatFeeInr: number;
  /** Orders above this subtotal get free delivery; null disables the offer. */
  freeAboveInr: number | null;
  currency: 'INR';
}

/** Read the delivery fee rule from src/config/delivery.json (checkout.ts readShipping pattern). */
function readDeliveryRule(): DeliveryFeeRule {
  const d = (deliveryConfig as { delivery?: Partial<DeliveryFeeRule> & { freeAboveInr?: number | null } }).delivery ?? {};
  return {
    flatFeeInr: d.flatFeeInr ?? 50,
    freeAboveInr: d.freeAboveInr === undefined ? null : d.freeAboveInr,
    currency: 'INR',
  };
}

export const DELIVERY_FEE_RULE: DeliveryFeeRule = readDeliveryRule();

/**
 * Delivery fee for an order of the given type (INR).
 *   - only 'delivery' orders carry a fee; every other type is 0
 *   - an explicit fee (e.g. from the POS input) wins when given
 *   - otherwise the DELIVERY_FEE_RULE applies (flat fee, free above threshold)
 */
export function deliveryFeeFor(type: OrderType, subtotalInr: number, explicitFee?: number): number {
  if (type !== 'delivery') return 0;
  if (explicitFee !== undefined) {
    const fee = Number(explicitFee);
    if (!Number.isFinite(fee) || fee < 0) throw new Error('deliveryFee must be a non-negative number');
    return fee;
  }
  const rule = DELIVERY_FEE_RULE;
  if (rule.freeAboveInr !== null && subtotalInr > rule.freeAboveInr) return 0;
  return rule.flatFeeInr;
}

/** Order id prefix per order type (dine-in keeps the US0411 DIN- prefix). */
export const ORDER_ID_PREFIX: Record<OrderType, string> = {
  'dine-in': 'DIN',
  takeaway: 'TAK',
  delivery: 'DLV',
  online: 'ONL',
};

interface TableRecord extends TableView {}

// ---------------------------------------------------------------------------
// OrderBook: tables + orders + KOTs for the cashier POS.
// ---------------------------------------------------------------------------

export const POS_STATE_FILE = 'pos-state.json';

export interface PosEvent {
  event: string;
  data: unknown;
}

export interface OrderBookOptions {
  tables: Array<{ id: string; seats?: number; area?: string }>;
  /** When set, state is persisted as JSON under this data dir (jsonStore). */
  dir?: string;
  now?: () => Date;
}

export class OrderBook {
  private tables = new Map<string, TableRecord>();
  private orders = new Map<string, DineInOrder>();
  private kots = new Map<string, Kot>();
  private bills = new Map<string, Bill>();
  private refs = new Map<string, Record<string, string[]>>();
  private seq = 0;
  private kotSeq = 0;
  private billSeq = 0;
  private dir?: string;
  private now: () => Date;
  /** Live-update hook: the server wires this to its SSE channel. */
  onEvent: ((evt: PosEvent) => void) | null = null;

  constructor(opts: OrderBookOptions) {
    this.dir = opts.dir;
    this.now = opts.now ?? (() => new Date());
    if (this.dir) {
      const persisted = readJson<PersistedState>(this.dir, POS_STATE_FILE, {
        tables: [],
        orders: [],
        kots: [],
        bills: [],
        seq: 0,
        kotSeq: 0,
        billSeq: 0,
      });
      for (const t of persisted.tables) this.tables.set(t.id, { ...t });
      for (const o of persisted.orders) this.orders.set(o.id, { ...o });
      for (const k of persisted.kots) this.kots.set(k.id, { ...k });
      for (const b of persisted.bills ?? []) this.bills.set(b.id, { ...b });
      this.seq = persisted.seq;
      this.kotSeq = persisted.kotSeq;
      this.billSeq = persisted.billSeq ?? 0;
      for (const o of this.orders.values()) this.rebuildRefs(o);
    }
    for (const t of opts.tables) {
      if (!this.tables.has(t.id)) {
        this.tables.set(t.id, {
          id: t.id,
          seats: t.seats ?? 4,
          area: t.area ?? 'indoor',
          state: 'free',
        });
      }
    }
  }

  /** Build an OrderBook from the US0407 placeholder config tables. */
  static fromConfig(
    config: Pick<PlaceholderConfig, 'tables'>,
    opts: { dir?: string; now?: () => Date } = {},
  ): OrderBook {
    return new OrderBook({
      tables: config.tables.map((t) => ({ id: t.id, seats: t.seats, area: t.area })),
      dir: opts.dir,
      now: opts.now,
    });
  }

  // -- persistence ----------------------------------------------------------

  private persist(): void {
    if (!this.dir) return;
    writeJsonAtomic(this.dir, POS_STATE_FILE, this.snapshot());
  }

  private snapshot(): PersistedState {
    return {
      tables: [...this.tables.values()].map((t) => ({ ...t })),
      orders: [...this.orders.values()].map((o) => ({ ...o })),
      kots: [...this.kots.values()].map((k) => ({ ...k })),
      bills: [...this.bills.values()].map((b) => ({ ...b })),
      seq: this.seq,
      kotSeq: this.kotSeq,
      billSeq: this.billSeq,
    };
  }

  private rebuildRefs(order: DineInOrder): void {
    const r = this.refs.get(order.id) ?? {};
    r.kot = [order.kotId];
    this.refs.set(order.id, r);
  }

  private emit(event: string, data: unknown): void {
    this.onEvent?.({ event, data });
  }

  private addTimeline(order: DineInOrder, kind: TimelineKind, text: string, opts: { ref?: string; by?: string } = {}): TimelineEvent {
    const e: TimelineEvent = {
      at: this.now().toISOString(),
      kind,
      text,
      ...(opts.ref ? { ref: opts.ref } : {}),
      ...(opts.by ? { by: opts.by } : {}),
    };
    order.timeline.push(e);
    if (opts.ref) this.link(order.id, kind, opts.ref);
    return e;
  }

  /** Remember that a record of another workflow belongs to this order (OrderHub.link). */
  link(orderId: string, kind: string, ref: string): void {
    const r = this.refs.get(orderId) ?? {};
    const k = r[kind] ?? (r[kind] = []);
    if (!k.includes(ref)) k.push(ref);
    this.refs.set(orderId, r);
  }

  /** Which order a reference (e.g. a KOT id) belongs to (OrderHub.orderOf). */
  orderOf(ref: string): string | undefined {
    for (const [o, r] of this.refs) {
      for (const list of Object.values(r)) if (list.includes(ref)) return o;
    }
    return undefined;
  }

  timeline(orderId: string): TimelineEvent[] {
    return (this.orders.get(orderId)?.timeline ?? []).slice();
  }

  // -- tables ---------------------------------------------------------------

  listTables(): TableView[] {
    return [...this.tables.values()].map((t) => ({ ...t }));
  }

  getTable(tableId: string): TableView {
    const t = this.tables.get(tableId);
    if (!t) throw new Error(`unknown table: ${tableId}`);
    return { ...t };
  }

  private tableRecord(tableId: string): TableRecord {
    const t = this.tables.get(tableId);
    if (!t) throw new Error(`unknown table: ${tableId}`);
    return t;
  }

  /** free -> seated. */
  seat(tableId: string, by?: string): TableView {
    const t = this.tableRecord(tableId);
    assertTransition(t.state, 'seated');
    t.state = 'seated';
    this.persist();
    this.emit('table.updated', { tableId: t.id, state: t.state, by: by ?? null });
    return { ...t };
  }

  /** Generic validated table state transition (used by the POS table-state endpoint). */
  transition(tableId: string, to: TableState, by?: string): TableView {
    if (!isTableState(to)) throw new Error(`unknown table state: ${String(to)}`);
    const t = this.tableRecord(tableId);
    assertTransition(t.state, to);
    const from = t.state;
    t.state = to;
    if (to === 'free') delete t.currentOrderId;
    this.persist();
    this.emit('table.updated', { tableId: t.id, from, state: t.state, by: by ?? null });
    return { ...t };
  }

  // -- orders ---------------------------------------------------------------

  listOrders(): DineInOrder[] {
    return [...this.orders.values()].map((o) => ({ ...o, items: o.items.map((i) => ({ ...i })), timeline: o.timeline.map((e) => ({ ...e })) }));
  }

  getOrder(orderId: string): DineInOrder {
    const o = this.orders.get(orderId);
    if (!o) throw new Error(`unknown order: ${orderId}`);
    return { ...o, items: o.items.map((i) => ({ ...i })), timeline: o.timeline.map((e) => ({ ...e })) };
  }

  getKot(kotId: string): Kot {
    const k = this.kots.get(kotId);
    if (!k) throw new Error(`unknown KOT: ${kotId}`);
    return { ...k, items: k.items.map((i) => ({ ...i })) };
  }

  kotForOrder(orderId: string): Kot {
    return this.getKot(this.getOrder(orderId).kotId);
  }

  /**
   * Cashier places a dine-in order against a selected table (shopOrder pattern:
   * validate the items first, then create the id, record, notify).
   *   - table free   -> seated -> ordered (both transitions recorded)
   *   - table seated -> ordered
   *   - empty item list -> error, the table stays exactly as it was (free stays free)
   * A KOT is generated for the kitchen with every ordered item.
   */
  placeOrder(input: {
    tableId: string;
    items: OrderItemInput[];
    by?: string;
    type?: OrderType;
  }): { order: DineInOrder; kot: Kot; table: TableView } {
    const type = input.type ?? 'dine-in';
    if (!isOrderType(type)) throw new Error(`unknown order type: ${String(type)}`);
    const items = normalizeItems(input.items);
    if (!items.length) throw new Error('the order needs at least one item');

    const t = this.tableRecord(input.tableId);
    if (t.state !== 'free' && t.state !== 'seated') {
      throw new Error(`table ${t.id} already has an open order (state: ${t.state})`);
    }
    if (t.state === 'free') {
      // seating the guests is part of taking the order at the table
      t.state = 'seated';
      this.emit('table.updated', { tableId: t.id, from: 'free', state: 'seated', by: input.by ?? null });
    }

    const orderId = `${ORDER_ID_PREFIX[type]}-${String(++this.seq).padStart(5, '0')}`;
    const kotId = `KOT-${String(++this.kotSeq).padStart(5, '0')}`;
    const now = this.now().toISOString();
    const total = items.reduce((a, i) => a + i.quantity * i.unitPrice, 0);

    const order: DineInOrder = {
      id: orderId,
      type,
      tableId: t.id,
      items,
      status: 'open',
      total,
      createdAt: now,
      kotId,
      timeline: [],
    };
    const kot: Kot = {
      id: kotId,
      orderId,
      tableId: t.id,
      items: items.map((i) => ({ itemId: i.itemId, name: i.name, quantity: i.quantity })),
      status: 'pending',
      createdAt: now,
    };

    this.addTimeline(order, 'placed', `Dine-in order placed at table ${t.id}: ${items.map((i) => `${i.quantity}x ${i.name}`).join(', ')} (total ${total})`, { by: input.by });
    this.addTimeline(order, 'kot', `KOT ${kotId} sent to kitchen`, { ref: kotId, by: input.by });

    this.orders.set(orderId, order);
    this.kots.set(kotId, kot);
    this.link(orderId, 'kot', kotId);

    const from = t.state;
    t.state = 'ordered';
    t.currentOrderId = orderId;
    this.persist();

    this.emit('order.created', { orderId, tableId: t.id, type, total, by: input.by ?? null });
    this.emit('kot.created', { kotId, orderId, tableId: t.id, items: kot.items });
    this.emit('table.updated', { tableId: t.id, from, state: t.state, orderId, by: input.by ?? null });

    return { order: this.getOrder(orderId), kot: this.getKot(kotId), table: { ...t } };
  }

  /**
   * Kitchen marks the dishes done / waiter marks served:
   * ordered -> food_served, order status open -> served, KOT pending -> prepared.
   * (Later kitchen integration will call this from the kitchen app.)
   */
  markServed(orderId: string, by?: string): { order: DineInOrder; kot: Kot; table: TableView } {
    const order = this.orders.get(orderId);
    if (!order) throw new Error(`unknown order: ${orderId}`);
    if (order.status !== 'open') throw new Error(`order ${orderId} is not open (status: ${order.status})`);
    if (!order.tableId) throw new Error(`order ${orderId} has no table (type: ${order.type})`);
    const t = this.tableRecord(order.tableId);
    assertTransition(t.state, 'food_served');

    order.status = 'served';
    const kot = this.kots.get(order.kotId);
    if (kot) kot.status = 'prepared';
    this.addTimeline(order, 'served', `Food served at table ${t.id}`, { ref: order.kotId, by });

    const from = t.state;
    t.state = 'food_served';
    this.persist();

    this.emit('order.served', { orderId, tableId: t.id, kotId: order.kotId, by: by ?? null });
    this.emit('table.updated', { tableId: t.id, from, state: t.state, orderId, by: by ?? null });

    return { order: this.getOrder(orderId), kot: this.getKot(order.kotId), table: { ...t } };
  }

  /** Waiter calls for the bill: food_served -> bill_asked. */
  askBill(orderId: string, by?: string): { order: DineInOrder; table: TableView } {
    const order = this.orders.get(orderId);
    if (!order) throw new Error(`unknown order: ${orderId}`);
    if (!order.tableId) throw new Error(`order ${orderId} has no table (type: ${order.type})`);
    const t = this.tableRecord(order.tableId);
    assertTransition(t.state, 'bill_asked');
    order.status = 'bill_asked';
    this.addTimeline(order, 'bill_asked', `Bill asked at table ${t.id}`, { by });
    const from = t.state;
    t.state = 'bill_asked';
    this.persist();
    this.emit('bill.asked', { orderId, tableId: t.id, by: by ?? null });
    this.emit('table.updated', { tableId: t.id, from, state: t.state, orderId, by: by ?? null });
    return { order: this.getOrder(orderId), table: { ...t } };
  }

  /** Cashier takes the payment: bill_asked -> paid. */
  pay(orderId: string, by?: string): { order: DineInOrder; table: TableView } {
    const order = this.orders.get(orderId);
    if (!order) throw new Error(`unknown order: ${orderId}`);
    if (!order.tableId) throw new Error(`order ${orderId} has no table (type: ${order.type})`);
    const t = this.tableRecord(order.tableId);
    assertTransition(t.state, 'paid');
    order.status = 'paid';
    this.addTimeline(order, 'paid', `Bill paid at table ${t.id} (total ${order.total})`, { by });
    const from = t.state;
    t.state = 'paid';
    this.persist();
    this.emit('order.paid', { orderId, tableId: t.id, total: order.total, by: by ?? null });
    this.emit('table.updated', { tableId: t.id, from, state: t.state, orderId, by: by ?? null });
    return { order: this.getOrder(orderId), table: { ...t } };
  }

  /** Table cleared after payment: paid -> free. */
  clearTable(tableId: string, by?: string): TableView {
    return this.transition(tableId, 'free', by);
  }

  // -- US0412: counter orders (takeaway / delivery / online) and bills -------

  /**
   * Cashier captures a counter order (takeaway, delivery or online) from the
   * POS: no table is involved, the order is recorded with its items and a KOT
   * is generated for the kitchen (same shopOrder pattern as placeOrder:
   * validate the items first, then create the id, record, notify).
   * A basic bill is created for the order at the same time (createBill).
   */
  placeCounterOrder(input: {
    type: OrderType;
    items: OrderItemInput[];
    deliveryFee?: number;
    customer?: { name?: string; phone?: string; address?: string };
    by?: string;
  }): { order: DineInOrder; kot: Kot; bill: Bill } {
    const type = input.type;
    if (!isOrderType(type)) throw new Error(`unknown order type: ${String(type)}`);
    if (type === 'dine-in') throw new Error('dine-in orders need a table — use placeOrder');
    const items = normalizeItems(input.items);
    if (!items.length) throw new Error('the order needs at least one item');

    const orderId = `${ORDER_ID_PREFIX[type]}-${String(++this.seq).padStart(5, '0')}`;
    const kotId = `KOT-${String(++this.kotSeq).padStart(5, '0')}`;
    const now = this.now().toISOString();
    const total = items.reduce((a, i) => a + i.quantity * i.unitPrice, 0);

    const order: DineInOrder = {
      id: orderId,
      type,
      items,
      status: 'open',
      total,
      createdAt: now,
      kotId,
      timeline: [],
    };
    const kot: Kot = {
      id: kotId,
      orderId,
      tableId: type === 'takeaway' ? 'counter' : 'counter',
      items: items.map((i) => ({ itemId: i.itemId, name: i.name, quantity: i.quantity })),
      status: 'pending',
      createdAt: now,
    };

    this.addTimeline(
      order,
      'placed',
      `${type} order placed at the counter: ${items.map((i) => `${i.quantity}x ${i.name}`).join(', ')} (total ${total})`,
      { by: input.by },
    );
    this.addTimeline(order, 'kot', `KOT ${kotId} sent to kitchen`, { ref: kotId, by: input.by });

    this.orders.set(orderId, order);
    this.kots.set(kotId, kot);
    this.link(orderId, 'kot', kotId);
    this.persist();

    this.emit('order.created', { orderId, type, total, by: input.by ?? null });
    this.emit('kot.created', { kotId, orderId, items: kot.items });

    const bill = this.createBill({ orderId, type, items, deliveryFee: input.deliveryFee, by: input.by });
    return { order: this.getOrder(orderId), kot: this.getKot(kotId), bill };
  }

  /**
   * US0412: basic bill creation — order type, line items, totals and status.
   * The bill total is the item subtotal plus the delivery fee defined by the
   * existing rules (deliveryFeeFor: only delivery orders carry a fee).
   * No payment flow yet: the bill starts 'open'.
   */
  createBill(input: {
    orderId?: string;
    type: OrderType;
    items: OrderItemInput[];
    deliveryFee?: number;
    by?: string;
  }): Bill {
    const type = input.type;
    if (!isOrderType(type)) throw new Error(`unknown order type: ${String(type)}`);
    const items = normalizeItems(input.items);
    if (!items.length) throw new Error('the bill needs at least one item');

    const billItems: BillItem[] = items.map((i) => ({
      itemId: i.itemId,
      name: i.name,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      lineTotal: i.quantity * i.unitPrice,
    }));
    const subtotal = billItems.reduce((a, i) => a + i.lineTotal, 0);
    const deliveryFee = deliveryFeeFor(type, subtotal, input.deliveryFee);
    const total = subtotal + deliveryFee;

    const billId = `BILL-${String(++this.billSeq).padStart(5, '0')}`;
    const bill: Bill = {
      id: billId,
      ...(input.orderId ? { orderId: input.orderId } : {}),
      type,
      items: billItems,
      subtotal,
      deliveryFee,
      total,
      status: 'open',
      createdAt: this.now().toISOString(),
      ...(input.by ? { by: input.by } : {}),
    };

    this.bills.set(billId, bill);
    this.persist();

    if (input.orderId) {
      const order = this.orders.get(input.orderId);
      if (order) {
        this.addTimeline(order, 'bill_created', `Bill ${billId} created (${type}, total ${total}${deliveryFee ? ` incl. delivery fee ${deliveryFee}` : ''})`, { ref: billId, by: input.by });
        this.link(input.orderId, 'bill', billId);
        this.persist();
      }
    }

    this.emit('bill.created', { billId, orderId: input.orderId ?? null, type, subtotal, deliveryFee, total, by: input.by ?? null });
    return this.getBill(billId);
  }

  listBills(): Bill[] {
    return [...this.bills.values()].map((b) => ({ ...b, items: b.items.map((i) => ({ ...i })) }));
  }

  getBill(billId: string): Bill {
    const b = this.bills.get(billId);
    if (!b) throw new Error(`unknown bill: ${billId}`);
    return { ...b, items: b.items.map((i) => ({ ...i })) };
  }

  /** Bills of one order (OrderHub-style reference lookup). */
  billsForOrder(orderId: string): Bill[] {
    return this.listBills().filter((b) => b.orderId === orderId);
  }
}

interface PersistedState {
  tables: TableRecord[];
  orders: DineInOrder[];
  kots: Kot[];
  bills?: Bill[];
  seq: number;
  kotSeq: number;
  billSeq?: number;
}

// ---------------------------------------------------------------------------
// Item normalization (a bare string item id is accepted, e.g. items: ['burger']).
// ---------------------------------------------------------------------------

export function normalizeItems(items: OrderItemInput[] | undefined | null): OrderItem[] {
  if (!Array.isArray(items)) return [];
  const out: OrderItem[] = [];
  for (const raw of items) {
    if (typeof raw === 'string') {
      const itemId = raw.trim();
      if (!itemId) continue;
      out.push({ itemId, name: itemId, quantity: 1, unitPrice: 0 });
      continue;
    }
    if (!raw || typeof raw !== 'object') continue;
    const itemId = String(raw.itemId ?? '').trim();
    if (!itemId) continue;
    const quantity = raw.quantity === undefined ? 1 : Math.floor(Number(raw.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) throw new Error(`item ${itemId}: quantity must be a positive integer`);
    const unitPrice = raw.unitPrice === undefined ? 0 : Number(raw.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error(`item ${itemId}: unitPrice must be a non-negative number`);
    out.push({
      itemId,
      name: String(raw.name ?? itemId),
      quantity,
      unitPrice,
    });
  }
  return out;
}

/** Default data dir for the POS state file (same rule as the other modules). */
export function defaultPosDir(): string {
  return getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
}
