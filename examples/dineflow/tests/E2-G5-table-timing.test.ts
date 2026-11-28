// US04113: tests for table order timing — togetherness workflow (E2-G5).
// Run: node --test tests/E2-G5-table-timing.test.ts
//
// Acceptance criteria:
//   - Starter is fired before mains.
//   - Mains are held until the togetherness window.
//   - KOT reflects coordinated firing times.
//   - Timing recalculates when the order changes.
// Test cases (card): starter fires before main; mains held for togetherness;
// KOT uses coordinated times.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TableTimingService,
  planTableTiming,
  recalculateTiming,
  attachTimingToKot,
  timedKotForOrder,
  mainsFinishTogether,
  startersFireBeforeMains,
  DEFAULT_PREP_MINUTES,
  DEFAULT_TOGETHERNESS_WINDOW_MINUTES,
  STARTER_LEAD_MINUTES,
  isCourseKind,
  COURSE_KINDS,
} from '../src/modules/table-timing/index.ts';
import { KotService } from '../src/modules/kot.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dineflow-e2g5-'));
}

// Fixed clock so timestamps are deterministic.
const T0 = new Date('2026-11-26T12:00:00.000Z');
const now = () => new Date(T0.getTime());
const iso = (mins: number) => new Date(T0.getTime() + mins * 60000).toISOString();

const TABLE_ITEMS = [
  { itemId: 'soup', name: 'Tomato Soup', quantity: 2, unitPrice: 90, course: 'starter', prepMinutes: 8 },
  { itemId: 'salad', name: 'Green Salad', quantity: 1, unitPrice: 110, course: 'starter', prepMinutes: 5 },
  { itemId: 'paneer', name: 'Paneer Tikka', quantity: 1, unitPrice: 320, course: 'main', prepMinutes: 20 },
  { itemId: 'dal', name: 'Dal Makhani', quantity: 1, unitPrice: 260, course: 'main', prepMinutes: 12 },
];

// ---------------------------------------------------------------------------
// Module helpers.
// ---------------------------------------------------------------------------

test('E2-G5: course kinds and defaults are exported', () => {
  assert.deepEqual(COURSE_KINDS, ['starter', 'main', 'other']);
  assert.ok(isCourseKind('starter'));
  assert.ok(isCourseKind('main'));
  assert.ok(!isCourseKind('dessert'));
  assert.ok(DEFAULT_PREP_MINUTES > 0);
  assert.ok(DEFAULT_TOGETHERNESS_WINDOW_MINUTES >= 0);
  assert.ok(STARTER_LEAD_MINUTES > 0);
});

// ---------------------------------------------------------------------------
// Test case 1: starter fires before main (acceptance: starter fired first).
// ---------------------------------------------------------------------------

test('E2-G5: starters are fired before the mains', () => {
  const plan = planTableTiming(TABLE_ITEMS, { tableId: 'table-1', now });
  const starters = plan.lines.filter((l) => l.course === 'starter');
  const mains = plan.lines.filter((l) => l.course === 'main');
  assert.ok(starters.length >= 1, 'the plan has starter lines');
  assert.ok(mains.length >= 1, 'the plan has main lines');
  for (const s of starters) {
    assert.equal(s.action, 'fire', `starter ${s.itemId} fires immediately`);
    for (const m of mains) {
      assert.ok(
        s.fireAt < m.fireAt,
        `starter ${s.itemId} fires at ${s.fireAt} before main ${m.itemId} fires at ${m.fireAt}`,
      );
    }
  }
  assert.ok(startersFireBeforeMains(plan), 'startersFireBeforeMains(plan) is true');
});

// ---------------------------------------------------------------------------
// Test case 2: mains held for togetherness (acceptance: mains held until the
// togetherness window so the table's mains are ready together).
// ---------------------------------------------------------------------------

test('E2-G5: mains are held for togetherness and finish together', () => {
  const plan = planTableTiming(TABLE_ITEMS, { tableId: 'table-1', now });
  const mains = plan.lines.filter((l) => l.course === 'main');
  assert.ok(mains.length >= 2, 'at least two mains to hold together');
  for (const m of mains) {
    assert.equal(m.action, 'hold', `main ${m.itemId} is held for the final firing`);
    assert.ok(m.holdUntil, `main ${m.itemId} carries its hold-until time`);
    assert.equal(m.readyAt, m.holdUntil, 'a held main is ready exactly at the shared target');
  }
  // All mains share one target ready time -> ready together within the window.
  assert.ok(mainsFinishTogether(plan), 'all mains share one readyAt');
  assert.ok(plan.mainsTargetReadyAt, 'the plan exposes the mains target ready time');
  assert.equal(plan.mainsTargetReadyAt, iso(30), 'target = now + slowest main prep (20) + starter lead (10)');
  // The faster main is held (fired later than "now") so it finishes with the slow one.
  const dal = plan.lines.find((l) => l.itemId === 'dal');
  assert.equal(dal.fireAt, iso(18), 'the 12-min main is held and fired at target - prep = 18 min');
  const paneer = plan.lines.find((l) => l.itemId === 'paneer');
  assert.equal(paneer.fireAt, iso(10), 'the slowest main is held and fires at target - prep = 10 min');
  // Togetherness window is respected: mains ready times differ by 0 <= window.
  const spread = Math.max(...mains.map((m) => new Date(m.readyAt).getTime())) -
    Math.min(...mains.map((m) => new Date(m.readyAt).getTime()));
  assert.ok(spread / 60000 <= plan.togethernessWindowMinutes, 'mains finish within the togetherness window');
});

// ---------------------------------------------------------------------------
// Test case 3: KOT uses coordinated times (acceptance: KOT reflects
// coordinated firing times).
// ---------------------------------------------------------------------------

test('E2-G5: the table KOT carries the coordinated firing times', () => {
  const svc = new KotService({ dir: tmpDir(), now });
  const kot = svc.generateKot({
    orderId: 'DIN-00042',
    tableId: 'table-1',
    items: TABLE_ITEMS.map(({ course, prepMinutes, ...rest }) => rest),
  });
  const timed = timedKotForOrder(kot, TABLE_ITEMS, { now });

  assert.ok(timed.timing, 'the KOT carries the timing plan');
  assert.equal(timed.timing.tableId, 'table-1');
  assert.equal(timed.items.length, kot.items.length, 'every KOT line is timed');

  const soup = timed.items.find((i) => i.itemId === 'soup');
  const paneer = timed.items.find((i) => i.itemId === 'paneer');
  const dal = timed.items.find((i) => i.itemId === 'dal');
  assert.equal(soup.action, 'fire');
  assert.equal(soup.course, 'starter');
  assert.ok(soup.fireAt < paneer.fireAt, 'the KOT fires the starter before the mains');
  assert.equal(paneer.action, 'hold');
  assert.equal(dal.action, 'hold');
  assert.equal(paneer.readyAt, dal.readyAt, 'the KOT mains are ready together');
  assert.equal(paneer.readyAt, timed.timing.mainsTargetReadyAt);

  // attachTimingToKot alone also stamps the plan onto an existing KOT.
  const plan = planTableTiming(TABLE_ITEMS, { tableId: 'table-1', now });
  const reattached = attachTimingToKot(kot, plan);
  assert.deepEqual(
    reattached.items.map((i) => [i.itemId, i.fireAt, i.readyAt, i.action]),
    timed.items.map((i) => [i.itemId, i.fireAt, i.readyAt, i.action]),
    'attachTimingToKot and timedKotForOrder produce the same coordinated KOT',
  );
});

// ---------------------------------------------------------------------------
// Acceptance: timing recalculates when the order changes.
// ---------------------------------------------------------------------------

test('E2-G5: timing recalculates when the order changes', () => {
  const before = planTableTiming(TABLE_ITEMS, { tableId: 'table-1', now });
  assert.equal(before.mainsTargetReadyAt, iso(30));

  // A slower main is added to the order -> the target moves and the other
  // mains are held longer.
  const changed = [
    ...TABLE_ITEMS,
    { itemId: 'biryani', name: 'Biryani', quantity: 1, unitPrice: 380, course: 'main', prepMinutes: 30 },
  ];
  const after = recalculateTiming(changed, { tableId: 'table-1', now });
  assert.equal(after.mainsTargetReadyAt, iso(40), 'the new slowest main moves the target');
  assert.ok(after.mainsTargetReadyAt > before.mainsTargetReadyAt, 'the plan was recalculated');
  const dal = after.lines.find((l) => l.itemId === 'dal');
  assert.equal(dal.fireAt, iso(28), 'the held main is re-held against the new target');
  assert.ok(mainsFinishTogether(after), 'the recalculated mains still finish together');

  // An item is removed -> the plan shrinks and recalculates.
  const removed = recalculateTiming(TABLE_ITEMS.filter((i) => i.itemId !== 'paneer'), { tableId: 'table-1', now });
  assert.equal(removed.lines.length, 3);
  assert.equal(removed.mainsTargetReadyAt, iso(22), 'target falls back to the remaining slowest main + lead');
});

// ---------------------------------------------------------------------------
// Step 4: timing summary exposed to the kitchen allotment.
// ---------------------------------------------------------------------------

test('E2-G5: the kitchen allotment summary splits fire-now and held lines', () => {
  const svc = new TableTimingService({ now });
  const plan = svc.plan(TABLE_ITEMS, { tableId: 'table-2', orderId: 'DIN-00043' });
  const summary = svc.allotmentSummary(plan);

  assert.equal(summary.tableId, 'table-2');
  assert.equal(summary.orderId, 'DIN-00043');
  assert.equal(summary.rows.length, 4);
  assert.deepEqual(
    summary.fireNow.map((r) => r.itemId).sort(),
    ['salad', 'soup'],
    'starters are the fire-now lines',
  );
  assert.deepEqual(
    summary.held.map((r) => r.itemId).sort(),
    ['dal', 'paneer'],
    'mains are the held lines',
  );
  for (const row of summary.fireNow) {
    assert.ok(row.fireAt < summary.mainsTargetReadyAt, 'fire-now lines fire before the mains target');
  }
  for (const row of summary.held) {
    assert.equal(row.readyAt, summary.mainsTargetReadyAt, 'held lines finish at the shared target');
  }
});

// ---------------------------------------------------------------------------
// Edge cases.
// ---------------------------------------------------------------------------

test('E2-G5: edge cases — empty order, defaults and unknown course', () => {
  assert.throws(() => planTableTiming([], { now }), /at least one item/);
  // No course given -> items default to 'other' and fire immediately.
  const plan = planTableTiming([{ itemId: 'cola', name: 'Cola', quantity: 1, unitPrice: 60 }], { tableId: 'table-3', now });
  assert.equal(plan.lines[0].course, 'other');
  assert.equal(plan.lines[0].action, 'fire');
  assert.equal(plan.lines[0].prepMinutes, DEFAULT_PREP_MINUTES);
  assert.equal(plan.mainsTargetReadyAt, null, 'no mains -> no mains target');
  // Unknown course is rejected.
  assert.throws(
    () => planTableTiming([{ itemId: 'x', course: 'dessert' as never }], { now }),
    /unknown course/,
  );
  // A single main is still held to its own target (togetherness of one).
  const single = planTableTiming([{ itemId: 'roti', course: 'main', prepMinutes: 6 }], { tableId: 'table-4', now });
  assert.equal(single.lines[0].action, 'hold');
  assert.equal(single.lines[0].readyAt, iso(16));
});
