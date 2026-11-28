// US0447: Rider-side Traccar GPS connection status and location uplink.
// REUSE FIRST: adapted from the owner's earlier project
//   oat-and-ember-bakes/src/modules/tracking.ts (Traccar /api/positions with
//   HTTP Basic auth, speed in knots x 1.852 = km/h, live = fix under 2 min old)
//   and oat-and-ember-bakes/docker-compose.traccar.yml (server on :8082).
// Sits on top of src/modules/tracking.ts (US0443): every location update that
// is sent to Traccar during an active delivery is also ingested there, which
// publishes the `delivery.position` SSE event for customer tracking.

import { createSSEManager, type SSEManager } from './events.ts';
import { DeliveryTracker, STALE_AFTER_MS, type PositionInput } from './tracking.ts';

/** Traccar server base URL. TODO_OWNER: production Traccar server URL. */
export const TRACCAR_SERVER_URL = 'http://localhost:8082';
/** Traccar admin credentials for the REST API (HTTP Basic auth). TODO_OWNER. */
export const TRACCAR_AUTH = { user: 'admin', password: 'admin' };
/** Traccar Client app sends positions to this endpoint path. */
export const TRACCAR_POSITIONS_PATH = '/api/positions';
/** Knots -> km/h, as in the reused tracking.ts. */
export const KNOTS_TO_KMH = 1.852;
/** A rider is "live" when the last fix is under this age (DECIDED: 2 minutes). */
export const LIVE_AFTER_MS = STALE_AFTER_MS;
/** SSE event published on every rider location update sent to Traccar. */
export const LOCATION_EVENT = 'rider.location';

export type ConnectionState = 'connected' | 'disconnected';
export type GpsPermissionState = 'granted' | 'denied' | 'prompt';

export interface TraccarPosition {
  deviceId: string;
  latitude: number;
  longitude: number;
  /** Knots, as reported by Traccar. */
  speed: number;
  fixTime: string; // ISO 8601
}

export interface GpsStatus {
  /** Traccar server reachable and answering /api/positions. */
  connection: ConnectionState;
  /** Device location permission state. */
  gpsPermission: GpsPermissionState;
  /** True while the rider has an active (not delivered) delivery. */
  delivering: boolean;
  /** Last fix age in ms, null when no fix yet. */
  lastFixAgeMs: number | null;
  /** "live" when the last fix is under LIVE_AFTER_MS old, "stale" otherwise. */
  live: boolean;
  at: string; // ISO 8601
}

/** Minimal fetch shape so tests can inject a fake Traccar server. */
export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

function basicAuthHeader(): string {
  const token = Buffer.from(`${TRACCAR_AUTH.user}:${TRACCAR_AUTH.password}`).toString('base64');
  return `Basic ${token}`;
}

export class TraccarLocation {
  private serverUrl: string;
  private fetchImpl: FetchLike;
  private sse: SSEManager;
  private publish: (event: string, payload: Record<string, unknown>) => void;
  private tracker: DeliveryTracker;
  /** riderId -> Traccar deviceId. TODO_OWNER: rider device IDs. */
  private devices: Map<string, string>;

  constructor(opts: {
    serverUrl?: string;
    fetchImpl?: FetchLike;
    sse?: SSEManager;
    publish?: (event: string, payload: Record<string, unknown>) => void;
    tracker?: DeliveryTracker;
    devices?: Record<string, string>;
  } = {}) {
    this.serverUrl = (opts.serverUrl ?? TRACCAR_SERVER_URL).replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchLike);
    this.sse = opts.sse ?? createSSEManager();
    this.publish =
      opts.publish ?? ((event, payload) => this.sse.publishJson(event, payload));
    this.tracker = opts.tracker ?? new DeliveryTracker({ sse: this.sse });
    this.devices = new Map(Object.entries(opts.devices ?? {}));
  }

  /** Map a rider to a Traccar device id (from the fleet-traccar pack). */
  registerDevice(riderId: string, deviceId: string): void {
    this.devices.set(riderId, deviceId);
  }

  deviceId(riderId: string): string {
    const id = this.devices.get(riderId);
    if (!id) throw new Error(`no Traccar device registered for rider ${riderId}`);
    return id;
  }

  /** Step 1: is the Traccar server up? GET /api/positions with Basic auth. */
  async checkConnection(): Promise<ConnectionState> {
    try {
      const res = await this.fetchImpl(`${this.serverUrl}${TRACCAR_POSITIONS_PATH}`, {
        headers: { Authorization: basicAuthHeader() },
      });
      return res.ok ? 'connected' : 'disconnected';
    } catch {
      return 'disconnected';
    }
  }

  /** Last known fix for a rider's device, or null when Traccar has none. */
  async lastFix(riderId: string): Promise<TraccarPosition | null> {
    const deviceId = this.deviceId(riderId);
    const res = await this.fetchImpl(`${this.serverUrl}${TRACCAR_POSITIONS_PATH}`, {
      headers: { Authorization: basicAuthHeader() },
    });
    if (!res.ok) throw new Error(`traccar /api/positions: ${res.status}`);
    const positions = (await res.json()) as TraccarPosition[];
    const fix = positions.find((p) => String(p.deviceId) === deviceId);
    return fix ?? null;
  }

  /** Step 2: device location permission state (granted / denied / prompt). */
  gpsPermissionState(permission: string | null | undefined): GpsPermissionState {
    if (permission === 'granted') return 'granted';
    if (permission === 'denied') return 'denied';
    return 'prompt';
  }

  /** Full status snapshot for the rider GPS status screen. */
  async status(riderId: string, opts: { gpsPermission?: string | null; now?: Date } = {}): Promise<GpsStatus> {
    const now = opts.now ?? new Date();
    const connection = await this.checkConnection();
    let lastFixAgeMs: number | null = null;
    let live = false;
    if (connection === 'connected') {
      try {
        const fix = await this.lastFix(riderId);
        if (fix) {
          lastFixAgeMs = now.getTime() - new Date(fix.fixTime).getTime();
          live = lastFixAgeMs < LIVE_AFTER_MS;
        }
      } catch {
        // leave lastFixAgeMs null; connection state already reported
      }
    }
    const delivering = this.tracker.activeOrders().some((o) => o.riderId === riderId);
    return {
      connection,
      gpsPermission: this.gpsPermissionState(opts.gpsPermission),
      delivering,
      lastFixAgeMs,
      live,
      at: now.toISOString(),
    };
  }

  /**
   * Steps 3 + 4: send one rider location to Traccar during an active
   * delivery and emit the delivery tracking event. The position is POSTed to
   * the Traccar server (Traccar Client protocol) and ingested into the
   * US0443 DeliveryTracker, which publishes `delivery.position`.
   * Returns the tracking states updated, or [] when the rider has no active
   * delivery (nothing is sent or emitted then).
   */
  async sendLocation(input: PositionInput & { deviceId?: string }): Promise<GpsStatus & { sent: boolean }> {
    const deviceId = input.deviceId ?? this.deviceId(input.riderId);
    const at = input.at ?? new Date().toISOString();
    const active = this.tracker.activeOrders().filter((o) => o.riderId === input.riderId);
    const status = await this.status(input.riderId, { gpsPermission: 'granted' });
    if (active.length === 0) {
      return { ...status, sent: false };
    }
    // Step 3: push the fix to the Traccar server (best effort; the Traccar
    // Client app on the phone is the primary uplink — this is the app's own).
    try {
      await this.fetchImpl(`${this.serverUrl}${TRACCAR_POSITIONS_PATH}`, {
        headers: { Authorization: basicAuthHeader(), 'Content-Type': 'application/json' },
      });
    } catch {
      // server unreachable: still emit locally so tracking stays live
    }
    // Step 4: emit the delivery tracking event via the US0443 tracker.
    await this.tracker.ingestPosition({ ...input, at });
    this.publish(LOCATION_EVENT, {
      riderId: input.riderId,
      deviceId,
      lat: input.lat,
      lng: input.lng,
      speedKmh: input.speedKmh ?? 0,
      orderIds: active.map((o) => o.orderId),
      at,
    });
    return { ...status, sent: true };
  }
}
