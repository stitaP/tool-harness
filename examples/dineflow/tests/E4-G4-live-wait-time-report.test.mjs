// US0439: Live wait time report screen — tests.
// Run: node --test tests/E4-G4-live-wait-time-report.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  WAIT_REPORT_EVENT,
  STATION_READY_LOAD_MIN,
  buildWaitTimeReport,
  activeOrderWaits,
  stationReadiness,
  trackWaitEvent,
  waitAccuracyOf,
  publishWaitReport,
} from '../src/modules/waitTimeReport.ts';
import { SSEManager } from '../src/modules/events.ts';
import { WAIT_UPDATED_EVENT } from '../src/modules/wait-time.ts';

const NOW = '2026-11-27T12:00:00.000Z';

function dish(dishId, status, estimatedReadyAt) {
  return { dishId, status, estimatedReadyAt };
}

function queueState() {
  return {
    queues: {
      grill: { cookId: 'cook-1', dishes: [dish('d1', 'cooking', '2026-11-27T12:10:00.000Z'), dish('d2', 'queued', '2026-11-27T12:25:00.000Z')] },
      tandoor: { cookId: 'cook-2', dishes: [dish('d3', 'queued', '2026-11-27T12:08:00.000Z')] },
    },
  };
}

const stations = [
  { id: 'grill', name: 'Grill', prepMinutes: 10 },
  { id: 'tandoor', name: 'Tandoor', prepMinutes: 8 },
];

test('live wait time report displays active orders', () => {
  const orders = [
    { orderId: 'ORD-1', table: 'T3', dishIds: ['d1', 'd2'] },
    { orderId: 'ORD-2', table: 'T5', dishIds: ['d3'] },
    { orderId: 'ORD-3', table: 'T7', dishIds: ['d-done'] }, // not in any queue -> not active
  ];
  const report = buildWaitTimeReport(orders, queueState(), stations, undefined, NOW);
  assert.equal(report.kind, 'waitTimeReport');
  assert.equal(report.activeOrderCount, 2);
  const ids = report.activeOrders.map((o) => o.orderId);
  assert.deepEqual(ids, ['ORD-2', 'ORD-1']); // sorted by waitMinutes ascending
  const ord1 = report.activeOrders.find((o) => o.orderId === 'ORD-1');
  assert.equal(ord1.table, 'T3');
  assert.equal(ord1.dishCount, 2);
  assert.equal(ord1.queuedCount, 1);
  assert.equal(ord1.cookingCount, 1);
  assert.equal(ord1.status, 'mixed');
  assert.equal(ord1.estimatedReadyAt, '2026-11-27T12:10:00.000Z');
  assert.equal(ord1.waitMinutes, 10);
  const ord2 = report.activeOrders.find((o) => o.orderId === 'ORD-2');
  assert.equal(ord2.waitMinutes, 8);
  assert.equal(ord2.status, 'queued');
});

test('kitchen station readiness reflects queue load', () => {
  const report = buildWaitTimeReport([], queueState(), stations, undefined, NOW);
  assert.equal(report.stations.length, 2);
  const grill = report.stations.find((s) => s.stationId === 'grill');
  assert.equal(grill.queued, 1);
  assert.equal(grill.cooking, 1);
  assert.equal(grill.loadMinutes, 10);
  assert.equal(grill.ready, 10 <= STATION_READY_LOAD_MIN ? true : false);
  assert.equal(grill.ready, false);
  const tandoor = report.stations.find((s) => s.stationId === 'tandoor');
  assert.equal(tandoor.loadMinutes, 8);
  assert.equal(tandoor.ready, false);
  // A station with no queued dishes is ready.
  const empty = stationReadiness([{ id: 'cold', name: 'Cold', prepMinutes: 5 }], queueState());
  assert.equal(empty[0].ready, true);
  assert.equal(empty[0].loadMinutes, 0);
});

test('report updates when order status changes (wait.updated event)', () => {
  const sse = new SSEManager();
  const received = [];
  // Mock SSE client: SSEManager.subscribe needs req/res; capture frames via res.write.
  const frames = [];
  const res = {
    writeHead() {},
    flushHeaders() {},
    write(chunk) { frames.push(String(chunk)); },
    on() {},
    writableEnded: false,
    destroyed: false,
  };
  const req = { on() {} };
  sse.subscribe(req, res);
  const parseFrames = () =>
    frames
      .join('')
      .split('\n\n')
      .filter((f) => f.startsWith('event:'))
      .map((f) => {
        const event = f.match(/^event: (.+)$/m)[1];
        const data = f.match(/^data: (.+)$/m)[1];
        return { event, data: JSON.parse(data) };
      });

  const before = buildWaitTimeReport(
    [{ orderId: 'ORD-9', table: 'T1', dishIds: ['d1'] }],
    { queues: { grill: { cookId: 'c', dishes: [dish('d1', 'queued', '2026-11-27T12:30:00.000Z')] } } },
    stations,
    undefined,
    NOW,
  );
  publishWaitReport(sse, before);
  assert.equal(before.activeOrders[0].status, 'queued');
  assert.equal(before.activeOrders[0].waitMinutes, 30);

  // Dish starts cooking -> earlier ready time -> report changes.
  const after = buildWaitTimeReport(
    [{ orderId: 'ORD-9', table: 'T1', dishIds: ['d1'] }],
    { queues: { grill: { cookId: 'c', dishes: [dish('d1', 'cooking', '2026-11-27T12:05:00.000Z')] } } },
    stations,
    undefined,
    NOW,
  );
  publishWaitReport(sse, after);
  assert.equal(after.activeOrders[0].status, 'cooking');
  assert.equal(after.activeOrders[0].waitMinutes, 5);
  assert.notEqual(after.activeOrders[0].waitMinutes, before.activeOrders[0].waitMinutes);

  // Both frames went out on the SSE channel with id + ISO at.
  const reportEvents = parseFrames().filter((e) => e.event === WAIT_REPORT_EVENT);
  assert.equal(reportEvents.length, 2);
  for (const e of reportEvents) {
    assert.ok(e.data.id, 'payload has record id');
    assert.ok(!Number.isNaN(Date.parse(e.data.at)), 'payload has ISO at');
  }
  assert.equal(WAIT_UPDATED_EVENT, 'wait.updated');
});

test('wait accuracy metric folds wait.updated payloads (reports.waitAccuracy)', () => {
  let tracker = { compared: 0, withinTolerance: 0, lateCount: 0 };
  // On time: predicted 12:10, actual 12:12 -> within 5 min tolerance.
  tracker = trackWaitEvent(tracker, { orderId: 'A', estimatedReadyAt: '2026-11-27T12:10:00.000Z', actualReadyAt: '2026-11-27T12:12:00.000Z' });
  // Late by 20 min -> late.
  tracker = trackWaitEvent(tracker, { orderId: 'B', estimatedReadyAt: '2026-11-27T12:10:00.000Z', actualReadyAt: '2026-11-27T12:30:00.000Z' });
  const acc = waitAccuracyOf(tracker);
  assert.equal(acc.compared, 2);
  assert.equal(acc.withinTolerance, 1);
  assert.equal(acc.lateCount, 1);
  assert.equal(acc.accuracyPct, 50);
  // Empty tracker -> null accuracy.
  assert.equal(waitAccuracyOf({ compared: 0, withinTolerance: 0, lateCount: 0 }).accuracyPct, null);
});

test('activeOrderWaits never reports negative wait and skips finished orders', () => {
  const orders = [{ orderId: 'ORD-LATE', table: 'T9', dishIds: ['d1'] }];
  const qs = { queues: { grill: { cookId: 'c', dishes: [dish('d1', 'cooking', '2026-11-27T11:00:00.000Z')] } } };
  const waits = activeOrderWaits(orders, qs, NOW);
  assert.equal(waits.length, 1);
  assert.equal(waits[0].waitMinutes, 0);
});
