// US0435: operational reporting inputs — sales by item/station, cook
// performance, stock usage/wastage, wait-time accuracy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dailySales,
  cookStats,
  stockUsage,
  waitAccuracy,
  loadReportsConfig,
  saveReportsConfig,
  defaultReportsConfig,
} from '../src/modules/reports.ts';

const DATE = '2026-11-27';

function bill(id, createdAt, items, status = 'paid') {
  return { id, orderId: 'o-' + id, createdAt, status, items };
}
function line(itemId, quantity, lineTotal) {
  return { itemId, quantity, lineTotal };
}

test('dailySales aggregates one menu item and station into the correct total', () => {
  const stationMap = { 'dosa': 'tosa', 'idli': 'tosa', 'biryani': 'biryani' };
  const bills = [
    bill('b1', `${DATE}T12:00:00.000Z`, [line('dosa', 2, 160)]),
    bill('b2', `${DATE}T13:00:00.000Z`, [line('dosa', 1, 80), line('biryani', 1, 220)]),
    bill('b3', `${DATE}T14:00:00.000Z`, [line('dosa', 3, 240)]),
    // different day — excluded
    bill('b4', '2026-11-26T12:00:00.000Z', [line('dosa', 5, 400)]),
    // unpaid — excluded
    bill('b5', `${DATE}T15:00:00.000Z`, [line('dosa', 9, 720)], 'open'),
  ];
  const rows = dailySales(bills, DATE, stationMap);
  const dosa = rows.find((r) => r.itemId === 'dosa');
  assert.ok(dosa, 'dosa row exists');
  assert.equal(dosa.station, 'tosa');
  assert.equal(dosa.qty, 6);
  assert.equal(dosa.revenueInr, 480);
  const biryani = rows.find((r) => r.itemId === 'biryani');
  assert.equal(biryani.station, 'biryani');
  assert.equal(biryani.qty, 1);
  assert.equal(biryani.revenueInr, 220);
});

test('cookStats aggregates dishes, average prep time and over-standard count', () => {
  const records = [
    { kind: 'prep-time', itemId: 'dosa', cookId: 'cook-a', startedAt: `${DATE}T10:00:00.000Z`, doneAt: `${DATE}T10:08:00.000Z`, minutes: 8, at: `${DATE}T10:08:00.000Z` },
    { kind: 'prep-time', itemId: 'dosa', cookId: 'cook-a', startedAt: `${DATE}T11:00:00.000Z`, doneAt: `${DATE}T11:12:00.000Z`, minutes: 12, at: `${DATE}T11:12:00.000Z` },
    { kind: 'prep-time', itemId: 'idli', cookId: 'cook-b', startedAt: `${DATE}T10:30:00.000Z`, doneAt: `${DATE}T10:35:00.000Z`, minutes: 5, at: `${DATE}T10:35:00.000Z` },
    // other day — excluded
    { kind: 'prep-time', itemId: 'dosa', cookId: 'cook-a', startedAt: '2026-11-26T10:00:00.000Z', doneAt: '2026-11-26T10:20:00.000Z', minutes: 20, at: '2026-11-26T10:20:00.000Z' },
  ];
  const stats = cookStats(records, DATE);
  const a = stats.find((s) => s.cookId === 'cook-a');
  assert.ok(a);
  assert.equal(a.dishes, 2);
  assert.equal(a.avgPrepMin, 10);
  // dosa standard is 10 min: 8 is within, 12 is over
  assert.equal(a.overStandard, 1);
  const b = stats.find((s) => s.cookId === 'cook-b');
  assert.equal(b.dishes, 1);
  assert.equal(b.avgPrepMin, 5);
  assert.equal(b.overStandard, 0);
});

test('stockUsage aggregates used and wasted quantities per ingredient for a day', () => {
  const movements = [
    { ingredientId: 'rice', kind: 'used', qty: 5, at: `${DATE}T12:00:00.000Z` },
    { ingredientId: 'rice', kind: 'used', qty: 3, at: `${DATE}T18:00:00.000Z` },
    { ingredientId: 'rice', kind: 'wasted', qty: 1, at: `${DATE}T19:00:00.000Z` },
    { ingredientId: 'oil', kind: 'wasted', qty: 0.5, at: `${DATE}T20:00:00.000Z` },
    { ingredientId: 'rice', kind: 'received', qty: 50, at: `${DATE}T09:00:00.000Z` },
    { ingredientId: 'rice', kind: 'used', qty: 99, at: '2026-11-26T12:00:00.000Z' },
  ];
  const rows = stockUsage(movements, DATE);
  const rice = rows.find((r) => r.ingredientId === 'rice');
  assert.equal(rice.usedQty, 8);
  assert.equal(rice.wastedQty, 1);
  const oil = rows.find((r) => r.ingredientId === 'oil');
  assert.equal(oil.usedQty, 0);
  assert.equal(oil.wastedQty, 0.5);
});

test('waitAccuracy compares the shown range with the actual ready time', () => {
  const inputs = [
    { orderId: 'o1', shownMin: 10, shownMax: 15, actualReadyMin: 12, at: `${DATE}T12:00:00.000Z` }, // within
    { orderId: 'o2', shownMin: 10, shownMax: 15, actualReadyMin: 15, at: `${DATE}T13:00:00.000Z` }, // within (inclusive max)
    { orderId: 'o3', shownMin: 10, shownMax: 15, actualReadyMin: 8, at: `${DATE}T14:00:00.000Z` },   // early
    { orderId: 'o4', shownMin: 10, shownMax: 15, actualReadyMin: 20, at: `${DATE}T15:00:00.000Z` },  // late
    { orderId: 'o5', shownMin: 10, shownMax: 15, actualReadyMin: 11, at: '2026-11-26T12:00:00.000Z' }, // other day
  ];
  const acc = waitAccuracy(inputs, DATE);
  assert.equal(acc.orders, 4);
  assert.equal(acc.withinRange, 2);
  assert.equal(acc.early, 1);
  assert.equal(acc.late, 1);
  assert.equal(acc.pctWithin, 50);
  // empty day -> zeroes, no division by zero
  const empty = waitAccuracy([], DATE);
  assert.deepEqual(empty, { orders: 0, withinRange: 0, early: 0, late: 0, pctWithin: 0 });
});

test('reports config round-trips through data/reports.json', () => {
  const dir = new URL('../data', import.meta.url).pathname;
  const config = loadReportsConfig(dir);
  assert.ok(Array.isArray(config.periods));
  assert.ok(config.dailyClose);
  const saved = saveReportsConfig({ ...defaultReportsConfig(), periods: [{ id: 'p1', label: 'Nov 2026', from: '2026-11-01', to: '2026-11-30' }] }, dir);
  assert.equal(saved.periods.length, 1);
  const reloaded = loadReportsConfig(dir);
  assert.equal(reloaded.periods[0].id, 'p1');
  // restore the shipped config
  saveReportsConfig(config, dir);
});
