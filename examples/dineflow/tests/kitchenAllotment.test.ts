// US0423: tests for the automatic dish allotment engine
// (src/modules/kitchen/allotment.ts, epic MF042).
// Run: node --test tests/kitchenAllotment.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';

import type { KitchenConfig } from '../src/modules/kitchen.ts';
import { createCookQueueState } from '../src/modules/kitchenQueue.ts';
import type { Kot } from '../src/modules/kot.ts';
import {
  allotKot,
  allotmentsByDish,
  canBatch,
  eligibleCooks,
  pickCook,
} from '../src/modules/kitchen/allotment.ts';

// ---------------------------------------------------------------------------
// Fixtures: a tandoor station with two skilled cooks on the lunch shift.
// ---------------------------------------------------------------------------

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
    { stationId: 'grill', itemId: 'seekh-kebab', minutes: 10 },
  ],
  pending: [],
};

function makeKot(id: string, items: { itemId: string; name: string; quantity: number; station: string }[]): Kot {
  return {
    id,
    tableId: 'T1',
    status: 'sent',
    createdAt: '2026-11-27T12:00:00.000Z',
    items: items.map((it, i) => ({ lineId: `L${i + 1}`, ...it })),
  } as unknown as Kot;
}

// ---------------------------------------------------------------------------
// Test case 1: tandoor starter + two butter naans that can be batched.
// ---------------------------------------------------------------------------

test('KOT with a tandoor starter and two butter naans: starter goes to the least-loaded skilled cook, naans batch together', () => {
  const state = createCookQueueState(config.cooks);
  const kot = makeKot('KOT-1', [
    { itemId: 'paneer-tikka', name: 'Paneer Tikka', quantity: 1, station: 'tandoor' },
    { itemId: 'butter-naan', name: 'Butter Naan', quantity: 2, station: 'tandoor' },
  ]);

  const { result } = allotKot(config, state, kot, { shiftId: 'lunch', now: '2026-11-27T12:00:00.000Z' });

  assert.equal(result.unassigned.length, 0);
  assert.equal(result.allotments.length, 2);

  const byDish = allotmentsByDish(result);
  const starter = byDish['KOT-1:L1'];
  const naan = byDish['KOT-1:L2'];

  // Both tandoor dishes are allotted to skilled, on-shift cooks (never the head chef).
  for (const a of [starter, naan]) {
    assert.ok(['amit', 'bilal'].includes(a.cookId), `cook ${a.cookId} must be a skilled tandoor cook`);
    assert.equal(a.stationId, 'tandoor');
  }
  // Empty queues: fairness tie-break picks the first skilled cook (amit).
  assert.equal(starter.cookId, 'amit');
  assert.equal(starter.prepMinutes, 12);
  assert.equal(starter.batched, false);
  // The two butter naans (quantity 2) batch together on one cook — a single
  // prep slot. Amit now carries the starter's 12 min, so bilal (load 0 + 6)
  // can finish the naan batch earliest.
  assert.equal(naan.cookId, 'bilal');
  assert.equal(naan.batched, true); // the 2 naans ride in one batch
  assert.equal(naan.quantity, 2);
  assert.equal(naan.prepMinutes, 6); // one prep slot for the whole batch

  // Allotments are attached to the live queue state.
  assert.equal(state.queues[starter.cookId].dishes.length, 1);
  assert.equal(state.queues[naan.cookId].dishes.length, 1);
  assert.ok([...state.queues[starter.cookId].dishes, ...state.queues[naan.cookId].dishes].every((d) => d.kotId === 'KOT-1'));
});

// ---------------------------------------------------------------------------
// Test case 2: multi-dish KOT — batching and fairness across the queue.
// ---------------------------------------------------------------------------

test('multi-dish KOT: each dish goes to the earliest feasible cook, load and fairness respected', () => {
  const state = createCookQueueState(config.cooks);

  // Pre-load amit with a 10-minute queued dish so bilal is the earliest for new work.
  const first = allotKot(config, state, makeKot('KOT-A', [
    { itemId: 'seekh-kebab', name: 'Seekh Kebab', quantity: 1, station: 'grill' },
  ]), { shiftId: 'lunch', now: '2026-11-27T12:00:00.000Z' });
  assert.equal(first.result.allotments[0].cookId, 'grillcook');

  // Give amit a queued tandoor dish directly through a KOT.
  const pre = allotKot(config, state, makeKot('KOT-B', [
    { itemId: 'butter-naan', name: 'Butter Naan', quantity: 1, station: 'tandoor' },
  ]), { shiftId: 'lunch', now: '2026-11-27T12:00:00.000Z' });
  assert.equal(pre.result.allotments[0].cookId, 'amit'); // empty queues -> amit first

  // Now a KOT with two tandoor dishes: the first must go to bilal (amit is
  // loaded with 6 min), the second batches onto the first.
  const { result } = allotKot(config, state, makeKot('KOT-C', [
    { itemId: 'paneer-tikka', name: 'Paneer Tikka', quantity: 2, station: 'tandoor' },
  ]), { shiftId: 'lunch', now: '2026-11-27T12:01:00.000Z' });

  assert.equal(result.unassigned.length, 0);
  assert.equal(result.allotments.length, 1);
  const d1 = result.allotments[0];
  assert.equal(d1.dishId, 'KOT-C:L1');
  assert.equal(d1.cookId, 'bilal'); // amit has 6 min queued, bilal 0 -> bilal earliest
  assert.equal(d1.batched, true); // the 2 tikka pieces ride in one batch
  assert.equal(d1.quantity, 2);
  assert.equal(d1.prepMinutes, 12); // one prep slot for the whole batch
  assert.equal(state.queues['bilal'].dishes.length, 1);
});

// ---------------------------------------------------------------------------
// Acceptance: a dish a cook has started is never moved.
// ---------------------------------------------------------------------------

test('a dish already cooking on a cook is never reassigned away from that cook', () => {
  const state = createCookQueueState(config.cooks);
  const { result } = allotKot(config, state, makeKot('KOT-1', [
    { itemId: 'butter-naan', name: 'Butter Naan', quantity: 1, station: 'tandoor' },
  ]), { shiftId: 'lunch', now: '2026-11-27T12:00:00.000Z' });
  const cookId = result.allotments[0].cookId;

  // The cook starts the dish.
  const dish = state.queues[cookId].dishes[0];
  dish.status = 'cooking';

  // A second identical naan arrives: it must batch onto the same cook, never
  // move the cooking dish to another cook.
  const second = allotKot(config, state, makeKot('KOT-2', [
    { itemId: 'butter-naan', name: 'Butter Naan', quantity: 1, station: 'tandoor' },
  ]), { shiftId: 'lunch', now: '2026-11-27T12:02:00.000Z' });

  assert.equal(second.result.allotments[0].cookId, cookId);
  assert.equal(second.result.allotments[0].batched, true); // rides the cooking batch
  assert.equal(second.result.allotments[0].finishAfterMinutes, 0); // no extra load
  // The cooking dish is still on its cook, still cooking.
  assert.equal(state.queues[cookId].dishes[0].status, 'cooking');
  assert.equal(state.queues[cookId].dishes[0].cookId, cookId);
});

// ---------------------------------------------------------------------------
// Unit-level rules.
// ---------------------------------------------------------------------------

test('canBatch: same station and same item only', () => {
  assert.equal(canBatch({ stationId: 'tandoor', itemId: 'butter-naan' }, { stationId: 'tandoor', itemId: 'butter-naan' }), true);
  assert.equal(canBatch({ stationId: 'tandoor', itemId: 'butter-naan' }, { stationId: 'tandoor', itemId: 'paneer-tikka' }), false);
  assert.equal(canBatch({ stationId: 'tandoor', itemId: 'butter-naan' }, { stationId: 'grill', itemId: 'butter-naan' }), false);
});

test('eligibleCooks: skilled for the station, on the shift, head chef excluded', () => {
  const cooks = eligibleCooks(config, 'tandoor', 'lunch').map((c) => c.id);
  assert.deepEqual(cooks.sort(), ['amit', 'bilal']);
  assert.ok(!cooks.includes('chef'));
  // A cook not on the shift is not eligible.
  const offShift = eligibleCooks({ ...config, cooks: config.cooks.map((c) => (c.id === 'bilal' ? { ...c, shifts: [] } : c)) }, 'tandoor', 'lunch').map((c) => c.id);
  assert.deepEqual(offShift, ['amit']);
});

test('pickCook: earliest finish = queue load + prep; unassigned when no skilled cook', () => {
  const state = createCookQueueState(config.cooks);
  const picked = pickCook(config, state, 'tandoor', 'paneer-tikka', 12, 'lunch');
  assert.ok(picked);
  assert.equal(picked.finishAfterMinutes, 12); // empty queue: 0 + 12
  assert.equal(picked.cook.id, 'amit'); // fairness tie-break

  // No skilled cook for the station -> undefined (caller records unassigned).
  const none = pickCook(config, state, 'unknown-station', 'x', 5, 'lunch');
  assert.equal(none, undefined);
});
