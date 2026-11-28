// US0418: owner dashboard day close and sales summary (epic MF041 / E2).
// Run: node --test tests/e2-s8-day-close.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  closeDay,
  getDayClose,
  gstIncluded,
  listDayCloses,
  reconcileCash,
  resetDayCloses,
  salesSummaryForDay,
} from '../src/modules/dayClose.ts';

const DAY = '2026-11-26';

function bill(id, total, status, createdAt = `${DAY}T12:00:00.000Z`) {
  return {
    id,
    type: 'dine-in',
    items: [{ itemId: 'A', name: 'Item A', quantity: 1, unitPrice: total, lineTotal: total }],
    subtotal: total,
    deliveryFee: 0,
    total,
    status,
    createdAt,
  };
}

function payment(id, billId, legs, createdAt = `${DAY}T12:30:00.000Z`) {
  const amount = legs.reduce((a, l) => a + l.amount, 0);
  return {
    id,
    billId,
    method: legs.length > 1 ? 'mixed' : legs[0].method,
    amount,
    status: 'paid',
    testMode: true,
    legs,
    createdAt,
  };
}

function setup() {
  resetDayCloses();
  const bills = [
    bill('B1', 236, 'paid'), // 200 + 18% GST
    bill('B2', 118, 'paid'),
    bill('B3', 100, 'open'),
    bill('B4', 50, 'cancelled'),
    bill('B5', 999, 'paid', '2026-11-25T10:00:00.000Z'), // previous day — excluded
  ];
  const payments = [
    payment('P1', 'B1', [{ method: 'cash', amount: 236 }]),
    payment('P2', 'B2', [
      { method: 'upi', amount: 100, reference: 'UTR111222333' },
      { method: 'card', amount: 18, terminalRef: 'CARD-1' },
    ]),
  ];
  return { bills, payments };
}

test('gstIncluded: GST inside a GST-inclusive amount (reused finance.ts helper)', () => {
  assert.equal(gstIncluded(118), 18);
  assert.equal(gstIncluded(236), 36);
  assert.equal(gstIncluded(0), 0);
});

test('salesSummaryForDay: bills, paid/pending counts, totals, GST and by-method split', () => {
  const { bills, payments } = setup();
  const s = salesSummaryForDay(DAY, bills, payments);
  assert.equal(s.date, DAY);
  assert.equal(s.bills, 4); // B5 is another day
  assert.equal(s.paidBills, 2);
  assert.equal(s.openBills, 1);
  assert.equal(s.cancelledBills, 1);
  assert.equal(s.grossInr, 354); // 236 + 118
  assert.equal(s.refundsInr, 0);
  assert.equal(s.netInr, 354);
  assert.equal(s.gstInr, 54); // 354 * 18 / 118
  assert.equal(s.pendingInr, 100);
  assert.deepEqual(s.byMethod, { cashInr: 236, upiInr: 100, cardInr: 18 });
});

test('reconcileCash: match, short and over', () => {
  const { payments } = setup();
  const match = reconcileCash(DAY, 236, payments);
  assert.equal(match.expectedInr, 236);
  assert.equal(match.varianceInr, 0);
  assert.equal(match.status, 'match');

  const short = reconcileCash(DAY, 200, payments);
  assert.equal(short.varianceInr, -36);
  assert.equal(short.status, 'short');

  const over = reconcileCash(DAY, 300, payments);
  assert.equal(over.varianceInr, 64);
  assert.equal(over.status, 'over');
});

test('closeDay: cash count + UPI matched against bank statement + sales summary, mismatches surfaced', () => {
  const { bills, payments } = setup();
  // Add a second UPI payment that the bank statement does NOT contain.
  payments.push(
    payment('P3', 'B3', [{ method: 'upi', amount: 100, reference: 'UTR999888777' }], `${DAY}T13:00:00.000Z`),
  );
  const statement = [
    'date,narration,utr,amount,type',
    `${DAY},UPI from customer,UTR111222333,100,credit`, // matches P2's UPI leg
    `${DAY},UPI from customer,UTR000111222,40,credit`, // no matching POS payment
  ].join('\n');

  const close = closeDay({
    date: DAY,
    bills,
    payments,
    cashCountInr: 200, // short by 36 vs POS cash legs
    statement,
    closedBy: 'owner-1',
  });

  assert.equal(close.date, DAY);
  assert.equal(close.testMode, true);
  assert.equal(close.closedBy, 'owner-1');

  // Sales summary from POS bills.
  assert.equal(close.sales.bills, 4);
  assert.equal(close.sales.paidBills, 2);
  assert.equal(close.sales.netInr, 354);
  assert.equal(close.sales.gstInr, 54);
  assert.deepEqual(close.sales.byMethod, { cashInr: 236, upiInr: 200, cardInr: 18 });

  // Cash count reconciliation.
  assert.equal(close.cash.expectedInr, 236);
  assert.equal(close.cash.countedInr, 200);
  assert.equal(close.cash.varianceInr, -36);
  assert.equal(close.cash.status, 'short');

  // UPI matched against the bank statement.
  assert.equal(close.upi.matchedCount, 1);
  assert.equal(close.upi.unmatchedCount, 1);
  assert.equal(close.upi.matchedInr, 100);
  assert.equal(close.upi.unmatchedInr, 100);
  assert.equal(close.upi.unmatchedStatementCredits.length, 1);
  assert.equal(close.upi.unmatchedStatementCredits[0].utr, 'UTR000111222');

  // Mismatches surfaced: cash short + unmatched UPI payment + unmatched bank credit.
  assert.equal(close.mismatches.length, 3);
  assert.ok(close.mismatches.some((m) => m.includes('cash short') && m.includes('-36')));
  assert.ok(close.mismatches.some((m) => m.includes('B3') && m.includes('UTR999888777')));
  assert.ok(close.mismatches.some((m) => m.includes('UTR000111222')));

  // Recorded and retrievable.
  assert.equal(listDayCloses().length, 1);
  assert.equal(getDayClose(DAY).date, DAY);
});

test('closeDay: clean close has no mismatches', () => {
  const { bills, payments } = setup();
  const statement = `${DAY},UPI from customer,UTR111222333,100,credit`;
  const close = closeDay({ date: DAY, bills, payments, cashCountInr: 236, statement });
  assert.equal(close.cash.status, 'match');
  assert.equal(close.upi.unmatchedCount, 0);
  assert.equal(close.upi.unmatchedStatementCredits.length, 0);
  assert.deepEqual(close.mismatches, []);
});

test('closeDay: requires a cash count', () => {
  const { bills, payments } = setup();
  assert.throws(() => closeDay({ date: DAY, bills, payments, statement: '' }), /cashCountInr/);
});
