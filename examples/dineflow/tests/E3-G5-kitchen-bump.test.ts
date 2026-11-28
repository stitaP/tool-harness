// US04211: tests for the kitchen prep timer and bump reassignment alert
// (src/services/kitchenBump.ts, src/apps/kitchen/bump-alert.ts, epic MF042 / E3).
// Run: node --test tests/E3-G5-kitchen-bump.test.ts
//
// Acceptance criteria:
//   - Prep timer starts and tracks elapsed time.
//   - Bump alert fires on reassignment.
//
// Test cases (card + review flag: at least 2 specific inputs with expected results):
//   - Given a dish assigned to cook amit with prep time 12 minutes, when the
//     prep timer starts at 12:00 and is read at 12:05, then remaining is 7
//     minutes and not elapsed; at 12:12 it is elapsed with 0 remaining.
//   - Given dish d1 on amit's queue, when the head chef reassigns it to bilal,
//     then a bump alert is raised for amit, a 'bump' event is recorded, and
//     bilal's queue holds the dish.
//   - Undo: clearing the alert and resetting the prep timer state restores
//     the pre-bump state.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { KitchenConfig } from '../src/modules/kitchen.ts';
import {
  addDishToQueue,
  createCookQueueState,
  queueForCook,
} from '../src/modules/kitchenQueue.ts';
import type { QueuedDish } from '../src/modules/kitchenQueue.ts';
import {
  createKitchenWorkflowState,
  prepTimerFor,
} from '../src/modules/kitchenWorkflow.ts';
import {
  bumpAlertsForCook,
  clearBumpAlert,
  createKitchenBumpState,
  detectReassignmentAndBump,
  reassignedCookQueue,
  resetPrepTimerState,
  startPrepTimer,
} from '../src/services/kitchenBump.ts';
import {
  bumpAlertView,
  openBumpAlertSession,
  startNextPrepTimer,
} from '../src/apps/kitchen/bump-alert.ts';

// ---------------------------------------------------------------------------
// Fixtures: tandoor station, head chef, two cooks (same shape as
// tests/kitchenReassignment.test.ts so reassignDish accepts the move).
// ---------------------------------------------------------------------------

const START = '2026-11-27T12:00:00.000Z';
const START_MS = Date.parse(START);
const MIN = 60_000;

const config: KitchenConfig = {
  schemaVersion: 1,
  kind: 'kitchen-config',
  note: 'test fixture',
  stations: [{ id: 'tandoor', name: 'Tandoor', paused: false }],
  shifts: [{ id: 'lunch', name: 'Lunch', start: '11:00', end: '16:00' }],
  cooks: [
    { id: 'chef', name: 'Head Chef', role: 'head_chef', skills: [{ stationId: 'tandoor', level: 3 }], shifts: ['lunch'] },
    { id: 'amit', name: 'Amit', role: 'cook', skills: [{ stationId: 'tandoor', level: 2 }], shifts: ['lunch'] },
    { id: 'bilal', name: 'Bilal', role: 'cook', skills: [{ stationId: 'tandoor', level: 1 }], shifts: ['lunch'] },
  ],
  prepTimes: [{ stationId: 'tandoor', itemId: 'paneer-tikka', minutes: 12 }],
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
    queuedAt: START,
    ...overrides,
  } as QueuedDish;
}

function makeState() {
  const queueState = createCookQueueState(config.cooks, START);
  addDishToQueue(queueState, 'amit', dish({ dishId: 'd1' }), START);
  return createKitchenWorkflowState(queueState);
}

// ---------------------------------------------------------------------------
// Acceptance 1: prep timer starts and tracks elapsed time.
// ---------------------------------------------------------------------------

test('prep timer starts for the assigned dish and tracks elapsed time', () => {
  const state = makeState();
  const { action, timer } = startPrepTimer(state, 'amit', 'd1', { now: START, config });
  assert.equal(action.ok, true, action.reason);
  assert.equal(action.event?.type, 'start');
  assert.ok(timer, 'a running prep timer is returned');
  assert.equal(timer.dishId, 'd1');
  assert.equal(timer.cookId, 'amit');
  assert.equal(timer.status, 'cooking');
  assert.equal(timer.prepMinutes, 12);
  assert.equal(timer.startedAt, START);
  assert.equal(timer.readyAtMs, START_MS + 12 * MIN);

  // Input 1: 5 minutes after start -> 7 minutes remaining, not elapsed.
  const at5 = prepTimerFor(state, 'amit', 'd1', config, START_MS + 5 * MIN)!;
  assert.equal(at5.remainingMinutes, 7);
  assert.equal(at5.elapsed, false);

  // Input 2: exactly 12 minutes after start -> 0 remaining, elapsed.
  const at12 = prepTimerFor(state, 'amit', 'd1', config, START_MS + 12 * MIN)!;
  assert.equal(at12.remainingMinutes, 0);
  assert.equal(at12.elapsed, true);
});

test('startNextPrepTimer starts the timer for the cook\'s next queued dish', () => {
  const state = makeState();
  const { action, timer } = startNextPrepTimer(state, 'amit', { now: START, config });
  assert.equal(action.ok, true, action.reason);
  assert.equal(timer?.dishId, 'd1');
  assert.equal(queueForCook(state.queueState, 'amit')!.dishes[0].status, 'cooking');
});

// ---------------------------------------------------------------------------
// Acceptance 2: bump alert fires on reassignment (card test case).
// ---------------------------------------------------------------------------

test('reassignment triggers a bump alert to the previous cook and updates the new cook queue', () => {
  const state = makeState();
  const bumpState = createKitchenBumpState();

  const bump = detectReassignmentAndBump(config, state, bumpState, 'd1', 'bilal', 'head_chef', {
    shiftId: 'lunch',
    now: START,
  });

  assert.equal(bump.ok, true, bump.reason);
  assert.equal(bump.fromCookId, 'amit');
  assert.equal(bump.toCookId, 'bilal');
  // The bump event is recorded in the workflow event log.
  assert.equal(bump.event?.type, 'bump');
  assert.ok(state.events.some((e) => e.type === 'bump' && e.dishId === 'd1'));
  // The bump alert is raised for the previous cook (amit).
  assert.ok(bump.alert);
  assert.equal(bump.alert.fromCookId, 'amit');
  assert.equal(bump.alert.toCookId, 'bilal');
  assert.equal(bump.alert.dishId, 'd1');
  assert.equal(bump.alert.kotId, 'KOT-1');
  assert.equal(bump.alert.cleared, false);
  assert.match(bump.alert.message, /d1/);
  assert.match(bump.alert.message, /from you/);
  assert.match(bump.alert.message, /bilal/);
  // The alert is pending for the previous cook only.
  assert.equal(bumpAlertsForCook(bumpState, 'amit').length, 1);
  assert.equal(bumpAlertsForCook(bumpState, 'bilal').length, 0);
  // Step 4: the reassigned cook's queue now holds the dish; amit's is empty.
  const bilalQueue = reassignedCookQueue(state, 'bilal');
  assert.equal(bilalQueue.length, 1);
  assert.equal(bilalQueue[0].dish.dishId, 'd1');
  assert.equal(bilalQueue[0].dish.cookId, 'bilal');
  assert.equal(reassignedCookQueue(state, 'amit').length, 0);
});

test('a reassignment attempt on a dish that cannot move raises no bump alert', () => {
  const state = makeState();
  const bumpState = createKitchenBumpState();
  // A non-head-chef actor may not reassign.
  const bump = detectReassignmentAndBump(config, state, bumpState, 'd1', 'bilal', 'cook', {
    shiftId: 'lunch',
    now: START,
  });
  assert.equal(bump.ok, false);
  assert.equal(bumpState.alerts.length, 0);
  assert.equal(bumpAlertsForCook(bumpState, 'amit').length, 0);
  // The dish stays with amit.
  assert.equal(reassignedCookQueue(state, 'amit').length, 1);
});

// ---------------------------------------------------------------------------
// Cook screen: bump alert view shows pending alerts and the active timer.
// ---------------------------------------------------------------------------

test('bump alert view shows the previous cook pending alerts and the active prep timer', () => {
  const state = makeState();
  const bumpState = createKitchenBumpState();
  // Reassign the unstarted dish first (a started dish cannot be moved).
  detectReassignmentAndBump(config, state, bumpState, 'd1', 'bilal', 'head_chef', {
    shiftId: 'lunch',
    now: START,
  });
  // The new cook starts the prep timer on the reassigned dish.
  startPrepTimer(state, 'bilal', 'd1', { now: START, config });

  const session = openBumpAlertSession('amit', START);
  assert.equal(session.cookId, 'amit');

  const view = bumpAlertView(state, bumpState, 'amit', config, START_MS + 5 * MIN);
  assert.equal(view.cookId, 'amit');
  assert.equal(view.alerts.length, 1);
  assert.equal(view.alerts[0].dishId, 'd1');
  // amit's queue is empty after the move, so no active timer for amit.
  assert.equal(view.activeTimer, undefined);

  // bilal now owns the dish; his view has the queue entry and the running timer.
  const bilalView = bumpAlertView(state, bumpState, 'bilal', config, START_MS + 5 * MIN);
  assert.equal(bilalView.alerts.length, 0);
  assert.equal(bilalView.queue.length, 1);
  assert.equal(bilalView.queue[0].dish.dishId, 'd1');
  assert.ok(bilalView.activeTimer);
  assert.equal(bilalView.activeTimer.dishId, 'd1');
  assert.equal(bilalView.activeTimer.remainingMinutes, 7);
});

// ---------------------------------------------------------------------------
// Undo: clear bump alert and reset prep timer state.
// ---------------------------------------------------------------------------

test('undo: clearing the bump alert and resetting the prep timer restores state', () => {
  const state = makeState();
  const bumpState = createKitchenBumpState();
  // Reassign the unstarted dish, then the new cook starts the prep timer.
  const bump = detectReassignmentAndBump(config, state, bumpState, 'd1', 'bilal', 'head_chef', {
    shiftId: 'lunch',
    now: START,
  });
  assert.equal(bump.ok, true, bump.reason);
  assert.equal(bumpAlertsForCook(bumpState, 'amit').length, 1);
  startPrepTimer(state, 'bilal', 'd1', { now: START, config });

  // Clear the alert for the previous cook.
  const cleared = clearBumpAlert(bumpState, 'amit', bump.alert!.alertId);
  assert.equal(cleared, 1);
  assert.equal(bumpAlertsForCook(bumpState, 'amit').length, 0);
  assert.equal(bumpState.alerts[0].cleared, true);

  // Reset the prep timer state of the dish on its (new) cook's queue.
  const reset = resetPrepTimerState(state, 'bilal', 'd1');
  assert.equal(reset, true);
  const moved = queueForCook(state.queueState, 'bilal')!.dishes.find((d) => d.dishId === 'd1')!;
  assert.equal(moved.status, 'queued');
  assert.equal(moved.startedAt, undefined);
  assert.equal(moved.doneAt, undefined);
});
