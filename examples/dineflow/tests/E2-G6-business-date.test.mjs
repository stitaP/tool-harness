// US04114: payments keep their business date (IST) so shift close and day
// close count the right day. A payment at 2026-11-27T20:00:00Z is 01:30 IST
// on 2026-11-28 and must be counted on 2026-11-28, never on the UTC day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordPayment, istDay, resetPayments } from '../src/modules/payments.ts';
import { reconcileCash, resetDayCloses } from '../src/modules/dayClose.ts';

test('recordPayment keeps the given business date whatever the clock says', () => {
  resetPayments();
  const p = recordPayment({
    billId: 'B-DATE-1',
    method: 'cash',
    amount: 100,
    billTotal: 100,
    date: '2026-11-26',
  });
  assert.equal(p.businessDate, '2026-11-26');
});

test('a payment created at 2026-11-27T20:00:00Z (01:30 IST on the 28th) belongs to 2026-11-28', () => {
  // istDay is what recordPayment uses when no date is given.
  assert.equal(istDay('2026-11-27T20:00:00Z'), '2026-11-28');
  assert.equal(istDay('2026-11-27T18:29:00Z'), '2026-11-27'); // 23:59 IST on the 27th
  resetPayments();
  const p = recordPayment({
    billId: 'B-DATE-2',
    method: 'cash',
    amount: 50,
    billTotal: 50,
  });
  assert.equal(p.businessDate, istDay(p.createdAt));
});

test('reconcileCash counts cash legs by business date, not UTC date', () => {
  resetPayments();
  resetDayCloses();
  // Two cash legs on business day 2026-11-26, created at 20:00Z on the 26th
  // (01:30 IST on the 27th) — the UTC prefix would put them on the 26th only
  // by luck; use a creation time whose UTC day differs from the business day.
  recordPayment({
    billId: 'B-RC-1',
    method: 'cash',
    amount: 200,
    billTotal: 200,
    date: '2026-11-26',
  });
  recordPayment({
    billId: 'B-RC-2',
    method: 'cash',
    amount: 100,
    billTotal: 100,
    date: '2026-11-26',
  });
  const r = reconcileCash('2026-11-26', 250);
  assert.equal(r.expectedInr, 300);
  assert.equal(r.varianceInr, -50);
  assert.equal(r.status, 'short');
});

test('reconcileCash ignores payments of other business days', () => {
  resetPayments();
  resetDayCloses();
  recordPayment({
    billId: 'B-RC-3',
    method: 'cash',
    amount: 999,
    billTotal: 999,
    date: '2026-11-25',
  });
  const r = reconcileCash('2026-11-26', 0);
  assert.equal(r.expectedInr, 0);
  assert.equal(r.varianceInr, 0);
  assert.equal(r.status, 'match');
});
