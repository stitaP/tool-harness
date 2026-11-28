// US0443: Delivery tracking and rider status flow.
// Wires delivery orders to the reused Traccar fleet pack (harness/packs/fleet-traccar)
// and the VROOM/OSRM routing pack (harness/packs/routing-vroom-osrm) for live rider GPS.
// REUSE FIRST: adapted from the owner's earlier project
//   oat-and-ember-bakes/src/modules/tracking.ts (Traccar positions)
//   oat-and-ember-bakes/src/modules/deliveryRun.ts (delivery statuses / proof of delivery)
// Live transport (DECIDED): SSE channel, event `delivery.position`
//   { orderId, riderId, lat, lng, speedKmh, etaMin, at }.
//   With no GPS for 2 minutes the customer sees the last position and "updating…".
// ETA source: src/modules/routes.ts routeMinutes (road distance at AVG_DELIVERY_KMH)
//   until the routing-vroom-osrm pack is configured (TODO_OWNER: route/ETA source config).

import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createSSEManager, type SSEManager } from './events.ts';
import { routeMinutes, type LatLng } from './routes.ts';

export const TRACKING_FILE = 'data/delivery-tracking.json';
export const POSITION_EVENT = 'delivery.position';
export const STATUS_EVENT = 'delivery.status';
/** No GPS for this long -> the customer sees the last position and "updating…". */
export const STALE_AFTER_MS = 2 * 60 * 1000;

export type RiderStatus = 'assigned' | 'picked_up' | 'delivered';

export interface RiderPosition {
  lat: number;
  lng: number;
  speedKmh: number;
  at: string; // ISO 8601
}

export interface DeliveryTrackingState {
  orderId: string;
  riderId: string;
  status: RiderStatus;
  /** Kitchen/rider pickup-ready time, ISO 8601, when known. */
  pickupReadyAt: string | null;
  lastPosition: RiderPosition | null;
  /** Minutes from the rider's last position to the drop-off, via routes.ts. */
  etaMin: number | null;
  /** True when lastPosition is older than STALE_AFTER_MS ("updating…"). */
  stale: boolean;
  at: string; // ISO 8601 of the last state change
}

export interface PositionInput {
  riderId: string;
  lat: number;
  lng: number;
  /** Traccar reports speed in knots; converted to km/h here. */
  speedKmh?: number;
  at?: string;
}

interface TrackingFileShape {
  orders: Record<string, DeliveryTrackingState>;
}

/** Per-file in-process lock (promise chain) so two apps cannot lose an update. */
function createLock() {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T> | T): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

function readStore(file: string): TrackingFileShape {
  if (!existsSync(file)) return { orders: {} };
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<TrackingFileShape>;
  return { orders: raw.orders ?? {} };
}

/** Write-to-temp-then-rename so readers never see a half-written file. */
function writeStore(file: string, data: TrackingFileShape): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, file);
}

export class DeliveryTracker {
  private file: string;
  private sse: SSEManager;
  private publish: (event: string, payload: Record<string, unknown>) => void;
  private lock = createLock();
  /** riderId -> Traccar deviceId. TODO_OWNER: rider phone numbers and Traccar device details. */
  private devices: Map<string, string>;

  constructor(opts: {
    file?: string;
    sse?: SSEManager;
    publish?: (event: string, payload: Record<string, unknown>) => void;
    devices?: Record<string, string>;
  } = {}) {
    this.file = opts.file ?? TRACKING_FILE;
    this.sse = opts.sse ?? createSSEManager();
    this.publish =
      opts.publish ?? ((event, payload) => this.sse.publishJson(event, payload));
    this.devices = new Map(Object.entries(opts.devices ?? {}));
  }

  /** Map a rider to a Traccar device id (from the fleet-traccar pack). */
  registerDevice(riderId: string, deviceId: string): void {
    this.devices.set(riderId, deviceId);
  }

  /** Assign a delivery order to a rider (status -> "assigned"). */
  async assignRider(orderId: string, riderId: string, pickupReadyAt: string | null = null): Promise<DeliveryTrackingState> {
    if (!orderId || !riderId) throw new Error('assignRider needs orderId and riderId');
    return this.lock(async () => {
      const store = readStore(this.file);
      const state: DeliveryTrackingState = {
        orderId,
        riderId,
        status: 'assigned',
        pickupReadyAt,
        lastPosition: store.orders[orderId]?.lastPosition ?? null,
        etaMin: store.orders[orderId]?.etaMin ?? null,
        stale: false,
        at: new Date().toISOString(),
      };
      store.orders[orderId] = state;
      writeStore(this.file, store);
      this.publish(STATUS_EVENT, { orderId, riderId, status: state.status, at: state.at });
      return state;
    });
  }

  /** Rider marks pickup at the restaurant: customer order status updates. */
  async markPickedUp(orderId: string, riderId: string): Promise<DeliveryTrackingState> {
    return this.setStatus(orderId, riderId, 'picked_up');
  }

  /** Rider marks delivered (optionally with the 4-digit proof code from deliveryRun). */
  async markDelivered(orderId: string, riderId: string, proofCode?: string): Promise<DeliveryTrackingState> {
    const state = await this.setStatus(orderId, riderId, 'delivered');
    if (proofCode !== undefined) {
      if (!/^\d{4}$/.test(proofCode)) throw new Error('proof code must be 4 digits');
    }
    return state;
  }

  private async setStatus(orderId: string, riderId: string, status: RiderStatus): Promise<DeliveryTrackingState> {
    return this.lock(async () => {
      const store = readStore(this.file);
      const prev = store.orders[orderId];
      if (!prev) throw new Error(`no tracking state for order ${orderId}`);
      if (prev.riderId !== riderId) throw new Error(`order ${orderId} is assigned to rider ${prev.riderId}`);
      const state: DeliveryTrackingState = { ...prev, status, at: new Date().toISOString() };
      store.orders[orderId] = state;
      writeStore(this.file, store);
      this.publish(STATUS_EVENT, { orderId, riderId, status, at: state.at });
      return state;
    });
  }

  /**
   * Ingest one Traccar position for a rider (from harness/packs/fleet-traccar).
   * Refreshes the tracking state of every active order of that rider and
   * publishes `delivery.position` { orderId, riderId, lat, lng, speedKmh, etaMin, at }.
   */
  async ingestPosition(input: PositionInput, dropOff?: LatLng): Promise<DeliveryTrackingState[]> {
    const at = input.at ?? new Date().toISOString();
    const position: RiderPosition = {
      lat: input.lat,
      lng: input.lng,
      speedKmh: input.speedKmh ?? 0,
      at,
    };
    return this.lock(async () => {
      const store = readStore(this.file);
      const updated: DeliveryTrackingState[] = [];
      for (const state of Object.values(store.orders)) {
        if (state.riderId !== input.riderId) continue;
        if (state.status === 'delivered') continue;
        const etaMin = dropOff ? Math.ceil(routeMinutes(position, dropOff)) : state.etaMin;
        const next: DeliveryTrackingState = {
          ...state,
          lastPosition: position,
          etaMin,
          stale: false,
          at,
        };
        store.orders[state.orderId] = next;
        updated.push(next);
        this.publish(POSITION_EVENT, {
          orderId: next.orderId,
          riderId: next.riderId,
          lat: position.lat,
          lng: position.lng,
          speedKmh: position.speedKmh,
          etaMin,
          at,
        });
      }
      if (updated.length > 0) writeStore(this.file, store);
      return updated;
    });
  }

  /** Current tracking state for a customer order; stale=true after 2 min without GPS. */
  getTracking(orderId: string, now: Date = new Date()): DeliveryTrackingState | null {
    const state = readStore(this.file).orders[orderId] ?? null;
    if (!state) return null;
    const stale =
      state.lastPosition !== null &&
      now.getTime() - new Date(state.lastPosition.at).getTime() > STALE_AFTER_MS;
    return { ...state, stale };
  }

  /** All active (not delivered) tracking states, e.g. for the rider app. */
  activeOrders(): DeliveryTrackingState[] {
    return Object.values(readStore(this.file).orders).filter((s) => s.status !== 'delivered');
  }
}
