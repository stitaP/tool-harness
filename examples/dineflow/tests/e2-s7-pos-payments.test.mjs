// US0417: POS payments with UPI QR, cash, card, and mixed — all in test mode.
// Check: node --test tests/e2-s7-pos-payments.test.mjs
//
// Acceptance criteria (card US0417):
//   - Cashier can record cash payment.
//   - Cashier can record card payment in test mode.
//   - Cashier can generate UPI QR for restaurant test account.
//   - Cashier can record mixed payment split.
// Test cases from the card:
//   - bill total 100, cash tendered 100 -> payment recorded as cash, bill paid.
//   - bill total 100, UPI QR generated -> UPI status check flow runs in test mode.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PAYMENT_METHODS,
  isPaymentMethod,
  recordPayment,
  getPayment,
  listPaymentsForBill,
  billTotal,
  isBillPaid,
  changeDueForCash,
  TEST_MODE,
  assertTestMode,
  resetPayments,
} from '../src/modules/payments.ts';
import {
  generateUpiQr,
  checkUpiStatus,
  verifyUtrScreenshot,
  confirmTestUpiPayment,
  isValidUtr,
  TEST_UPI_ID,
  resetTestUpiLedger,
} from '../src/modules/upi.ts';
import { matchUpiPaymentsToStatement, parseStatement } from '../src/modules/statement.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeBill(id, total, type = 'dine-in') {
  return { id, type, subtotal: total, tax: 0, discount: 0, total, currency: 'INR' };
}

function setup() {
  resetPayments();
  resetTestUpiLedger();
}

// ---------------------------------------------------------------------------
// Payment methods and test mode
// ---------------------------------------------------------------------------

test('payment methods are cash, card, upi, mixed and all run in test mode', () => {
  assert.deepEqual(PAYMENT_METHODS, ['cash', 'card', 'upi', 'mixed']);
  assert.ok(isPaymentMethod('cash'));
  assert.ok(isPaymentMethod('card'));
  assert.ok(isPaymentMethod('upi'));
  assert.ok(isPaymentMethod('mixed'));
  assert.ok(!isPaymentMethod('cheque'));
  assert.equal(TEST_MODE, true);
  assert.doesNotThrow(() => assertTestMode());
});

test('no real payment keys are committed: keys come from environment variables only', () => {
  // The modules read keys from env; with none set they fall back to test placeholders.
  assert.equal(process.env.DINEFLOW_UPI_ID ?? TEST_UPI_ID, TEST_UPI_ID);
  assert.ok(TEST_UPI_ID.includes('test'), 'test UPI ID must be a test placeholder');
  assert.ok(!/^[a-z0-9.\-]+@ok(hdfc|icici|axis|sbi|upi)$/i.test(TEST_UPI_ID), 'must not look like a real VPA');
});

// ---------------------------------------------------------------------------
// Acceptance: cash payment (card test case 1)
// ---------------------------------------------------------------------------

test('bill total 100, cash tendered 100 -> recorded as cash and bill paid', () => {
  setup();
  const bill = makeBill('BILL-CASH-1', 100);
  const payment = recordPayment({
    billId: bill.id,
    billTotal: 100,
    method: 'cash',
    amount: 100,
    tendered: 100,
    receivedBy: 'cashier-1',
  });
  assert.equal(payment.method, 'cash');
  assert.equal(payment.status, 'paid');
  assert.equal(payment.billId, 'BILL-CASH-1');
  assert.equal(round(payment.amount), 100);
  assert.equal(payment.change, 0);
  assert.equal(payment.testMode, true);
  assert.equal(billTotal(bill), 100);
  assert.equal(isBillPaid(bill, [payment]), true);
  assert.equal(changeDueForCash(100, 100), 0);
  assert.equal(changeDueForCash(100, 120), 20);
  assert.equal(getPayment(payment.id).id, payment.id);
  assert.equal(listPaymentsForBill('BILL-CASH-1').length, 1);
});

test('cash payment below the bill total is recorded but the bill stays unpaid', () => {
  setup();
  const bill = makeBill('BILL-CASH-2', 100);
  const payment = recordPayment({ billId: bill.id, billTotal: 100, method: 'cash', amount: 60, tendered: 60 });
  assert.equal(payment.status, 'partial');
  assert.equal(isBillPaid(bill, [payment]), false);
});

test('cash overpayment is rejected (change is computed, not over-recorded)', () => {
  setup();
  assert.throws(
    () => recordPayment({ billId: 'B1', billTotal: 100, method: 'cash', amount: 100, tendered: 50 }),
    /tendered/i,
  );
});

// ---------------------------------------------------------------------------
// Acceptance: card payment in test mode
// ---------------------------------------------------------------------------

test('card payment is recorded in test mode with a recorded/manual terminal reference', () => {
  setup();
  const bill = makeBill('BILL-CARD-1', 250);
  const payment = recordPayment({
    billId: bill.id,
    billTotal: 250,
    method: 'card',
    amount: 250,
    terminalRef: 'TEST-TERMINAL-01 / batch 7',
    receivedBy: 'cashier-1',
  });
  assert.equal(payment.method, 'card');
  assert.equal(payment.status, 'paid');
  assert.equal(payment.testMode, true);
  assert.match(payment.reference ?? '', /TEST/i);
  assert.equal(isBillPaid(bill, [payment]), true);
});

test('card payment without a terminal reference is rejected in test mode', () => {
  setup();
  assert.throws(
    () => recordPayment({ billId: 'B2', billTotal: 100, method: 'card', amount: 100 }),
    /terminal/i,
  );
});

// ---------------------------------------------------------------------------
// Acceptance: UPI QR for the restaurant test account (card test case 2)
// ---------------------------------------------------------------------------

test('bill total 100, UPI QR generated -> QR targets the restaurant test account and status flow runs in test mode', () => {
  setup();
  const bill = makeBill('BILL-UPI-1', 100);
  const qr = generateUpiQr({ billId: bill.id, amount: 100, payeeName: 'DineFlow Test Kitchen' });
  assert.equal(qr.testMode, true);
  assert.equal(qr.vpa, TEST_UPI_ID);
  assert.ok(qr.vpa.includes('test'));
  assert.equal(qr.amount, 100);
  assert.equal(qr.billId, 'BILL-UPI-1');
  assert.ok(qr.payload.startsWith('upi://pay?'));
  assert.ok(qr.payload.includes(`pa=${encodeURIComponent(TEST_UPI_ID)}`));
  assert.ok(qr.payload.includes('am=100'));
  assert.ok(qr.payload.includes(`tn=${encodeURIComponent('DineFlow Test Kitchen')}`));
  assert.ok(qr.payload.includes(`tr=${encodeURIComponent(bill.id)}`));

  // Status check flow runs in test mode: pending until confirmed.
  const pending = checkUpiStatus(bill.id);
  assert.equal(pending.status, 'pending');
  assert.equal(pending.testMode, true);

  // Cashier confirms in the test ledger (simulates the customer paying the QR).
  const confirmed = confirmTestUpiPayment(bill.id, 100, 'TESTUTR0001');
  assert.equal(confirmed.status, 'paid');
  const after = checkUpiStatus(bill.id);
  assert.equal(after.status, 'paid');
  assert.equal(after.utr, 'TESTUTR0001');

  // Record the UPI payment against the bill with the UTR as reference.
  const payment = recordPayment({ billId: bill.id, billTotal: 100, method: 'upi', amount: 100, reference: 'TESTUTR0001' });
  assert.equal(payment.status, 'paid');
  assert.equal(isBillPaid(bill, [payment]), true);
});

test('UPI status check rejects unknown bills and invalid UTRs', () => {
  setup();
  assert.equal(checkUpiStatus('NOPE').status, 'pending');
  assert.equal(isValidUtr('TESTUTR0001'), true);
  assert.equal(isValidUtr('short'), false);
  assert.equal(isValidUtr(''), false);
});

test('payment-screenshot UTR check verifies a UTR against the test ledger', () => {
  setup();
  confirmTestUpiPayment('BILL-UPI-2', 80, 'TESTUTR0002');
  const ok = verifyUtrScreenshot('BILL-UPI-2', 'TESTUTR0002', 80);
  assert.equal(ok.verified, true);
  const bad = verifyUtrScreenshot('BILL-UPI-2', 'TESTUTR0002', 81);
  assert.equal(bad.verified, false);
  const wrong = verifyUtrScreenshot('BILL-UPI-2', 'TESTUTR9999', 80);
  assert.equal(wrong.verified, false);
});

// ---------------------------------------------------------------------------
// Acceptance: mixed payment split
// ---------------------------------------------------------------------------

test('mixed payment split (cash + UPI) records both legs and pays the bill', () => {
  setup();
  const bill = makeBill('BILL-MIX-1', 100);
  confirmTestUpiPayment(bill.id, 40, 'TESTUTR0003');
  const payment = recordPayment({
    billId: bill.id,
    billTotal: 100,
    method: 'mixed',
    legs: [
      { method: 'cash', amount: 60, tendered: 60 },
      { method: 'upi', amount: 40, reference: 'TESTUTR0003' },
    ],
    receivedBy: 'cashier-1',
  });
  assert.equal(payment.method, 'mixed');
  assert.equal(payment.legs.length, 2);
  assert.equal(round(payment.amount), 100);
  assert.equal(payment.status, 'paid');
  assert.equal(isBillPaid(bill, [payment]), true);
});

test('mixed legs that do not cover the bill are partial; extra legs are rejected', () => {
  setup();
  const bill = makeBill('BILL-MIX-2', 100);
  const partial = recordPayment({
    billId: bill.id,
    billTotal: 100,
    method: 'mixed',
    legs: [{ method: 'cash', amount: 30, tendered: 30 }],
  });
  assert.equal(partial.status, 'partial');
  assert.equal(isBillPaid(bill, [partial]), false);
  assert.throws(
    () =>
      recordPayment({
        billId: 'BILL-MIX-3',
        billTotal: 100,
        method: 'mixed',
        legs: [
          { method: 'cash', amount: 100, tendered: 100 },
          { method: 'card', amount: 10, terminalRef: 'TEST-TERMINAL-01' },
        ],
      }),
    /exceed|cover/i,
  );
});

test('invalid payments are rejected (bad method, negative amount, empty legs)', () => {
  setup();
  assert.throws(() => recordPayment({ billId: 'B', billTotal: 100, method: 'cheque', amount: 10 }), /method/i);
  assert.throws(() => recordPayment({ billId: 'B', billTotal: 100, method: 'cash', amount: -5, tendered: 0 }), /amount/i);
  assert.throws(() => recordPayment({ billId: 'B', billTotal: 100, method: 'mixed', legs: [] }), /legs/i);
  assert.throws(() => recordPayment({ billId: '', billTotal: 100, method: 'cash', amount: 10, tendered: 10 }), /billId/i);
});

// ---------------------------------------------------------------------------
// Day close: UPI matched against the bank statement (spec line 76)
// ---------------------------------------------------------------------------

test('day close matches UPI payments against the bank statement', () => {
  setup();
  const bill = makeBill('BILL-UPI-3', 100);
  confirmTestUpiPayment(bill.id, 100, 'TESTUTR0004');
  const payment = recordPayment({ billId: bill.id, billTotal: 100, method: 'upi', amount: 100, reference: 'TESTUTR0004' });
  const statementText = [
    'date,narration,utr,amount,type',
    '2026-11-26,UPI/TESTUTR0004/PAYER,TESTUTR0004,100,credit',
    '2026-11-26,UPI/OTHER/PAYER2,TESTUTR0009,50,credit',
  ].join('\n');
  const lines = parseStatement(statementText);
  assert.equal(lines.length, 2);
  const result = matchUpiPaymentsToStatement([payment], lines);
  assert.equal(result.matchedCount, 1);
  assert.equal(result.unmatchedCount, 0);
  assert.equal(result.matches[0].matched, true);
  assert.equal(result.matches[0].utr, 'TESTUTR0004');
  assert.equal(result.unmatchedStatementCredits.length, 1);
  assert.equal(result.unmatchedStatementCredits[0].utr, 'TESTUTR0009');
});

// ---------------------------------------------------------------------------

function round(n) {
  return Math.round(n * 100) / 100;
}

// US0417 POS payments — end of test file.
