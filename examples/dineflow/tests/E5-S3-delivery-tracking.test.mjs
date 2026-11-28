// US0443: Delivery tracking and rider status flow.
// Given a delivery order is assigned to a rider, when the rider marks pickup,
// then the customer order status updates.
// Given rider GPS position changes, when tracking updates arrive, then the
// delivery tracking state refreshes (SSE delivery.position + stored state).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { DeliveryTracker, POSITION_EVENT, STATUS_EVENT, STALE_AFTER_MS } = await import(
  '../src/modules/tracking.ts'
);

function makeTracker(dir, extra = {}) {
  const events = [];
  const tracker = new DeliveryTracker({
    file: join(dir, 'delivery-tracking.json'),
    publish: (event, payload) => events.push({ event, payload }),
    ...extra,
  });
  return { tracker, events };
}

test('rider assignment then pickup updates the customer order status', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'e5s3-'));
  try {
    const { tracker, events } = makeTracker(dir);
    const assigned = await tracker.assignRider('ORD-1', 'rider-1', '2026-11-27T12:00:00.000Z');
    assert.equal(assigned.status, 'assigned');
    assert.equal(assigned.pickupReadyAt, '2026-11-27T12:00:00.000Z');

    const picked = await tracker.markPickedUp('ORD-1', 'rider-1');
    assert.equal(picked.status, 'picked_up');

    // The customer-visible state reflects the pickup.
    const view = tracker.getTracking('ORD-1');
    assert.equal(view.status, 'picked_up');
    assert.equal(view.riderId, 'rider-1');

    // Status events were published on the SSE channel.
    const statuses = events.filter((e) => e.event === STATUS_EVENT).map((e) => e.payload);
    assert.deepEqual(
      statuses.map((s) => s.status),
      ['assigned', 'picked_up'],
    );
    assert.ok(statuses.every((s) => s.orderId === 'ORD-1' && typeof s.at === 'string'));

    const delivered = await tracker.markDelivered('ORD-1', 'rider-1', '1234');
    assert.equal(delivered.status, 'delivered');
    assert.equal(tracker.getTracking('ORD-1').status, 'delivered');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rider GPS position changes refresh the delivery tracking state and publish delivery.position', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'e5s3-'));
  try {
    const { tracker, events } = makeTracker(dir);
    await tracker.assignRider('ORD-2', 'rider-9');
    const dropOff = { lat: 12.9716, lng: 77.5946 };

    const [s1] = await tracker.ingestPosition(
      { riderId: 'rider-9', lat: 12.9, lng: 77.5, speedKmh: 24 },
      dropOff,
    );
    assert.equal(s1.lastPosition.lat, 12.9);
    assert.equal(s1.lastPosition.speedKmh, 24);
    assert.equal(s1.stale, false);
    assert.ok(s1.etaMin !== null && s1.etaMin > 0);

    const [s2] = await tracker.ingestPosition(
      { riderId: 'rider-9', lat: 12.95, lng: 77.58, speedKmh: 18, at: '2026-11-27T12:05:00.000Z' },
      dropOff,
    );
    assert.equal(s2.lastPosition.lat, 12.95);
    // ETA shrinks as the rider gets closer.
    assert.ok(s2.etaMin <= s1.etaMin);

    // SSE delivery.position events carry the decided payload shape.
    const positions = events.filter((e) => e.event === POSITION_EVENT).map((e) => e.payload);
    assert.equal(positions.length, 2);
    for (const p of positions) {
      assert.equal(p.orderId, 'ORD-2');
      assert.equal(p.riderId, 'rider-9');
      assert.equal(typeof p.lat, 'number');
      assert.equal(typeof p.lng, 'number');
      assert.equal(typeof p.speedKmh, 'number');
      assert.equal(typeof p.etaMin, 'number');
      assert.equal(typeof p.at, 'string');
    }

    // No GPS for 2 minutes -> customer sees the last position and "updating…" (stale).
    const later = new Date(new Date(s2.lastPosition.at).getTime() + STALE_AFTER_MS + 1000);
    const view = tracker.getTracking('ORD-2', later);
    assert.equal(view.stale, true);
    assert.equal(view.lastPosition.lat, 12.95);
    const fresh = tracker.getTracking('ORD-2', new Date(s2.lastPosition.at));
    assert.equal(fresh.stale, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('positions of other riders and delivered orders do not refresh', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'e5s3-'));
  try {
    const { tracker, events } = makeTracker(dir);
    await tracker.assignRider('ORD-3', 'rider-a');
    await tracker.assignRider('ORD-4', 'rider-b');
    await tracker.markDelivered('ORD-4', 'rider-b', '0000');

    const updated = await tracker.ingestPosition({ riderId: 'rider-a', lat: 1, lng: 1 });
    assert.deepEqual(
      updated.map((s) => s.orderId),
      ['ORD-3'],
    );
    assert.equal(events.filter((e) => e.event === POSITION_EVENT).length, 1);

    // Wrong rider cannot move another rider's order.
    await assert.rejects(() => tracker.markPickedUp('ORD-3', 'rider-b'), /assigned to rider/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
