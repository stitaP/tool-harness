// US0426: tests for break and shift-end queue handover (epic MF042
// "Kitchen allotment and operations").
// Run: node --test tests/kitchenShift.test.ts
//
// Acceptance criteria:
//   - When a cook goes on break or shift ends, unstarted dishes are moved to
//     eligible cooks without moving started dishes.
//
// Test cases (card):
//   - Given a cook goes on break, when another eligible cook is available,
//     then unstarted dishes are handed over to that cook.
//   - Given no eligible cook is available, when a cook goes on break or
//     shift ends, then the unstarted dishes remain unassigned (fallback).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Cook, KitchenConfig } from '../src/modules/kitchen.ts';
import {
  addDishToQueue,
  createCookQueueState,
  queueForCook,
  type CookQueueState,
} from '../src/modules/kitchenQueue.ts';
import { cookStartDish, createKitchenWorkflowState } from '../src/modules/kitchenWorkflow.ts';
import {
  cookGoesOnBreak,
  cookShiftEnds,
  createCookShiftState,
  endCookShift,
  handoverQueue,
  isCookAvailable,
  setCookOnBreak,
  type CookShiftState,
} from '../src/modules/kitchenShift.ts';

const START = '2026-11-26T12:00:00.000Z';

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
      skills: [{ stationId: 'curry', level: 'junior' }],
      shifts: ['lunch'],
    },
    {
      id: 'cook-c',
      name: 'Cook C',
      role: 'cook',
      skills: [{ stationId: 'tandoor', level: 'senior' }],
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
      { id: 'curry', label: 'Curry', prepMinutes: 12 },
      { id: 'tandoor', label: 'Tandoor', prepMinutes: 15 },
    ],
    shifts: [{ id: 'lunch', label: 'Lunch', start: '11:00', end: '16:00' }],
    cooks: makeCooks(),
    prepTimes: [],
    pending: [],
  };
}

function dish(dishId: string, stationId: string, itemId: string, prepMinutes: number) {
  return {
    dishId,
    kotId: dishId.split(':')[0],
    itemId,
    name: itemId,
    stationId,
    prepMinutes,
  };
}

function makeQueues(): CookQueueState {
  const state = createCookQueueState(makeCooks(), START);
  addDishToQueue(state, 'cook-a', dish('KOT-1:L1', 'curry', 'paneer-curry', 12), START);
  addDishToQueue(state, 'cook-a', dish('KOT-1:L2', 'curry', 'dal-makhani', 10), START);
  addDishToQueue(state, 'cook-a', dish('KOT-2:L1', 'tandoor', 'naan', 8), START);
  return state;
}

test('break: unstarted dishes are handed over to an eligible available cook', () => {
  const config = makeConfig();
  const queueState = makeQueues();
  const shiftState = createCookShiftState(makeCooks(), START);

  const { queueState: after, shiftState: shifts, result } = cookGoesOnBreak(config, queueState, shiftState, 'cook-a', {
    shiftId: 'lunch',
    now: START,
  });

  assert.equal(shifts.cooks['cook-a'], 'break');
  assert.equal(isCookAvailable(shifts, 'cook-a'), false);
  assert.equal(result.cause, 'break');
  // cook-b is skilled for curry; cook-c is skilled for tandoor.
  assert.equal(result.moved.length, 3);
  assert.equal(result.unassigned.length, 0);
  assert.deepEqual(
    result.moved.map((m) => [m.dishId, m.toCookId]).sort(),
    [
      ['KOT-1:L1', 'cook-b'],
      ['KOT-1:L2', 'cook-b'],
      ['KOT-2:L1', 'cook-c'],
    ],
  );
  assert.equal(queueForCook(after, 'cook-a').dishes.length, 0);
  assert.equal(queueForCook(after, 'cook-b').dishes.length, 2);
  assert.equal(queueForCook(after, 'cook-c').dishes.length, 1);
});

test('break: started dishes are never moved', () => {
  const config = makeConfig();
  const queueState = makeQueues();
  const shiftState = createCookShiftState(makeCooks(), START);
  cookStartDish(createKitchenWorkflowState(queueState), 'cook-a', 'KOT-1:L1', { now: START });

  const { queueState: after, result } = cookGoesOnBreak(config, queueState, shiftState, 'cook-a', {
    shiftId: 'lunch',
    now: START,
  });

  // The started dish stays with cook-a; only the two unstarted move.
  assert.deepEqual(result.kept, ['KOT-1:L1']);
  assert.equal(result.moved.length, 2);
  const kept = queueForCook(after, 'cook-a').dishes.find((d) => d.dishId === 'KOT-1:L1');
  assert.ok(kept, 'started dish still in cook-a queue');
  assert.equal(kept.status, 'cooking');
  assert.equal(kept.cookId, 'cook-a');
});

test('shift end: unstarted dishes move to the remaining cooks', () => {
  const config = makeConfig();
  const queueState = makeQueues();
  const shiftState = createCookShiftState(makeCooks(), START);

  const { queueState: after, shiftState: shifts, result } = cookShiftEnds(config, queueState, shiftState, 'cook-a', {
    shiftId: 'lunch',
    now: START,
  });

  assert.equal(shifts.cooks['cook-a'], 'off_shift');
  assert.equal(result.cause, 'shift_end');
  assert.equal(result.moved.length, 3);
  assert.equal(queueForCook(after, 'cook-a').dishes.length, 0);
});

test('fallback: no eligible available cook — unstarted dishes stay unassigned', () => {
  const config = makeConfig();
  const queueState = makeQueues();
  const shiftState = createCookShiftState(makeCooks(), START);
  // Everyone else is unavailable too.
  setCookOnBreak(shiftState, 'cook-b', true, START);
  endCookShift(shiftState, 'cook-c', START);

  const { state: after, result } = handoverQueue(config, queueState, shiftState, 'cook-a', 'break', {
    shiftId: 'lunch',
    now: START,
  });

  assert.equal(result.moved.length, 0);
  assert.equal(result.unassigned.length, 3);
  // Nothing lost, nothing duplicated: all three dishes remain in cook-a's queue.
  assert.equal(queueForCook(after, 'cook-a').dishes.length, 3);
  assert.ok(queueForCook(after, 'cook-a').dishes.every((d) => d.status === 'queued'));
});

test('fallback: a cook on break is not eligible to receive dishes', () => {
  const config = makeConfig();
  const queueState = makeQueues();
  const shiftState = createCookShiftState(makeCooks(), START);
  // cook-b (curry) is on break, cook-c (tandoor) is working: only tandoor dishes move.
  setCookOnBreak(shiftState, 'cook-b', true, START);

  const { result } = handoverQueue(config, queueState, shiftState, 'cook-a', 'shift_end', {
    shiftId: 'lunch',
    now: START,
  });

  assert.deepEqual(
    result.moved.map((m) => [m.dishId, m.toCookId]),
    [['KOT-2:L1', 'cook-c']],
  );
  assert.deepEqual(
    result.unassigned.map((u) => u.dishId).sort(),
    ['KOT-1:L1', 'KOT-1:L2'],
  );
});

test('handover prefers batching with a cook already working the same item', () => {
  const config = makeConfig();
  const queueState = makeQueues();
  const shiftState = createCookShiftState(makeCooks(), START);
  // cook-b already has the same paneer-curry queued: the handover batches onto it.
  addDishToQueue(queueState, 'cook-b', dish('KOT-9:L1', 'curry', 'paneer-curry', 12), START);

  const { result } = handoverQueue(config, queueState, shiftState, 'cook-a', 'break', {
    shiftId: 'lunch',
    now: START,
  });

  const paneer = result.moved.find((m) => m.dishId === 'KOT-1:L1');
  assert.ok(paneer);
  assert.equal(paneer.toCookId, 'cook-b');
  assert.equal(paneer.batched, true);
});

test('availability helpers track break and shift end', () => {
  const shiftState: CookShiftState = createCookShiftState(makeCooks(), START);
  assert.equal(isCookAvailable(shiftState, 'cook-a'), true);
  setCookOnBreak(shiftState, 'cook-a', true, START);
  assert.equal(isCookAvailable(shiftState, 'cook-a'), false);
  setCookOnBreak(shiftState, 'cook-a', false, START);
  assert.equal(isCookAvailable(shiftState, 'cook-a'), true);
  endCookShift(shiftState, 'cook-a', START);
  assert.equal(isCookAvailable(shiftState, 'cook-a'), false);
  assert.throws(() => setCookOnBreak(shiftState, 'nobody', true, START), /unknown cook/);
});
