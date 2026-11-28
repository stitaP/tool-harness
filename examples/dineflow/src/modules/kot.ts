// US0413: KOT (kitchen order ticket) generation and kitchen ticket flow (epic MF041 / E2).
// Plain TypeScript module in src/modules/, no dependencies, JSON persistence under
// data/ via the shared jsonStore (US0401).
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 7:  DineFlow is a restaurant POS ... kitchen order tickets ...
//   line 23: kitchen staff: 1 head chef, 8 cooks with different station skills
//            and shifts (lunch 11:00-16:00, dinner 18:00-23:30).
//   line 35: owner dashboard shows kitchen load per cook.
//
// Reuse (owner's rule — copy and adapt, do not rewrite):
//   - src/modules/orders.ts (US0411/US0412): OrderItemInput / OrderItem /
//     normalizeItems are imported, not rewritten; the KOT line items are built
//     from the same normalized order items the cashier captured, and the KOT
//     id format KOT-00001 follows the KOT-00001 format already used there.
//   - Raktim94/nodedr-restaurant-pos (card reference): the concepts copied into
//     this module are "one KOT per order round" and a KDS-style queue of pending
//     tickets for the kitchen display. The repo is not forked; its KOT-per-order
//     idea is extended here to KOT-per-round with station routing.
//
// TODO_OWNER: kitchen station names and KOT numbering preferences — asked on
// ticket US0413. Until the owner answers:
//   - every item routes to the single default station DEFAULT_STATION ('kitchen'),
//   - KOT numbers are sequential per day-service: KOT-00001, KOT-00002, ...
// A per-item station routing map (Record<itemId, stationId>) can be passed to
// the constructor; when an item has no mapping, the default station is used
// (see routeStation).

import {
  DEFAULT_DATA_DIR,
  getDataDir,
  readJson,
  writeJsonAtomic,
} from '../lib/jsonStore.ts';
import { normalizeItems } from './orders.ts';
import type { OrderItemInput } from './orders.ts';

// ---------------------------------------------------------------------------
// Stations and station routing.
// ---------------------------------------------------------------------------

export interface KitchenStation {
  id: string;
  label: string;
}

/**
 * Default station used when no station mapping exists for an item.
 * TODO_OWNER: the real kitchen station names (grill, tandoor, fry, cold, ...)
 * — asked on ticket US0413; until then one shared 'kitchen' station is used.
 */
export const DEFAULT_STATION_ID = 'kitchen';

export const DEFAULT_STATIONS: KitchenStation[] = [
  { id: DEFAULT_STATION_ID, label: 'Kitchen' },
];

/** Per-item station routing: itemId -> stationId. */
export type StationRouting = Record<string, string>;

// ---------------------------------------------------------------------------
// KOT records.
// ---------------------------------------------------------------------------

export type KotStatus = 'pending' | 'prepared';

/** One line on a kitchen ticket — the details the kitchen needs to cook it. */
export interface KotLineItem {
  itemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  /** Station this line is routed to (routeStation). */
  station: string;
  /** Free-text note from the cashier, e.g. "no onion" (optional). */
  note?: string;
}

export interface Kot {
  /** Ticket id and printed number, e.g. KOT-00001 (sequential, see KOT_ID_PREFIX). */
  id: string;
  number: number;
  orderId: string;
  /** 1-based order round: round 1 is the first KOT of the order, round 2 the second. */
  round: number;
  /** Table the order belongs to; 'counter' for takeaway/delivery/online. */
  tableId: string;
  items: KotLineItem[];
  /** Distinct stations this ticket routes to (kitchen load per station). */
  stations: string[];
  status: KotStatus;
  createdAt: string;
  preparedAt?: string;
  by?: string;
}

export const KOT_ID_PREFIX = 'KOT';

export const KOT_STATE_FILE = 'kots.json';

export function isKotStatus(value: unknown): value is KotStatus {
  return value === 'pending' || value === 'prepared';
}

/** KOT id from its sequence number: KOT-00001. */
export function kotIdForNumber(n: number): string {
  return `${KOT_ID_PREFIX}-${String(n).padStart(5, '0')}`;
}

// ---------------------------------------------------------------------------
// KotService: one KOT per order round + the kitchen (KDS) queue.
// ---------------------------------------------------------------------------

export interface KotEvent {
  event: string;
  data: unknown;
}

export interface KotServiceOptions {
  /** When set, KOTs are persisted as JSON under this data dir (jsonStore). */
  dir?: string;
  now?: () => Date;
  /** Kitchen stations; defaults to the single TODO_OWNER default station. */
  stations?: KitchenStation[];
  /** Per-item station routing map (itemId -> stationId). */
  routing?: StationRouting;
  /** Station used when an item has no routing entry; default 'kitchen'. */
  defaultStation?: string;
}

export interface GenerateKotInput {
  orderId: string;
  items: OrderItemInput[];
  tableId?: string;
  /** Explicit round number; omit to let startRound assign the next round. */
  round?: number;
  by?: string;
}

interface PersistedState {
  kots: Kot[];
  seq: number;
  rounds: Array<{ orderId: string; round: number }>;
}

export class KotService {
  private kots = new Map<string, Kot>();
  private seq = 0;
  private rounds = new Map<string, number>();
  private stations: KitchenStation[];
  private routing: StationRouting;
  private defaultStation: string;
  private dir?: string;
  private now: () => Date;
  onEvent: ((evt: KotEvent) => void) | null = null;

  constructor(opts: KotServiceOptions = {}) {
    this.dir = opts.dir;
    this.now = opts.now ?? (() => new Date());
    this.stations = opts.stations ?? DEFAULT_STATIONS;
    this.routing = opts.routing ?? {};
    this.defaultStation = opts.defaultStation ?? DEFAULT_STATION_ID;
    if (this.dir) {
      const persisted = readJson<PersistedState>(this.dir, KOT_STATE_FILE, {
        kots: [],
        seq: 0,
        rounds: [],
      });
      for (const k of persisted.kots) this.kots.set(k.id, { ...k, items: k.items.map((i) => ({ ...i })) });
      this.seq = persisted.seq;
      for (const r of persisted.rounds ?? []) this.rounds.set(r.orderId, r.round);
    }
  }

  // -- persistence ----------------------------------------------------------

  private persist(): void {
    if (!this.dir) return;
    writeJsonAtomic(this.dir, KOT_STATE_FILE, this.snapshot());
  }

  private snapshot(): PersistedState {
    return {
      kots: [...this.kots.values()].map((k) => ({ ...k, items: k.items.map((i) => ({ ...i })) })),
      seq: this.seq,
      rounds: [...this.rounds.entries()].map(([orderId, round]) => ({ orderId, round })),
    };
  }

  private emit(event: string, data: unknown): void {
    this.onEvent?.({ event, data });
  }

  // -- stations -------------------------------------------------------------

  listStations(): KitchenStation[] {
    return this.stations.map((s) => ({ ...s }));
  }

  /**
   * Station a menu item is routed to (Raktim94/nodedr-restaurant-pos station
   * mapping concept). When no station mapping exists for the item, the default
   * station is used — the ticket is never dropped, it goes to the main kitchen.
   */
  routeStation(itemId: string): string {
    const mapped = this.routing[itemId];
    if (mapped && this.stations.some((s) => s.id === mapped)) return mapped;
    if (mapped) return mapped; // mapping names a station not yet declared: keep it
    return this.defaultStation;
  }

  // -- KOT generation -------------------------------------------------------

  /**
   * Generate one KOT for an order round with line items and timestamps.
   *   - items are normalized with the shared normalizeItems (US0411), so a
   *     bare string item id is accepted, e.g. items: ['burger']
   *   - empty item list -> error, no KOT is created
   *   - the KOT number is sequential: KOT-00001, KOT-00002, ...
   *   - each line item carries the station it routes to
   */
  generateKot(input: GenerateKotInput): Kot {
    const orderId = String(input.orderId ?? '').trim();
    if (!orderId) throw new Error('the KOT needs an orderId');
    const items = normalizeItems(input.items);
    if (!items.length) throw new Error('the KOT needs at least one item');

    const round = input.round ?? this.nextRound(orderId);
    if (!Number.isInteger(round) || round < 1) throw new Error('round must be a positive integer');

    const number = ++this.seq;
    const id = kotIdForNumber(number);
    const now = this.now().toISOString();
    const tableId = input.tableId ?? 'counter';

    const lineItems: KotLineItem[] = items.map((i) => ({
      itemId: i.itemId,
      name: i.name,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      station: this.routeStation(i.itemId),
    }));
    const stations = [...new Set(lineItems.map((l) => l.station))];

    const kot: Kot = {
      id,
      number,
      orderId,
      round,
      tableId,
      items: lineItems,
      stations,
      status: 'pending',
      createdAt: now,
      ...(input.by ? { by: input.by } : {}),
    };

    this.kots.set(id, kot);
    this.rounds.set(orderId, Math.max(this.rounds.get(orderId) ?? 0, round));
    this.persist();

    this.emit('kot.created', {
      kotId: id,
      number,
      orderId,
      round,
      tableId,
      stations,
      items: lineItems,
      by: input.by ?? null,
    });

    return this.getKot(id);
  }

  /**
   * Start a new order round for an existing order: generates a separate KOT
   * with the next round number. The earlier KOTs of the order are NOT
   * invalidated or superseded — they stay in the queue until prepared, the new
   * round is an additional ticket (kitchen fires the rounds in order).
   */
  startRound(orderId: string, input: { items: OrderItemInput[]; tableId?: string; by?: string }): Kot {
    return this.generateKot({ orderId, items: input.items, tableId: input.tableId, by: input.by });
  }

  /** Next round number for an order (1 for the first round). */
  nextRound(orderId: string): number {
    return (this.rounds.get(orderId) ?? 0) + 1;
  }

  /** Current round number of an order (0 when no KOT exists yet). */
  currentRound(orderId: string): number {
    return this.rounds.get(orderId) ?? 0;
  }

  // -- lookups and the kitchen (KDS) queue ----------------------------------

  getKot(kotId: string): Kot {
    const k = this.kots.get(kotId);
    if (!k) throw new Error(`unknown KOT: ${kotId}`);
    return { ...k, items: k.items.map((i) => ({ ...i })) };
  }

  listKots(): Kot[] {
    return [...this.kots.values()]
      .map((k) => ({ ...k, items: k.items.map((i) => ({ ...i })) }))
      .sort((a, b) => a.number - b.number);
  }

  kotsForOrder(orderId: string): Kot[] {
    return this.listKots().filter((k) => k.orderId === orderId);
  }

  /**
   * KDS queue: pending tickets for the kitchen display, oldest first
   * (Raktim94/nodedr-restaurant-pos KDS queue concept).
   */
  queue(): Kot[] {
    return this.listKots().filter((k) => k.status === 'pending');
  }

  /** Kitchen load per station: how many pending lines each station has. */
  loadPerStation(): Record<string, number> {
    const load: Record<string, number> = {};
    for (const k of this.queue()) {
      for (const item of k.items) {
        load[item.station] = (load[item.station] ?? 0) + item.quantity;
      }
    }
    return load;
  }

  /** Kitchen marks a ticket prepared (KDS: ticket leaves the pending queue). */
  markPrepared(kotId: string, by?: string): Kot {
    const k = this.kots.get(kotId);
    if (!k) throw new Error(`unknown KOT: ${kotId}`);
    if (k.status !== 'pending') throw new Error(`KOT ${kotId} is not pending (status: ${k.status})`);
    k.status = 'prepared';
    k.preparedAt = this.now().toISOString();
    this.persist();
    this.emit('kot.prepared', { kotId, orderId: k.orderId, round: k.round, by: by ?? null });
    return this.getKot(kotId);
  }
}

/** Default data dir for the KOT state file (same rule as the other modules). */
export function defaultKotDir(): string {
  return getDataDir({ ...process.env, DATA_DIR: process.env.DATA_DIR || DEFAULT_DATA_DIR });
}
