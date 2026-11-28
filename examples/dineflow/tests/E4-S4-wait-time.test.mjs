// US0434: Live wait-time estimator — learned prep times, cook queues, ranges,
// live updates (epic MF043).
//
// Check: node --test tests/E4-S4-wait-time.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  createWaitTimeEstimator,
  recordPrepTime,
  WAIT_UPDATED_EVENT,
  LEARN_WINDOW,
} from '../src/modules/wait-time.ts';
import { createCookQueueState, addDishToQueue } from '../src/modules/kitchenQueue.ts';
import { createKitchenWorkflowState } from '../src/modules/kitchenWorkflow.ts';
import { createSSEManager } from '../src/modules/events.ts';

function tmpDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wait-time-'));
}

function makeDish(overrides = {}) {
  return {
    dishId: 'KOT-1:L1',
    kotId: 'KOT-1',
    itemId: 'Dosa',
    name: 'Masala Dosa',
    quantity: 1,
    stationId: 'S-TOSA',
    prepMinutes: 10,
    status: 'queued',
    cookId: 'C1',
    enqueuedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeEstimator(dataDir, cooks = [{ id: 'C1', name: 'Cook 1' }]) {
  const queueState = createCookQueueState(cooks);
  const workflow = createKitchenWorkflowState(queueState);
  return { queueState, workflow, est: createWaitTimeEstimator(queueState, workflow, dataDir) };
}

test('standard 10 min, no records, empty queue -> range around 10', () => {
  const dir = tmpDataDir();
  const { est } = makeEstimator(dir);
  const range = est.prepTime('Dosa', 'C1', 10);
  assert.equal(range.minMin, 10);
  assert.ok(range.maxMin >= range.minMin + 2, 'spread at least 2 min');
  const dish = est.dishReady(makeDish(), Date.now());
  assert.equal(dish.minMin, 10);
  assert.ok(dish.maxMin >= 12);
});

test('35 records for cook C1 / Dosa -> only the last 30 count', async () => {
  const dir = tmpDataDir();
  // 5 old slow records (100 min) that must be pushed out of the window.
  for (let i = 0; i < 5; i++) {
    await recordPrepTime(
      {
        itemId: 'Dosa',
        cookId: 'C1',
        startedAt: new Date(2026, 0, 1, 10, i).toISOString(),
        doneAt: new Date(2026, 0, 1, 11, 40 + i).toISOString(),
        minutes: 100,
      },
      dir,
    );
  }
  // 30 recent records of 8 minutes each.
  for (let i = 0; i < 35 - 5; i++) {
    await recordPrepTime(
      {
        itemId: 'Dosa',
        cookId: 'C1',
        startedAt: new Date(2026, 0, 2, 10, i).toISOString(),
        doneAt: new Date(2026, 0, 2, 10, i + 8).toISOString(),
        minutes: 8,
      },
      dir,
    );
  }
  const { est } = makeEstimator(dir);
  const range = est.prepTime('Dosa', 'C1', 10);
  assert.equal(LEARN_WINDOW, 30);
  assert.equal(range.minMin, 8, 'median of the last 30 records (8), not the old 100s');
  assert.ok(range.maxMin >= 10, 'spread at least 2 min');
});

test('queue of 2 dishes ahead at 8 min -> ready range starts after both', () => {
  const dir = tmpDataDir();
  const { queueState, est } = makeEstimator(dir);
  const { status, cookId, enqueuedAt, ...dish1 } = makeDish({ dishId: 'KOT-1:L1', prepMinutes: 8 });
  const { status: s2, cookId: c2, enqueuedAt: e2, ...dish2 } = makeDish({ dishId: 'KOT-1:L2', prepMinutes: 8 });
  addDishToQueue(queueState, 'C1', dish1);
  addDishToQueue(queueState, 'C1', dish2);
  const now = Date.now();
  const range = est.dishReady(makeDish({ dishId: 'KOT-1:L3', prepMinutes: 10 }), now);
  // 2 dishes ahead at 8 min each = 16 min of load, plus this dish's own 10.
  assert.equal(range.minMin, 26);
  assert.ok(range.maxMin >= 28);
});

test('route 8 min added -> delivery range shifts by 8', () => {
  const dir = tmpDataDir();
  const { est } = makeEstimator(dir);
  const now = Date.now();
  const dishes = [makeDish()];
  const ready = est.orderReady('KOT-1', dishes, now);
  const eta = est.deliveryEta('KOT-1', dishes, 8, now);
  assert.equal(eta.minMin, ready.minMin + 8);
  assert.equal(eta.maxMin, ready.maxMin + 8);
});

test('adding a KOT -> wait.updated event published over SSE', () => {
  const dir = tmpDataDir();
  const { queueState, est } = makeEstimator(dir);
  // A stand-in with the same publishJson surface as the SSEManager.
  const seen = [];
  const sse = { publishJson: (event, payload) => seen.push([event, payload]) };

  const { status, cookId, enqueuedAt, ...dish } = makeDish({ dishId: 'KOT-9:L1' });
  addDishToQueue(queueState, 'C1', dish);
  const payload = est.publishWaitUpdated(sse, 'KOT-9', [makeDish({ dishId: 'KOT-9:L1' })], Date.now());

  assert.equal(payload.orderId, 'KOT-9');
  assert.equal(payload.dishes.length, 1);
  assert.equal(payload.dishes[0].lineId, 'KOT-9:L1');
  assert.ok(payload.orderMin <= payload.orderMax);
  assert.ok(typeof payload.at === 'string' && !Number.isNaN(Date.parse(payload.at)));

  const event = seen.find(([name]) => name === WAIT_UPDATED_EVENT);
  assert.ok(event, 'wait.updated published over SSE');
  assert.equal(event[1].orderId, 'KOT-9');
});
