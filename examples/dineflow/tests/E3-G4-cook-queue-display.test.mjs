// US04210: tests for the cook per-cook kitchen display queue (epic MF042
// "Kitchen allotment and operations"). Plain-JS (.mjs) mirror of
// tests/E3-G4-cook-queue-display.test.ts.
// Run: node --test tests/E3-G4-cook-queue-display.test.mjs
//
// Acceptance criteria:
//   - Cook sees only own queue orders.
//   - Queue order and status actions are correct.
//
// Test cases (card):
//   - Cook queue display filters other cooks correctly.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDishToQueue,
  createCookQueueState,
  queueForCook,
} from '../src/modules/kitchenQueue.ts';
import {
  applyCookStatusChange,
  availableStatusActions,
  cookQueueView,
  filterQueueByCook,
  isCookQueueIsolated,
  resetCookQueueDisplay,
} from '../src/services/kitchenQueueFilter.ts';
import {
  cookDisplayQueue,
  cookQueueStatusAction,
  openCookQueue,
  resetCookDisplay,
} from '../src/apps/kitchen/cook-queue.ts';

const NOW = '2026-11-27T10:00:00.000Z';

/** Queue state with dishes allotted to two different cooks (US0423 style). */
function makeState() {
  const cooks = [
    { id: 'cook-a', name: 'Asha', role: 'line', skills: ['curry'], shifts: ['lunch'] },
    { id: 'cook-b', name: 'Bala', role: 'line', skills: ['tandoor'], shifts: ['lunch'] },
  ];
  const state = createCookQueueState(cooks, NOW);
  addDishToQueue(state, 'cook-a', { dishId: 'd1', kotId: 'KOT-1', name: 'Dal', stationId: 'curry' }, NOW);
  addDishToQueue(state, 'cook-b', { dishId: 'd2', kotId: 'KOT-1', name: 'Naan', stationId: 'tandoor' }, NOW);
  addDishToQueue(state, 'cook-a', { dishId: 'd3', kotId: 'KOT-2', name: 'Biryani', stationId: 'curry' }, NOW);
  addDishToQueue(state, 'cook-b', { dishId: 'd4', kotId: 'KOT-2', name: 'Roti', stationId: 'tandoor' }, NOW);
  return state;
}

test('cook queue display filters other cooks correctly', () => {
  const state = makeState();

  // Cook A sees only their own two dishes, never cook B's.
  const viewA = cookQueueView(state, 'cook-a');
  assert.equal(viewA.length, 2);
  assert.deepEqual(viewA.map((e) => e.dish.dishId), ['d1', 'd3']);
  assert.ok(viewA.every((e) => e.dish.cookId === 'cook-a'));
  assert.ok(isCookQueueIsolated(state, 'cook-a'));

  // Cook B sees only their own two dishes.
  const viewB = cookQueueView(state, 'cook-b');
  assert.equal(viewB.length, 2);
  assert.deepEqual(viewB.map((e) => e.dish.dishId), ['d2', 'd4']);
  assert.ok(viewB.every((e) => e.dish.cookId === 'cook-b'));

  // A cook with no queue sees an empty display, not someone else's queue.
  assert.deepEqual(filterQueueByCook(state, 'cook-c'), []);
  assert.deepEqual(cookQueueView(state, 'cook-c'), []);
});

test('queue order is preserved with 1-based positions', () => {
  const state = makeState();
  const view = cookQueueView(state, 'cook-a');
  assert.deepEqual(view.map((e) => e.position), [1, 2]);
  assert.equal(view[0].dish.dishId, 'd1'); // oldest first
  assert.equal(view[1].dish.dishId, 'd3');
});

test('status actions are correct per dish status', () => {
  const state = makeState();
  const view = cookQueueView(state, 'cook-a');
  assert.deepEqual(availableStatusActions(view[0].dish), ['cooking']);

  // queued -> cooking via the display action updates the shared state.
  const r1 = applyCookStatusChange(state, 'cook-a', 'd1', 'cooking', NOW);
  assert.equal(r1.ok, true);
  assert.equal(queueForCook(state, 'cook-a').dishes[0].status, 'cooking');
  assert.deepEqual(availableStatusActions(queueForCook(state, 'cook-a').dishes[0]), ['done']);

  // cooking -> done.
  const r2 = applyCookStatusChange(state, 'cook-a', 'd1', 'done', NOW);
  assert.equal(r2.ok, true);
  assert.equal(queueForCook(state, 'cook-a').dishes[0].status, 'done');
  assert.deepEqual(availableStatusActions(queueForCook(state, 'cook-a').dishes[0]), []);

  // Invalid transitions are refused and leave the state unchanged.
  const r3 = applyCookStatusChange(state, 'cook-a', 'd1', 'cooking', NOW);
  assert.equal(r3.ok, false);
  assert.equal(queueForCook(state, 'cook-a').dishes[0].status, 'done');
});

test('a cook cannot change another cook\'s dish through the display', () => {
  const state = makeState();
  const r = applyCookStatusChange(state, 'cook-a', 'd2', 'cooking', NOW); // d2 belongs to cook-b
  assert.equal(r.ok, false);
  assert.equal(queueForCook(state, 'cook-b').dishes[0].status, 'queued');
});

test('cook app screen session shows own queue in order and applies actions', () => {
  const state = makeState();
  const session = openCookQueue('cook-a');
  assert.equal(session.cookId, 'cook-a');

  const display = cookDisplayQueue(session, state);
  assert.deepEqual(
    display.map((d) => [d.position, d.dishId, d.status, d.actions]),
    [
      [1, 'd1', 'queued', ['cooking']],
      [2, 'd3', 'queued', ['cooking']],
    ],
  );

  const r = cookQueueStatusAction(session, state, 'd1', 'cooking', NOW);
  assert.equal(r.ok, true);
  const after = cookDisplayQueue(session, state);
  assert.equal(after[0].status, 'cooking');
  assert.deepEqual(after[0].actions, ['done']);
  assert.equal(after[1].status, 'queued');
});

test('undo resets the display to the unfiltered queue', () => {
  const state = makeState();
  const session = openCookQueue('cook-a');
  const unfiltered = resetCookDisplay(session, state);
  assert.equal(unfiltered, state); // same shared state, no filtering applied
  // The unfiltered state still contains every cook's queue.
  assert.equal(queueForCook(unfiltered, 'cook-a').dishes.length, 2);
  assert.equal(queueForCook(unfiltered, 'cook-b').dishes.length, 2);
  assert.equal(resetCookQueueDisplay(state), state);
});
