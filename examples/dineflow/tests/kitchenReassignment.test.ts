// US0424: tests for head-chef reassignment and station pause
// (src/modules/kitchen/allotment.ts, src/modules/kitchen.ts, epic MF042).
// Run: node --test tests/kitchenReassignment.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { KitchenConfig } from '../src/modules/kitchen.ts';
import { isStationPaused, setStationPaused } from '../src/modules/kitchen.ts';
import {
  addDishToQueue,
  createCookQueueState,
  queueForCook,
  startDish,
} from '../src/modules/kitchenQueue.ts';
import type { QueuedDish } from '../src/modules/kitchenQueue.ts';
import {
  canReassign,
  reassignDish,
} from '../src/modules/kitchen/allotment.ts';

// ---------------------------------------------------------------------------
// Fixtures: a tandoor station with a head chef and two skilled cooks.
// ---------------------------------------------------------------------------

const NOW = '2026-11-27T12:00:00.000Z';

const config: KitchenConfig = {
  schemaVersion: 1,
  kind: 'kitchen-config',
  note: 'test fixture',
  stations: [
    { id: 'tandoor', name: 'Tandoor', paused: false },
    { id: 'grill', name: 'Grill', paused: false },
  ],
  shifts: [{ id: 'lunch', name: 'Lunch', start: '11:00', end: '16:00' }],
  cooks: [
    { id: 'chef', name: 'Head Chef', role: 'head_chef', skills: [{ stationId: 'tandoor', level: 3 }], shifts: ['lunch'] },
    { id: 'amit', name: 'Amit', role: 'cook', skills: [{ stationId: 'tandoor', level: 2 }], shifts: ['lunch'] },
    { id: 'bilal', name: 'Bilal', role: 'cook', skills: [{ stationId: 'tandoor', level: 1 }], shifts: ['lunch'] },
    { id: 'grillcook', name: 'Grill Cook', role: 'cook', skills: [{ stationId: 'grill', level: 2 }], shifts: ['lunch'] },
  ],
  prepTimes: [
    { stationId: 'tandoor', itemId: 'paneer-tikka', minutes: 12 },
    { stationId: 'tandoor', itemId: 'butter-naan', minutes: 6 },
  ],
  pending: [],
};

function dish(overrides: Partial<QueuedDish> = {}): QueuedDish {
  return {
    dishId: 'd1',
    kotId: 'KOT-1',
    lineId: 'L1',
    itemId: 'paneer-tikka',
    name: 'Paneer Tikka',
    quantity: 1,
    stationId: 'tandoor',
    cookId: 'amit',
    status: 'queued',
    prepMinutes: 12,
    batched: false,
    queuedAt: NOW,
    ...overrides,
  } as QueuedDish;
}

// ---------------------------------------------------------------------------
// Test case 1: an unstarted dish is reassigned by the head chef to another
// eligible cook; the previous queue updates.
// ---------------------------------------------------------------------------

test('head chef reassigns an unstarted dish to another eligible cook and the previous queue updates', () => {
  const state = createCookQueueState(config.cooks, NOW);
  addDishToQueue(state, 'amit', dish({ dishId: 'd1' }), NOW);
  assert.equal(queueForCook(state, 'amit')!.dishes.length, 1);

  const check = canReassign(config, state, 'd1', 'bilal', 'head_chef', 'lunch');
  assert.equal(check.ok, true, check.reason);

  const { state: after, result } = reassignDish(config, state, 'd1', 'bilal', 'head_chef', { shiftId: 'lunch', now: NOW });

  assert.equal(result.ok, true);
  assert.equal(result.dishId, 'd1');
  assert.equal(result.fromCookId, 'amit');
  assert.equal(result.toCookId, 'bilal');
  // The dish moved: amit's queue is empty, bilal's queue holds it.
  assert.equal(queueForCook(after, 'amit')!.dishes.length, 0);
  const moved = queueForCook(after, 'bilal')!.dishes.find((d) => d.dishId === 'd1');
  assert.ok(moved, 'dish d1 must be on bilal\'s queue');
  assert.equal(moved!.cookId, 'bilal');
  assert.equal(moved!.status, 'queued');
  assert.equal(moved!.stationId, 'tandoor');
});

// ---------------------------------------------------------------------------
// Test case 2: a dish a cook has started cannot be reassigned.
// ---------------------------------------------------------------------------

test('a started dish is not moved when reassignment is attempted', () => {
  const state = createCookQueueState(config.cooks, NOW);
  addDishToQueue(state, 'amit', dish({ dishId: 'd2' }), NOW);
  startDish(state, 'amit', 'd2', NOW);
  assert.equal(queueForCook(state, 'amit')!.dishes[0].status, 'cooking');

  const check = canReassign(config, state, 'd2', 'bilal', 'head_chef', 'lunch');
  assert.equal(check.ok, false);
  assert.match(check.reason, /started|cooking|cannot be moved/i);

  const { result } = reassignDish(config, state, 'd2', 'bilal', 'head_chef', { shiftId: 'lunch', now: NOW });
  assert.equal(result.ok, false);
  // The dish stays with amit, still cooking.
  assert.equal(queueForCook(state, 'amit')!.dishes.length, 1);
  assert.equal(queueForCook(state, 'amit')!.dishes[0].dishId, 'd2');
  assert.equal(queueForCook(state, 'amit')!.dishes[0].status, 'cooking');
  assert.equal(queueForCook(state, 'bilal')!.dishes.length, 0);
});

// ---------------------------------------------------------------------------
// Eligibility rules: only the head chef may reassign; the target cook must be
// eligible for the dish's station; batching is preserved where applicable.
// ---------------------------------------------------------------------------

test('only the head chef can reassign — a plain cook cannot', () => {
  const state = createCookQueueState(config.cooks, NOW);
  addDishToQueue(state, 'amit', dish({ dishId: 'd3' }), NOW);

  const check = canReassign(config, state, 'd3', 'bilal', 'cook', 'lunch');
  assert.equal(check.ok, false);
  assert.match(check.reason, /head chef/i);

  const { result } = reassignDish(config, state, 'd3', 'bilal', 'cook', { shiftId: 'lunch', now: NOW });
  assert.equal(result.ok, false);
  assert.equal(queueForCook(state, 'amit')!.dishes.length, 1);
  assert.equal(queueForCook(state, 'bilal')!.dishes.length, 0);
});

test('reassignment to a cook not skilled for the station is refused', () => {
  const state = createCookQueueState(config.cooks, NOW);
  addDishToQueue(state, 'amit', dish({ dishId: 'd4', stationId: 'tandoor' }), NOW);

  // grillcook has no tandoor skill.
  const check = canReassign(config, state, 'd4', 'grillcook', 'head_chef', 'lunch');
  assert.equal(check.ok, false);
  assert.match(check.reason, /not eligible/i);

  const { result } = reassignDish(config, state, 'd4', 'grillcook', 'head_chef', { shiftId: 'lunch', now: NOW });
  assert.equal(result.ok, false);
  assert.equal(queueForCook(state, 'amit')!.dishes.length, 1);
  assert.equal(queueForCook(state, 'grillcook')!.dishes.length, 0);
});

test('batching is preserved when the target cook already has the same dish queued', () => {
  const state = createCookQueueState(config.cooks, NOW);
  addDishToQueue(state, 'amit', dish({ dishId: 'd5', itemId: 'butter-naan', prepMinutes: 6 }), NOW);
  addDishToQueue(state, 'bilal', dish({ dishId: 'd6', itemId: 'butter-naan', cookId: 'bilal', prepMinutes: 6 }), NOW);

  const { result } = reassignDish(config, state, 'd5', 'bilal', 'head_chef', { shiftId: 'lunch', now: NOW });
  assert.equal(result.ok, true);
  assert.match(result.reason, /batch/i);
  assert.equal(queueForCook(state, 'amit')!.dishes.length, 0);
  assert.equal(queueForCook(state, 'bilal')!.dishes.length, 2);
});

// ---------------------------------------------------------------------------
// Station pause: represented in kitchen state and blocks reassignment into a
// paused station.
// ---------------------------------------------------------------------------

test('station pause is represented in kitchen state and blocks reassignment', () => {
  assert.equal(isStationPaused(config, 'tandoor'), false);

  const paused = setStationPaused(config, 'tandoor', true);
  assert.equal(isStationPaused(paused, 'tandoor'), true);
  assert.equal(isStationPaused(paused, 'grill'), false);
  // Original config is not mutated.
  assert.equal(isStationPaused(config, 'tandoor'), false);

  const state = createCookQueueState(config.cooks, NOW);
  addDishToQueue(state, 'amit', dish({ dishId: 'd7', stationId: 'tandoor' }), NOW);

  const check = canReassign(paused, state, 'd7', 'bilal', 'head_chef', 'lunch');
  assert.equal(check.ok, false);
  assert.match(check.reason, /paused/i);

  const { result } = reassignDish(paused, state, 'd7', 'bilal', 'head_chef', { shiftId: 'lunch', now: NOW });
  assert.equal(result.ok, false);
  assert.equal(queueForCook(state, 'amit')!.dishes.length, 1);

  // Resuming the station makes reassignment possible again.
  const resumed = setStationPaused(paused, 'tandoor', false);
  assert.equal(isStationPaused(resumed, 'tandoor'), false);
  const ok = reassignDish(resumed, state, 'd7', 'bilal', 'head_chef', { shiftId: 'lunch', now: NOW });
  assert.equal(ok.result.ok, true);
  assert.equal(queueForCook(state, 'bilal')!.dishes.length, 1);
});
