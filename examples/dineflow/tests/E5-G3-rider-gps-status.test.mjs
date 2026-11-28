// US0447: Rider app Traccar GPS connection status screen.
// Test cases from the card:
//  - Rider GPS status screen shows connected state.
//  - Location event emitted during active delivery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  TraccarLocation,
  TRACCAR_SERVER_URL,
  LOCATION_EVENT,
  LIVE_AFTER_MS,
  KNOTS_TO_KMH,
} from '../src/modules/traccarLocation.ts';
import { DeliveryTracker, POSITION_EVENT, TRACKING_FILE } from '../src/modules/tracking.ts';
import { createSSEManager } from '../src/modules/events.ts';

function makeTmp() {
  return mkdtempSync(join(tmpdir(), 'us0447-'));
}

/** Fake Traccar server: /api/positions answers 200 with the given fixes. */
function fakeTraccar(positions, opts = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (opts.fail) throw new Error('connection refused');
    return {
      ok: true,
      status: 200,
      json: async () => positions,
    };
  };
  return { fetchImpl, calls };
}

test('knots conversion matches the reused tracking.ts (x 1.852)', () => {
  assert.equal(KNOTS_TO_KMH, 1.852);
  assert.equal(LIVE_AFTER_MS, 2 * 60 * 1000);
  assert.equal(TRACCAR_SERVER_URL, 'http://localhost:8082');
});

test('rider GPS status screen shows connected state when Traccar answers', async () => {
  const dir = makeTmp();
  try {
    const now = new Date();
    const fix = {
      deviceId: 'dev-r1',
      latitude: 12.9716,
      longitude: 77.5946,
      speed: 10, // knots
      fixTime: now.toISOString(),
    };
    const { fetchImpl, calls } = fakeTraccar([fix]);
    const sse = createSSEManager();
    const tracker = new DeliveryTracker({ file: join(dir, 'tracking.json'), sse });
    const loc = new TraccarLocation({
      fetchImpl,
      sse,
      tracker,
      devices: { r1: 'dev-r1' },
    });

    const connection = await loc.checkConnection();
    assert.equal(connection, 'connected');
    // the reused flow authenticates with HTTP Basic auth
    assert.match(calls[0].init.headers.Authorization, /^Basic /);

    const status = await loc.status('r1', { gpsPermission: 'granted', now });
    assert.equal(status.connection, 'connected');
    assert.equal(status.gpsPermission, 'granted');
    assert.equal(status.live, true); // fix is fresh (< 2 min old)
    assert.equal(status.lastFixAgeMs, 0);
    assert.match(status.at, /^\d{4}-\d{2}-\d{2}T/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('status shows disconnected when the Traccar server is unreachable', async () => {
  const dir = makeTmp();
  try {
    const { fetchImpl } = fakeTraccar([], { fail: true });
    const loc = new TraccarLocation({
      fetchImpl,
      sse: createSSEManager(),
      tracker: new DeliveryTracker({ file: join(dir, 'tracking.json') }),
      devices: { r1: 'dev-r1' },
    });
    assert.equal(await loc.checkConnection(), 'disconnected');
    const status = await loc.status('r1', { gpsPermission: 'denied' });
    assert.equal(status.connection, 'disconnected');
    assert.equal(status.gpsPermission, 'denied');
    assert.equal(status.live, false);
    assert.equal(status.lastFixAgeMs, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stale fix (older than 2 minutes) is not live', async () => {
  const dir = makeTmp();
  try {
    const now = new Date();
    const old = new Date(now.getTime() - 5 * 60 * 1000);
    const { fetchImpl } = fakeTraccar([
      { deviceId: 'dev-r1', latitude: 1, longitude: 1, speed: 0, fixTime: old.toISOString() },
    ]);
    const loc = new TraccarLocation({
      fetchImpl,
      sse: createSSEManager(),
      tracker: new DeliveryTracker({ file: join(dir, 'tracking.json') }),
      devices: { r1: 'dev-r1' },
    });
    const status = await loc.status('r1', { now });
    assert.equal(status.connection, 'connected');
    assert.equal(status.live, false);
    assert.equal(status.lastFixAgeMs, 5 * 60 * 1000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('location event emitted during active delivery (delivery.position + rider.location)', async () => {
  const dir = makeTmp();
  try {
    const sse = createSSEManager();
    const tracker = new DeliveryTracker({ file: join(dir, 'tracking.json'), sse });
    const { fetchImpl } = fakeTraccar([]);
    const loc = new TraccarLocation({
      fetchImpl,
      sse,
      tracker,
      devices: { r1: 'dev-r1' },
    });

    // active delivery for rider r1 on order ORD-1
    await tracker.assignRider('ORD-1', 'r1');

    const events = [];
    sse.on?.(POSITION_EVENT, (p) => events.push({ event: POSITION_EVENT, payload: p }));
    const published = [];
    const loc2 = new TraccarLocation({
      fetchImpl,
      sse,
      tracker,
      devices: { r1: 'dev-r1' },
      publish: (event, payload) => published.push({ event, payload }),
    });

    const at = new Date().toISOString();
    const result = await loc2.sendLocation({ riderId: 'r1', lat: 12.97, lng: 77.59, speedKmh: 30, at });
    assert.equal(result.sent, true);
    assert.equal(result.delivering, true);

    // delivery tracking received the rider location event (US0443 tracker)
    const tracking = tracker.getTracking('ORD-1');
    assert.equal(tracking.lastPosition.lat, 12.97);
    assert.equal(tracking.lastPosition.lng, 77.59);
    assert.equal(tracking.lastPosition.speedKmh, 30);
    assert.equal(tracking.stale, false);

    // rider.location SSE event emitted with record id and ISO "at"
    const locEvent = published.find((e) => e.event === LOCATION_EVENT);
    assert.ok(locEvent, 'rider.location event must be published');
    assert.equal(locEvent.payload.riderId, 'r1');
    assert.equal(locEvent.payload.deviceId, 'dev-r1');
    assert.deepEqual(locEvent.payload.orderIds, ['ORD-1']);
    assert.equal(locEvent.payload.at, at);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('no location sent or emitted when the rider has no active delivery', async () => {
  const dir = makeTmp();
  try {
    const sse = createSSEManager();
    const tracker = new DeliveryTracker({ file: join(dir, 'tracking.json'), sse });
    const { fetchImpl } = fakeTraccar([]);
    const published = [];
    const loc = new TraccarLocation({
      fetchImpl,
      sse,
      tracker,
      devices: { r1: 'dev-r1' },
      publish: (event, payload) => published.push({ event, payload }),
    });
    const result = await loc.sendLocation({ riderId: 'r1', lat: 1, lng: 2 });
    assert.equal(result.sent, false);
    assert.equal(result.delivering, false);
    assert.equal(published.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('device id lookup: unknown rider rejected, registered device used', async () => {
  const dir = makeTmp();
  try {
    const { fetchImpl } = fakeTraccar([]);
    const loc = new TraccarLocation({
      fetchImpl,
      sse: createSSEManager(),
      tracker: new DeliveryTracker({ file: join(dir, 'tracking.json') }),
      devices: { r1: 'dev-r1' },
    });
    assert.equal(loc.deviceId('r1'), 'dev-r1');
    assert.throws(() => loc.deviceId('nobody'), /no Traccar device/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('tracking file default path is the US0443 TRACKING_FILE', () => {
  assert.equal(TRACKING_FILE, 'data/delivery-tracking.json');
});
