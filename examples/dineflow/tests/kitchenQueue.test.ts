// US0422: tests for the cook queue and shift load tracking (epic MF042
// "Kitchen allotment and operations").
// Run: node --test tests/kitchenQueue.test.ts
//
// Acceptance criteria:
//   - Each cook has a queue with assigned dishes and a load value.
//   - The queue state shape and load calculation formula are defined.
//   - Queue load reflects current assignments without reassigning started
//     dishes.
//   - The head chef queue view can be derived from the shared state.
//
// Test cases (card):
//   - Given two cooks with different station skills, when a dish is allotted,
//     then it is assigned to the cook with the earliest feasible finish time.
//   - Given a started dish, when queue load is calculated, then the started
//     dish is not reassigned or double-counted incorrectly.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Cook, KitchenConfig } from '../src/modules/kitchen.ts';
import {
  COOKING_LOAD_WEIGHT,
  addDishToQueue,
  allCookLoads,
  allotDish,
  cookLoad,
  createCookQueueState,
  deriveQueueView,
  earliestFinishMs,
  isQueuedDishStatus,
  markDishDone,
  queueForCook,
  removeDishFromQueue,
  startDish,
} from '../src/modules/kitchenQueue.ts';

const NOW = '2026-11-26T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);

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
      skills: [{ stationId: 'curry', level: 'junior' }, { stationId: 'grill', level: 'senior' }],
      shifts: ['lunch'],
    },
  ];
}

function makeConfig(): KitchenConfig {
  return {
    schemaVersion: 1,
    kind: 'kitchen',
    note: 'test setup',
    stations: [
      { id: 'curry', label: 'Curry', prepMinutes: 20 },
      { id: 'grill', label: 'Grill', prepMinutes: 30 },
    ],
    shifts: [{ id: 'lunch', label: 'Lunch', start: '11:00', end: '16:00' }],
    cooks: makeCooks(),
    prepTimes: [],
    pending: [],
  };
}

function dish(overrides: Partial<Parameters<typeof addDishToQueue>[2]> = {}) {
  return {
    dishId: 'KOT-00001:L1',
    kotId: 'KOT-00001',
    itemId: 'paneer-curry',
    name: 'Paneer Curry',
    quantity: 1,
    stationId: 'curry',
    prepMinutes: 20,
    ...overrides,
  };
}

test('each cook has a queue with assigned dishes and a load value', () => {
  const state = createCookQueueState(makeCooks(), NOW);
  assert.ok(queueForCook(state, 'cook-a'));
  assert.ok(queueForCook(state, 'cook-b'));
  addDishToQueue(state, 'cook-a', dish(), NOW);
  const load = cookLoad(state, 'cook-a');
  assert.equal(load.queuedCount, 1);
  assert.equal(load.loadMinutes, 20);
  assert.equal(cookLoad(state, 'cook-b').loadMinutes, 0);
});

test('queue state shape and load formula are defined and exported', () => {
  assert.equal(isQueuedDishStatus('queued'), true);
  assert.equal(isQueuedDishStatus('cooking'), true);
  assert.equal(isQueuedDishStatus('done'), true);
  assert.equal(isQueuedDishStatus('nope'), false);
  // Load formula: queued minutes + COOKING_LOAD_WEIGHT * cooking minutes.
  assert.equal(COOKING_LOAD_WEIGHT, 0);
  const state = createCookQueueState(makeCooks(), NOW);
  addDishToQueue(state, 'cook-a', dish({ dishId: 'd1', prepMinutes: 15 }), NOW);
  addDishToQueue(state, 'cook-a', dish({ dishId: 'd2', prepMinutes: 25 }), NOW);
  startDish(state, 'cook-a', 'd2', NOW);
  const load = cookLoad(state, 'cook-a');
  assert.equal(load.queuedMinutes, 15);
  assert.equal(load.cookingMinutes, 25);
  assert.equal(load.loadMinutes, 15 + COOKING_LOAD_WEIGHT * 25);
});

test('given two cooks with different station skills, a dish is allotted to the cook with the earliest feasible finish time', () => {
  const config = makeConfig();
  const state = createCookQueueState(config.cooks, NOW);
  // Load cook-a first so cook-b has the earlier finish for a curry dish.
  addDishToQueue(state, 'cook-a', dish({ dishId: 'd0', prepMinutes: 40 }), NOW);
  const chosen = allotDish(
    state,
    config,
    {
      dishId: 'KOT-00002:L1',
      kotId: 'KOT-00002',
      itemId: 'dal',
      name: 'Dal',
      quantity: 1,
      stationId: 'curry',
    },
    NOW,
    NOW_MS,
  );
  assert.equal(chosen, 'cook-b');
  assert.equal(queueForCook(state, 'cook-b')!.dishes.length, 1);
  assert.equal(queueForCook(state, 'cook-b')!.dishes[0].prepMinutes, 20);
  // Earliest finish for cook-b: now + its 20 min queued load + 20 min prep;
  // cook-a would be now + 40 + 20, so cook-b was the earlier finish.
  assert.equal(earliestFinishMs(state, 'cook-b', 20, NOW_MS), NOW_MS + 40 * 60_000);
  // A grill dish goes to cook-b (only grill-skilled cook).
  const grill = allotDish(
    state,
    config,
    {
      dishId: 'KOT-00003:L1',
      kotId: 'KOT-00003',
      itemId: 'tikka',
      name: 'Chicken Tikka',
      quantity: 2,
      stationId: 'grill',
    },
    NOW,
    NOW_MS,
  );
  assert.equal(grill, 'cook-b');
  // No cook is skilled at an unknown station.
  const none = allotDish(
    state,
    config,
    {
      dishId: 'KOT-00004:L1',
      kotId: 'KOT-00004',
      itemId: 'x',
      name: 'X',
      quantity: 1,
      stationId: 'beverages',
    },
    NOW,
    NOW_MS,
  );
  assert.equal(none, undefined);
});

test('a started dish is not reassigned or double-counted when load is calculated', () => {
  const state = createCookQueueState(makeCooks(), NOW);
  addDishToQueue(state, 'cook-a', dish({ dishId: 'd1', prepMinutes: 20 }), NOW);
  addDishToQueue(state, 'cook-a', dish({ dishId: 'd2', prepMinutes: 10 }), NOW);
  startDish(state, 'cook-a', 'd1', NOW);
  const load = cookLoad(state, 'cook-a');
  // d1 is cooking: counted once as cooking, adds 0 remaining load.
  assert.equal(load.cookingCount, 1);
  assert.equal(load.cookingMinutes, 20);
  assert.equal(load.queuedCount, 1);
  assert.equal(load.loadMinutes, 10);
  // The started dish keeps its cook and its cooking status.
  const d1 = queueForCook(state, 'cook-a')!.dishes.find((d) => d.dishId === 'd1')!;
  assert.equal(d1.status, 'cooking');
  assert.equal(d1.cookId, 'cook-a');
  // A started dish cannot be removed or re-added elsewhere.
  assert.throws(() => removeDishFromQueue(state, 'cook-a', 'd1', NOW), /already cooking/);
  assert.throws(() => addDishToQueue(state, 'cook-b', dish({ dishId: 'd1' }), NOW), /already/);
  // Done dishes leave the remaining load too.
  markDishDone(state, 'cook-a', 'd1', NOW);
  const after = cookLoad(state, 'cook-a');
  assert.equal(after.doneCount, 1);
  assert.equal(after.loadMinutes, 10);
});

test('queue mutations reject unknown cooks and duplicate dishes', () => {
  const state = createCookQueueState(makeCooks(), NOW);
  assert.throws(() => addDishToQueue(state, 'nobody', dish(), NOW), /no queue/);
  addDishToQueue(state, 'cook-a', dish(), NOW);
  assert.throws(() => addDishToQueue(state, 'cook-a', dish(), NOW), /already/);
  assert.throws(() => removeDishFromQueue(state, 'cook-a', 'missing', NOW), /not in/);
  assert.throws(() => startDish(state, 'cook-a', 'missing', NOW), /not in/);
});

test('the head chef queue view is derived from the shared state', () => {
  const config = makeConfig();
  const state = createCookQueueState(config.cooks, NOW);
  addDishToQueue(state, 'cook-a', dish({ dishId: 'd1', prepMinutes: 20 }), NOW);
  startDish(state, 'cook-a', 'd1', NOW);
  addDishToQueue(state, 'cook-b', dish({ dishId: 'd2', stationId: 'grill', prepMinutes: 30 }), NOW);
  const view = deriveQueueView(state, config);
  assert.equal(view.length, 2);
  const rowA = view.find((r) => r.cookId === 'cook-a')!;
  assert.equal(rowA.cookName, 'Cook A');
  assert.equal(rowA.load.cookingCount, 1);
  assert.equal(rowA.load.loadMinutes, 0);
  assert.equal(rowA.queue[0].dishId, 'd1');
  const rowB = view.find((r) => r.cookId === 'cook-b')!;
  assert.equal(rowB.load.queuedCount, 1);
  assert.equal(rowB.load.loadMinutes, 30);
  // allCookLoads agrees with the per-row loads.
  const loads = allCookLoads(state);
  assert.deepEqual(
    loads.map((l) => [l.cookId, l.loadMinutes]).sort(),
    [['cook-a', 0], ['cook-b', 30]],
  );
});
