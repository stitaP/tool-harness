// US04212: tests for the cook queue simulation and recalculation service
// (epic MF042 "Kitchen allotment and operations").
// Run: node --test tests/E3-G5-queue-sim.test.ts
//
// Acceptance criteria:
//   - Simulation produces start and ready times.
//   - Recalculation occurs on queue changes.
//   - All cooks' queues are considered.
//
// Test cases (card):
//   - Queue simulation yields expected times.
//   - Queue change triggers recalculation.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Cook, KitchenConfig } from '../src/modules/kitchen.ts';
import {
  addDishToQueue,
  createCookQueueState,
  markDishDone,
  startDish,
} from '../src/modules/kitchenQueue.ts';
import { createKitchenWorkflowState } from '../src/modules/kitchenWorkflow.ts';
import { createSSEManager } from '../src/modules/events.ts';
import {
  BATCH_PREP_WINDOW_MINUTES,
  QUEUE_SIM_SSE_EVENT,
  createQueueSimService,
  simulateAllCooks,
  simulateCookQueue,
} from '../src/modules/kitchen-queue-sim/index.ts';

const NOW = '2026-11-26T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const MIN = 60_000;

function makeCooks(): Cook[] {
  return [
    {
      id: 'cook-a',
      name: 'Cook A',
      role: 'cook',
      skills: [{ stationId: 'curry', level: 'senior' }],
      shifts: ['lunch'],
    },
    {
      id: 'cook-b',
      name: 'Cook B',
      role: 'cook',
      skills: [{ stationId: 'grill', level: 'senior' }],
      shifts: ['lunch'],
    },
  ];
}

function makeConfig(): KitchenConfig {
  return {
    schemaVersion: 1,
    kind: 'kitchen-config',
    note: 'test config',
    stations: [
      { id: 'curry', name: 'Curry', paused: false },
      { id: 'grill', name: 'Grill', paused: false },
    ],
    shifts: [{ id: 'lunch', name: 'Lunch', start: '11:00', end: '15:00' }],
    cooks: makeCooks(),
    prepTimes: [
      { stationId: 'curry', itemId: 'dal', minutes: 10 },
      { stationId: 'curry', itemId: 'naan', minutes: 5 },
      { stationId: 'grill', itemId: 'tikka', minutes: 12 },
    ],
    pending: [],
  };
}

function dish(over: Partial<Parameters<typeof addDishToQueue>[2]> & { dishId: string }) {
  return {
    kotId: 'KOT-1',
    itemId: 'dal',
    name: 'Dal',
    quantity: 1,
    stationId: 'curry',
    prepMinutes: 10,
    ...over,
  };
}

test('simulation yields expected start and ready times for one cook', () => {
  const config = makeConfig();
  let state = createCookQueueState(makeCooks(), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L1', itemId: 'dal', prepMinutes: 10 }), NOW);
  // Different prep time (outside the batch window) so the dishes run sequentially.
  // itemId 'rogan' has no configured prep time, so the dish's own 20 minutes apply.
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L2', itemId: 'rogan', prepMinutes: 20 }), NOW);

  const cook = simulateCookQueue(state, 'cook-a', { config, nowMs: NOW_MS });
  assert.equal(cook.dishes.length, 2);
  // First dish starts now, ready after its 10-minute prep.
  assert.equal(cook.dishes[0].startMs, NOW_MS);
  assert.equal(cook.dishes[0].readyMs, NOW_MS + 10 * MIN);
  // Second dish starts when the cook is free, ready 20 minutes later.
  assert.equal(cook.dishes[1].startMs, NOW_MS + 10 * MIN);
  assert.equal(cook.dishes[1].readyMs, NOW_MS + 30 * MIN);
  assert.equal(cook.availableAtMs, NOW_MS + 30 * MIN);
});

test('simulation considers all cooks queues and indexes every dish', () => {
  const config = makeConfig();
  let state = createCookQueueState(makeCooks(), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L1', itemId: 'dal', prepMinutes: 10 }), NOW);
  state = addDishToQueue(state, 'cook-b', dish({ dishId: 'KOT-2:L1', itemId: 'tikka', stationId: 'grill', prepMinutes: 12 }), NOW);

  const result = simulateAllCooks(state, { config, nowMs: NOW_MS });
  assert.equal(result.cooks.length, 2);
  const cookIds = result.cooks.map((c) => c.cookId).sort();
  assert.deepEqual(cookIds, ['cook-a', 'cook-b']);
  assert.equal(result.byDish['KOT-1:L1'].readyMs, NOW_MS + 10 * MIN);
  assert.equal(result.byDish['KOT-2:L1'].readyMs, NOW_MS + 12 * MIN);
  // Each cook's queue is simulated independently from now.
  assert.equal(result.byDish['KOT-2:L1'].startMs, NOW_MS);
});

test('same-station dishes within the batch window start together', () => {
  const config = makeConfig();
  let state = createCookQueueState(makeCooks(), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L1', itemId: 'naan', stationId: 'curry', prepMinutes: 5 }), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L2', itemId: 'naan', stationId: 'curry', prepMinutes: 5 }), NOW);

  const cook = simulateCookQueue(state, 'cook-a', { config, nowMs: NOW_MS });
  assert.equal(cook.dishes[0].batched, false);
  assert.equal(cook.dishes[1].batched, true);
  assert.equal(cook.dishes[1].startMs, cook.dishes[0].startMs);
  assert.ok(BATCH_PREP_WINDOW_MINUTES >= 0);
});

test('a cooking dish keeps its recorded start and a done dish its done time', () => {
  const config = makeConfig();
  let state = createCookQueueState(makeCooks(), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L1', itemId: 'dal', prepMinutes: 10 }), NOW);
  state = startDish(state, 'cook-a', 'KOT-1:L1', '2026-11-26T12:02:00.000Z');
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L2', itemId: 'dal', prepMinutes: 10 }), NOW);
  state = markDishDone(state, 'cook-a', 'KOT-1:L1', '2026-11-26T12:12:00.000Z');

  const cook = simulateCookQueue(state, 'cook-a', { config, nowMs: NOW_MS });
  const cooking = cook.dishes.find((d) => d.dishId === 'KOT-1:L1')!;
  assert.equal(cooking.status, 'done');
  assert.equal(cooking.startMs, Date.parse('2026-11-26T12:02:00.000Z'));
  assert.equal(cooking.readyMs, Date.parse('2026-11-26T12:12:00.000Z'));
  // The queued dish still starts no earlier than now.
  const queued = cook.dishes.find((d) => d.dishId === 'KOT-1:L2')!;
  assert.ok(queued.startMs >= NOW_MS);
});

test('queue change triggers recalculation and notifies subscribers', () => {
  const config = makeConfig();
  let state = createCookQueueState(makeCooks(), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L1', itemId: 'dal', prepMinutes: 10 }), NOW);

  const service = createQueueSimService(state);
  const seen: string[] = [];
  service.onRecalculate((result, change) => {
    seen.push(`${change?.kind ?? 'init'}:${Object.keys(result.byDish).length}`);
  });

  const first = service.recalculate({ kind: 'new-order', dishId: 'KOT-1:L1' }, { config, nowMs: NOW_MS });
  assert.equal(service.recalculationCount(), 1);
  assert.equal(first.byDish['KOT-1:L1'].readyMs, NOW_MS + 10 * MIN);

  // A queue mutation (new order) followed by recalculate gives new times.
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L2', itemId: 'rogan', prepMinutes: 20 }), NOW);
  const second = service.recalculate({ kind: 'new-order', dishId: 'KOT-1:L2' }, { config, nowMs: NOW_MS });
  assert.equal(service.recalculationCount(), 2);
  assert.equal(second.byDish['KOT-1:L2'].startMs, NOW_MS + 10 * MIN);
  assert.equal(second.byDish['KOT-1:L2'].readyMs, NOW_MS + 30 * MIN);
  assert.deepEqual(seen, ['new-order:1', 'new-order:2']);
  assert.equal(service.latest(), second);
});

test('recalculation on start and done reflects the workflow', () => {
  const config = makeConfig();
  let state = createCookQueueState(makeCooks(), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L1', itemId: 'dal', prepMinutes: 10 }), NOW);
  const service = createQueueSimService(state);

  service.recalculate({ kind: 'new-order' }, { config, nowMs: NOW_MS });
  state = startDish(state, 'cook-a', 'KOT-1:L1', '2026-11-26T12:01:00.000Z');
  const afterStart = service.recalculate({ kind: 'start', dishId: 'KOT-1:L1' }, { config, nowMs: NOW_MS });
  assert.equal(afterStart.byDish['KOT-1:L1'].status, 'cooking');
  assert.equal(afterStart.byDish['KOT-1:L1'].startMs, Date.parse('2026-11-26T12:01:00.000Z'));

  state = markDishDone(state, 'cook-a', 'KOT-1:L1', '2026-11-26T12:11:00.000Z');
  const afterDone = service.recalculate({ kind: 'done', dishId: 'KOT-1:L1' }, { config, nowMs: NOW_MS });
  assert.equal(afterDone.byDish['KOT-1:L1'].status, 'done');
  assert.equal(service.recalculationCount(), 3);
});

test('publishEstimates sends the recalculated estimates over SSE', () => {
  const config = makeConfig();
  let state = createCookQueueState(makeCooks(), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L1', itemId: 'dal', prepMinutes: 10 }), NOW);

  const service = createQueueSimService(state);
  const sse = createSSEManager();
  const frames: Array<{ event?: string; data: string }> = [];
  const original = sse.publish.bind(sse);
  sse.publish = (event) => {
    frames.push(event);
    original(event);
  };

  const result = service.publishEstimates(sse, { kind: 'new-order' }, { config, nowMs: NOW_MS });
  assert.equal(frames.length, 1);
  assert.equal(frames[0].event, QUEUE_SIM_SSE_EVENT);
  const payload = JSON.parse(frames[0].data);
  assert.equal(payload.byDish['KOT-1:L1'].readyMs, result.byDish['KOT-1:L1'].readyMs);
  sse.closeAll();
});

test('workflow standard prep override drives the simulated times', () => {
  const config = makeConfig();
  let state = createCookQueueState(makeCooks(), NOW);
  state = addDishToQueue(state, 'cook-a', dish({ dishId: 'KOT-1:L1', itemId: 'dal', prepMinutes: 10 }), NOW);
  const workflow = createKitchenWorkflowState(state, { standardPrepMinutesOverride: 7 });

  const result = simulateAllCooks(state, { config, workflow, nowMs: NOW_MS });
  assert.equal(result.byDish['KOT-1:L1'].prepMinutes, 7);
  assert.equal(result.byDish['KOT-1:L1'].readyMs, NOW_MS + 7 * MIN);
});
