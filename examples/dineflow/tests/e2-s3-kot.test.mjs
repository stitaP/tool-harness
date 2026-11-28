// US0413: tests for KOT generation and the kitchen ticket flow (E2-S3).
// Run: node --test tests/e2-s3-kot.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  KotService,
  DEFAULT_STATION_ID,
  DEFAULT_STATIONS,
  KOT_ID_PREFIX,
  KOT_STATE_FILE,
  kotIdForNumber,
  isKotStatus,
} from '../src/modules/kot.ts';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dineflow-e2s3-'));
}

function makeService(dir, opts = {}) {
  return new KotService({ dir, ...opts });
}

// ---------------------------------------------------------------------------
// Module: KOT id / status helpers.
// ---------------------------------------------------------------------------

test('E2-S3: KOT ids are sequential KOT-00001, KOT-00002, ...', () => {
  assert.equal(kotIdForNumber(1), 'KOT-00001');
  assert.equal(kotIdForNumber(42), 'KOT-00042');
  assert.equal(KOT_ID_PREFIX, 'KOT');
  assert.ok(isKotStatus('pending'));
  assert.ok(isKotStatus('prepared'));
  assert.ok(!isKotStatus('done'));
});

test('E2-S3: default station is the single TODO_OWNER placeholder kitchen station', () => {
  assert.equal(DEFAULT_STATION_ID, 'kitchen');
  assert.deepEqual(DEFAULT_STATIONS, [{ id: 'kitchen', label: 'Kitchen' }]);
  const svc = makeService(tmpDir());
  assert.deepEqual(svc.listStations(), [{ id: 'kitchen', label: 'Kitchen' }]);
  // no station mapping exists -> every item routes to the default station
  assert.equal(svc.routeStation('burger'), 'kitchen');
  assert.equal(svc.routeStation('anything-else'), 'kitchen');
});

// ---------------------------------------------------------------------------
// Test case 1: order with two items in the same round -> ONE KOT with two
// line items (acceptance: placing an order creates a KOT for the first round).
// ---------------------------------------------------------------------------

test('E2-S3: an order with two items in the same round creates one KOT with two line items', () => {
  const svc = makeService(tmpDir());
  const kot = svc.generateKot({
    orderId: 'DIN-00001',
    tableId: 'table-1',
    items: [
      { itemId: 'burger', name: 'Veg Burger', quantity: 2, unitPrice: 120 },
      { itemId: 'fries', name: 'French Fries', quantity: 1, unitPrice: 80 },
    ],
    by: 'cashier-1',
  });

  assert.equal(kot.id, 'KOT-00001');
  assert.equal(kot.number, 1);
  assert.equal(kot.orderId, 'DIN-00001');
  assert.equal(kot.round, 1, 'first round of the order');
  assert.equal(kot.tableId, 'table-1');
  assert.equal(kot.status, 'pending');
  assert.ok(kot.createdAt, 'KOT carries a creation timestamp');
  assert.ok(!Number.isNaN(Date.parse(kot.createdAt)), 'createdAt is an ISO timestamp');

  // one KOT, two line items with the details the kitchen needs
  assert.equal(kot.items.length, 2);
  assert.deepEqual(kot.items[0], {
    itemId: 'burger',
    name: 'Veg Burger',
    quantity: 2,
    unitPrice: 120,
    station: 'kitchen',
  });
  assert.deepEqual(kot.items[1], {
    itemId: 'fries',
    name: 'French Fries',
    quantity: 1,
    unitPrice: 80,
    station: 'kitchen',
  });
  assert.deepEqual(kot.stations, ['kitchen']);
  assert.equal(kot.by, 'cashier-1');

  // exactly one KOT exists for the order, and it is in the kitchen queue
  assert.equal(svc.kotsForOrder('DIN-00001').length, 1);
  assert.deepEqual(svc.queue().map((k) => k.id), ['KOT-00001']);
});

test('E2-S3: bare string item ids are accepted (normalizeItems reuse)', () => {
  const svc = makeService(tmpDir());
  const kot = svc.generateKot({ orderId: 'TAK-00001', items: ['burger', 'cola'] });
  assert.equal(kot.items.length, 2);
  assert.equal(kot.items[0].itemId, 'burger');
  assert.equal(kot.items[0].quantity, 1);
  assert.equal(kot.tableId, 'counter', 'no table -> counter');
});

test('E2-S3: an empty item list creates no KOT and throws', () => {
  const svc = makeService(tmpDir());
  assert.throws(() => svc.generateKot({ orderId: 'DIN-00001', items: [] }), /at least one item/);
  assert.equal(svc.listKots().length, 0);
  assert.throws(() => svc.generateKot({ orderId: '', items: ['burger'] }), /orderId/);
});

// ---------------------------------------------------------------------------
// Test case 2: a second order round -> a SECOND, separate KOT.
// ---------------------------------------------------------------------------

test('E2-S3: a second order round creates a separate second KOT (round 2)', () => {
  const svc = makeService(tmpDir());
  const first = svc.generateKot({
    orderId: 'DIN-00001',
    tableId: 'table-1',
    items: [{ itemId: 'dal', name: 'Dal Makhani', quantity: 1, unitPrice: 220 }],
  });
  assert.equal(first.round, 1);
  assert.equal(first.id, 'KOT-00001');

  // the new round is triggered explicitly via startRound (the cashier adds more
  // dishes to the same open order); the first KOT is NOT superseded
  const second = svc.startRound('DIN-00001', {
    tableId: 'table-1',
    items: [
      { itemId: 'naan', name: 'Butter Naan', quantity: 2, unitPrice: 40 },
      { itemId: 'rice', name: 'Jeera Rice', quantity: 1, unitPrice: 120 },
    ],
  });

  assert.equal(second.id, 'KOT-00002', 'a new sequential KOT id');
  assert.notEqual(second.id, first.id);
  assert.equal(second.orderId, 'DIN-00001');
  assert.equal(second.round, 2, 'second round of the same order');
  assert.equal(second.items.length, 2);
  assert.ok(second.createdAt >= first.createdAt, 'second KOT is timestamped after the first');

  // both KOTs belong to the order; both are pending in the KDS queue
  const kots = svc.kotsForOrder('DIN-00001');
  assert.equal(kots.length, 2);
  assert.deepEqual(kots.map((k) => k.id), ['KOT-00001', 'KOT-00002']);
  assert.deepEqual(kots.map((k) => k.round), [1, 2]);
  assert.deepEqual(svc.queue().map((k) => k.id), ['KOT-00001', 'KOT-00002']);
  assert.equal(svc.currentRound('DIN-00001'), 2);
  assert.equal(svc.nextRound('DIN-00001'), 3);

  // a different order starts again at round 1 with its own KOT
  const other = svc.generateKot({ orderId: 'DIN-00002', tableId: 'table-2', items: ['idli'] });
  assert.equal(other.round, 1);
  assert.equal(other.id, 'KOT-00003');
});

// ---------------------------------------------------------------------------
// Kitchen flow: queue, load per station, mark prepared, station routing.
// ---------------------------------------------------------------------------

test('E2-S3: station routing maps items to stations and loadPerStation counts pending lines', () => {
  const svc = makeService(tmpDir(), {
    stations: [
      { id: 'grill', label: 'Grill' },
      { id: 'fry', label: 'Fry station' },
      { id: 'kitchen', label: 'Kitchen' },
    ],
    routing: { burger: 'grill', fries: 'fry' },
  });
  assert.equal(svc.routeStation('burger'), 'grill');
  assert.equal(svc.routeStation('fries'), 'fry');
  assert.equal(svc.routeStation('dal'), 'kitchen', 'unmapped item -> default station');

  const kot = svc.generateKot({
    orderId: 'DIN-00001',
    tableId: 'table-1',
    items: [
      { itemId: 'burger', name: 'Veg Burger', quantity: 2, unitPrice: 120 },
      { itemId: 'fries', name: 'French Fries', quantity: 3, unitPrice: 80 },
      { itemId: 'dal', name: 'Dal Makhani', quantity: 1, unitPrice: 220 },
    ],
  });
  assert.deepEqual(kot.stations, ['grill', 'fry', 'kitchen']);
  assert.deepEqual(svc.loadPerStation(), { grill: 2, fry: 3, kitchen: 1 });
});

test('E2-S3: markPrepared takes the KOT out of the pending queue and stamps preparedAt', () => {
  let t = new Date('2026-11-26T11:05:00.000Z');
  const svc = makeService(tmpDir(), { now: () => t });
  const kot = svc.generateKot({ orderId: 'DIN-00001', tableId: 'table-1', items: ['burger'] });
  assert.equal(svc.queue().length, 1);

  t = new Date('2026-11-26T11:20:00.000Z');
  const done = svc.markPrepared(kot.id, 'cook-1');
  assert.equal(done.status, 'prepared');
  assert.equal(done.preparedAt, '2026-11-26T11:20:00.000Z');
  assert.equal(svc.queue().length, 0, 'prepared ticket leaves the KDS queue');
  assert.throws(() => svc.markPrepared(kot.id), /not pending/);
  assert.throws(() => svc.markPrepared('KOT-99999'), /unknown KOT/);
});

test('E2-S3: kot.created events are emitted for the live (SSE) channel', () => {
  const svc = makeService(tmpDir());
  const events = [];
  svc.onEvent = (evt) => events.push(evt);
  const kot = svc.generateKot({ orderId: 'DIN-00001', tableId: 'table-1', items: ['burger', 'fries'] });
  assert.equal(events.length, 1);
  assert.equal(events[0].event, 'kot.created');
  assert.equal(events[0].data.kotId, kot.id);
  assert.equal(events[0].data.round, 1);
  assert.equal(events[0].data.items.length, 2);

  svc.startRound('DIN-00001', { items: ['naan'] });
  assert.equal(events.length, 2);
  assert.equal(events[1].data.round, 2);
});

// ---------------------------------------------------------------------------
// Persistence: KOTs and the round counter survive a restart (jsonStore).
// ---------------------------------------------------------------------------

test('E2-S3: KOTs, numbers and rounds are persisted under the data dir and reloaded', () => {
  const dir = tmpDir();
  const svc = makeService(dir);
  svc.generateKot({ orderId: 'DIN-00001', tableId: 'table-1', items: ['burger', 'fries'] });
  svc.startRound('DIN-00001', { tableId: 'table-1', items: ['naan'] });

  const file = path.join(dir, KOT_STATE_FILE);
  assert.ok(fs.existsSync(file), 'KOT state file written');

  const reloaded = makeService(dir);
  assert.deepEqual(reloaded.listKots().map((k) => k.id), ['KOT-00001', 'KOT-00002']);
  assert.equal(reloaded.kotsForOrder('DIN-00001').length, 2);
  assert.equal(reloaded.currentRound('DIN-00001'), 2);
  // the next KOT continues the sequence instead of reusing KOT-00001
  const third = reloaded.generateKot({ orderId: 'DIN-00002', items: ['idli'] });
  assert.equal(third.id, 'KOT-00003');
  assert.equal(third.round, 1, 'a new order starts at round 1');
});
