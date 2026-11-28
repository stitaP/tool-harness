// US0425: tests for the cook start, done and prep timer workflow (epic MF042
// "Kitchen allotment and operations").
// Run: node --test tests/kitchenWorkflow.test.ts
//
// Acceptance criteria:
//   - Cook can start and mark done a dish in the assigned queue.
//   - Start and done events are recorded.
//   - Prep timer uses the supplied standard prep time or the defined test
//     override.
//
// Test cases (card):
//   - Given a cook starts a dish, when the dish standard prep time is 12
//     minutes, then the cook can mark done after the recorded start plus prep
//     time or use the defined test override in test state.
//   - Given a cook marks a dish done, when the done event is recorded, then
//     queue and progress state are updated.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Cook, KitchenConfig } from '../src/modules/kitchen.ts';
import {
  addDishToQueue,
  createCookQueueState,
  queueForCook,
} from '../src/modules/kitchenQueue.ts';
import {
  canMarkDone,
  cookMarkDishDone,
  cookProgress,
  cookQueueWithTimers,
  cookStartDish,
  createKitchenWorkflowState,
  prepTimerFor,
  recordBump,
  standardPrepMinutes,
} from '../src/modules/kitchenWorkflow.ts';

const START = '2026-11-26T12:00:00.000Z';
const START_MS = Date.parse(START);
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
  ];
}

function makeConfig(): KitchenConfig {
  return {
    schemaVersion: 1,
    kind: 'kitchen',
    note: 'test setup',
    stations: [{ id: 'curry', label: 'Curry', prepMinutes: 12 }],
    shifts: [{ id: 'lunch', label: 'Lunch', start: '11:00', end: '16:00' }],
    cooks: makeCooks(),
    prepTimes: [],
    pending: [],
  };
}

function makeState(override?: number) {
  const queueState = createCookQueueState(makeCooks(), START);
  addDishToQueue(
    queueState,
    'cook-a',
    {
      dishId: 'KOT-00001:L1',
      kotId: 'KOT-00001',
      itemId: 'paneer-curry',
      name: 'Paneer Curry',
      stationId: 'curry',
      prepMinutes: 12,
    },
    START,
  );
  const state = createKitchenWorkflowState(queueState, {
    standardPrepMinutesOverride: override,
  });
  return state;
}

test('cook can start a dish in the assigned queue and the start event is recorded', () => {
  const state = makeState();
  const result = cookStartDish(state, 'cook-a', 'KOT-00001:L1', { now: START });
  assert.equal(result.ok, true);
  assert.equal(result.event?.type, 'start');
  assert.equal(result.event?.dishId, 'KOT-00001:L1');
  assert.equal(result.event?.cookId, 'cook-a');
  assert.equal(result.event?.at, START);
  assert.equal(result.event?.prepMinutes, 12);
  // queue state updated
  const dish = queueForCook(state.queueState, 'cook-a')!.dishes[0];
  assert.equal(dish.status, 'cooking');
  assert.equal(dish.startedAt, START);
  // event log has exactly one start event
  assert.equal(state.events.length, 1);
  assert.equal(state.events[0].type, 'start');
});

test('starting a dish not in the cook queue is refused', () => {
  const state = makeState();
  const result = cookStartDish(state, 'cook-a', 'KOT-99999:L9', { now: START });
  assert.equal(result.ok, false);
  assert.equal(state.events.length, 0);
});

test('prep timer uses the supplied standard prep time (12 minutes)', () => {
  const state = makeState();
  const config = makeConfig();
  cookStartDish(state, 'cook-a', 'KOT-00001:L1', { now: START });
  const timer = prepTimerFor(state, 'cook-a', 'KOT-00001:L1', config, START_MS + 5 * MIN)!;
  assert.equal(timer.prepMinutes, 12);
  assert.equal(timer.status, 'cooking');
  assert.equal(timer.startedAt, START);
  assert.equal(timer.readyAtMs, START_MS + 12 * MIN);
  assert.equal(timer.remainingMinutes, 7);
  assert.equal(timer.elapsed, false);
  // standard prep time comes from the config when no override is set
  assert.equal(standardPrepMinutes(state, queueForCook(state.queueState, 'cook-a')!.dishes[0], config), 12);
});

test('card case 1: with standard prep time 12 minutes the cook can mark done only after start plus prep time', () => {
  const state = makeState();
  const config = makeConfig();
  cookStartDish(state, 'cook-a', 'KOT-00001:L1', { now: START });
  // 11 minutes after start: not yet
  assert.equal(canMarkDone(state, 'cook-a', 'KOT-00001:L1', config, START_MS + 11 * MIN), false);
  const early = cookMarkDishDone(state, 'cook-a', 'KOT-00001:L1', {
    now: new Date(START_MS + 11 * MIN).toISOString(),
    config,
    nowMs: START_MS + 11 * MIN,
  });
  assert.equal(early.ok, false);
  // exactly 12 minutes after start: done is allowed
  const doneAt = new Date(START_MS + 12 * MIN).toISOString();
  assert.equal(canMarkDone(state, 'cook-a', 'KOT-00001:L1', config, START_MS + 12 * MIN), true);
  const result = cookMarkDishDone(state, 'cook-a', 'KOT-00001:L1', {
    now: doneAt,
    config,
    nowMs: START_MS + 12 * MIN,
  });
  assert.equal(result.ok, true);
  assert.equal(result.event?.type, 'done');
  assert.equal(result.event?.actualMinutes, 12);
});

test('card case 1 (override): the defined test override in test state allows done immediately and wins as prep time', () => {
  const state = makeState(3); // test override: 3 minutes
  const config = makeConfig();
  cookStartDish(state, 'cook-a', 'KOT-00001:L1', { now: START });
  // override is used as the standard prep time
  assert.equal(
    standardPrepMinutes(state, queueForCook(state.queueState, 'cook-a')!.dishes[0], config),
    3,
  );
  const timer = prepTimerFor(state, 'cook-a', 'KOT-00001:L1', config, START_MS + MIN)!;
  assert.equal(timer.prepMinutes, 3);
  assert.equal(timer.readyAtMs, START_MS + 3 * MIN);
  // override allows done right away, before start + prep time
  assert.equal(canMarkDone(state, 'cook-a', 'KOT-00001:L1', config, START_MS + MIN), true);
  const result = cookMarkDishDone(state, 'cook-a', 'KOT-00001:L1', {
    now: new Date(START_MS + MIN).toISOString(),
    config,
    nowMs: START_MS + MIN,
  });
  assert.equal(result.ok, true);
});

test('card case 2: marking done records the done event and updates queue and progress state', () => {
  const state = makeState(12); // override so done is allowed at the chosen time
  cookStartDish(state, 'cook-a', 'KOT-00001:L1', { now: START });
  const doneAt = new Date(START_MS + 12 * MIN).toISOString();
  const result = cookMarkDishDone(state, 'cook-a', 'KOT-00001:L1', {
    now: doneAt,
    nowMs: START_MS + 12 * MIN,
  });
  assert.equal(result.ok, true);
  // done event recorded with timestamps
  const doneEvent = state.events.find((e) => e.type === 'done');
  assert.ok(doneEvent);
  assert.equal(doneEvent.at, doneAt);
  assert.equal(doneEvent.actualMinutes, 12);
  // queue state updated
  const dish = queueForCook(state.queueState, 'cook-a')!.dishes[0];
  assert.equal(dish.status, 'done');
  assert.equal(dish.doneAt, doneAt);
  // progress state updated
  const progress = cookProgress(state, 'cook-a');
  assert.equal(progress.startedCount, 1);
  assert.equal(progress.doneCount, 1);
  // timer reports done and elapsed
  const timer = prepTimerFor(state, 'cook-a', 'KOT-00001:L1', undefined, START_MS + 12 * MIN)!;
  assert.equal(timer.status, 'done');
  assert.equal(timer.elapsed, true);
  assert.equal(timer.remainingMinutes, 0);
});

test('done is refused for a dish that was never started', () => {
  const state = makeState(12);
  const result = cookMarkDishDone(state, 'cook-a', 'KOT-00001:L1', { now: START, nowMs: START_MS });
  assert.equal(result.ok, false);
  assert.equal(state.events.filter((e) => e.type === 'done').length, 0);
});

test('bump event is recorded when a dish is reassigned to a cook', () => {
  const state = makeState();
  const event = recordBump(state, 'KOT-00001:L1', 'cook-a', 'cook-b', START);
  assert.equal(event.type, 'bump');
  assert.equal(event.cookId, 'cook-a');
  assert.equal(event.fromCookId, 'cook-b');
  assert.equal(event.kotId, 'KOT-00001');
  assert.equal(cookProgress(state, 'cook-a').bumpCount, 1);
});

test('cook queue view lists only my queue in order with timers', () => {
  const state = makeState();
  addDishToQueue(
    state.queueState,
    'cook-a',
    {
      dishId: 'KOT-00001:L2',
      kotId: 'KOT-00001',
      itemId: 'dal',
      name: 'Dal',
      stationId: 'curry',
      prepMinutes: 12,
    },
    START,
  );
  cookStartDish(state, 'cook-a', 'KOT-00001:L1', { now: START });
  const view = cookQueueWithTimers(state, 'cook-a', makeConfig(), START_MS + 2 * MIN);
  assert.equal(view.length, 2);
  assert.equal(view[0].dish.dishId, 'KOT-00001:L1');
  assert.equal(view[0].timer.status, 'cooking');
  assert.equal(view[0].timer.remainingMinutes, 10);
  assert.equal(view[1].dish.dishId, 'KOT-00001:L2');
  assert.equal(view[1].timer.status, 'queued');
  assert.equal(view[1].timer.remainingMinutes, 12);
});
