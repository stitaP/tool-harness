// US04110: cashier shift close and refund approval flow (epic MF041 / E2).
// Run: node --test tests/E2-G2-shift-close-refund.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { recordPayment, resetPayments } from '../src/modules/payments.ts';
import { ManagerApprovalGate } from '../src/modules/managerApproval.ts';
import { RefundApprovalService } from '../src/services/refundApproval.ts';
import { ShiftCloseScreen } from '../src/apps/cashier/shift-close.ts';

const DAY = '2026-11-26';
const PIN = '1234'; // test PIN; the real manager PIN is TODO_OWNER
const CASHIER = 'cashier-1';
const MANAGER = 'manager-1';

const BILL = { id: 'BILL-1', status: 'paid', total: 500 };
const findBill = (id) => (id === BILL.id ? BILL : undefined);

function seedPaidBill() {
  resetPayments();
  recordPayment({ billId: BILL.id, method: 'cash', amount: 300, billTotal: BILL.total, date: DAY });
  recordPayment({ billId: BILL.id, method: 'upi', amount: 200, billTotal: BILL.total, date: DAY });
}

function makeScreen() {
  const gate = new ManagerApprovalGate({ managerPin: PIN });
  const refunds = new RefundApprovalService(gate);
  const screen = new ShiftCloseScreen(refunds);
  return { gate, refunds, screen };
}

test('cashier can submit a refund request for a delivered (paid) bill', () => {
  seedPaidBill();
  const { refunds } = makeScreen();
  const res = refunds.requestRefund({
    billId: BILL.id,
    amountInr: 100,
    reason: 'customer returned a cold dish',
    requestedBy: CASHIER,
    findBill,
  });
  assert.equal(res.ok, true, res.errors.join('; '));
  assert.equal(res.value.status, 'pending');
  assert.equal(res.value.billId, BILL.id);
  assert.equal(res.value.amountInr, 100);
  assert.equal(res.value.requestedBy, CASHIER);
  assert.ok(res.value.approvalId.startsWith('AP-'));
  assert.equal(refunds.unresolvedRefunds().length, 1);
});

test('refund request is refused for an unknown or unpaid bill, overpayment, or missing reason', () => {
  seedPaidBill();
  const { refunds } = makeScreen();
  assert.equal(refunds.requestRefund({ billId: 'NOPE', amountInr: 10, reason: 'x', requestedBy: CASHIER, findBill }).ok, false);
  assert.equal(refunds.requestRefund({ billId: BILL.id, amountInr: 9999, reason: 'x', requestedBy: CASHIER, findBill }).ok, false);
  assert.equal(refunds.requestRefund({ billId: BILL.id, amountInr: 10, reason: '  ', requestedBy: CASHIER, findBill }).ok, false);
  assert.equal(refunds.requestRefund({ billId: BILL.id, amountInr: -5, reason: 'x', requestedBy: CASHIER, findBill }).ok, false);
  assert.equal(refunds.unresolvedRefunds().length, 0);
});

test('manager approves the refund with the PIN and the cashier sees the updated shift total', () => {
  seedPaidBill();
  const { refunds, screen } = makeScreen();
  const shift = screen.openShift(CASHIER);
  const req = refunds.requestRefund({ billId: BILL.id, amountInr: 100, reason: 'wrong order', requestedBy: CASHIER, findBill });
  assert.equal(req.ok, true);

  // Wrong PIN first: still pending.
  const bad = refunds.approveRefund({ id: req.value.id, pin: '0000', by: MANAGER });
  assert.equal(bad.ok, false);
  assert.equal(refunds.getRefund(req.value.id).status, 'pending');

  const approved = refunds.approveRefund({ id: req.value.id, pin: PIN, by: MANAGER });
  assert.equal(approved.ok, true, approved.errors.join('; '));
  assert.equal(approved.value.status, 'approved');
  assert.equal(approved.value.decidedBy, MANAGER);

  const processed = refunds.processRefund(req.value.id);
  assert.equal(processed.ok, true);
  assert.equal(processed.value.status, 'processed');

  const rec = screen.reconciliation(shift.id, DAY, [BILL.id]);
  assert.equal(rec.grossInr, 500);
  assert.equal(rec.refundsInr, 100);
  assert.equal(rec.netInr, 400);
  assert.equal(rec.byMethod.cashInr, 300);
  assert.equal(rec.byMethod.upiInr, 200);
  assert.equal(rec.unresolvedRefunds.length, 0);
});

test('manager can reject a refund request and it leaves the unresolved queue', () => {
  seedPaidBill();
  const { refunds } = makeScreen();
  const req = refunds.requestRefund({ billId: BILL.id, amountInr: 50, reason: 'no reason to refund', requestedBy: CASHIER, findBill });
  const rej = refunds.rejectRefund({ id: req.value.id, pin: PIN, by: MANAGER, note: 'bill was correct' });
  assert.equal(rej.ok, true);
  assert.equal(rej.value.status, 'rejected');
  assert.equal(refunds.unresolvedRefunds().length, 0);
  // A rejected refund cannot be processed.
  assert.equal(refunds.processRefund(req.value.id).ok, false);
});

test('shift close is blocked while an unresolved refund request exists', () => {
  seedPaidBill();
  const { refunds, screen } = makeScreen();
  const shift = screen.openShift(CASHIER);
  const req = refunds.requestRefund({ billId: BILL.id, amountInr: 100, reason: 'duplicate charge', requestedBy: CASHIER, findBill });
  assert.equal(req.ok, true);

  const blocked = screen.closeShift({ shiftId: shift.id, countedCashInr: 300 }, DAY, [BILL.id]);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.errors.some((e) => e.includes('unresolved refund')));
  assert.equal(screen.getShift(shift.id).status, 'open');

  // After the manager approves and it is processed, the close succeeds.
  refunds.approveRefund({ id: req.value.id, pin: PIN, by: MANAGER });
  refunds.processRefund(req.value.id);
  const closed = screen.closeShift({ shiftId: shift.id, countedCashInr: 300 }, DAY, [BILL.id]);
  assert.equal(closed.ok, true, closed.errors.join('; '));
  assert.equal(closed.shift.status, 'closed');
  assert.equal(closed.reconciliation.netInr, 400);
});

test('shift reconciliation shows cash, UPI, card and split totals and cash variance needs a note', () => {
  resetPayments();
  recordPayment({ billId: 'B-1', method: 'cash', amount: 200, billTotal: 200, date: DAY });
  recordPayment({ billId: 'B-2', method: 'upi', amount: 150, billTotal: 150, date: DAY });
  recordPayment({ billId: 'B-3', method: 'card', amount: 100, billTotal: 100, terminalRef: 'TEST-TERM-1', date: DAY });
  recordPayment({ billId: 'B-4', method: 'mixed', billTotal: 250, legs: [{ method: 'cash', amount: 100 }, { method: 'upi', amount: 150 }], date: DAY });
  const { screen } = makeScreen();
  const shift = screen.openShift(CASHIER);

  const rec = screen.reconciliation(shift.id, DAY, ['B-1', 'B-2', 'B-3', 'B-4'], 250);
  assert.equal(rec.grossInr, 700);
  assert.equal(rec.byMethod.cashInr, 300);
  assert.equal(rec.byMethod.upiInr, 300);
  assert.equal(rec.byMethod.cardInr, 100);
  assert.equal(rec.byMethod.splitInr, 250);
  assert.equal(rec.cash.status, 'short');
  assert.equal(rec.cash.varianceInr, -50);

  const noNote = screen.closeShift({ shiftId: shift.id, countedCashInr: 250 }, DAY, ['B-1', 'B-2', 'B-3', 'B-4']);
  assert.equal(noNote.ok, false);
  assert.ok(noNote.errors.some((e) => e.includes('reconciliation note')));

  const withNote = screen.closeShift({ shiftId: shift.id, countedCashInr: 250, reconciliationNote: 'two 50 INR notes stuck together, counted twice' }, DAY, ['B-1', 'B-2', 'B-3', 'B-4']);
  assert.equal(withNote.ok, true, withNote.errors.join('; '));
  assert.equal(withNote.shift.status, 'closed');
});
// US04110: cashier shift close and refund approval flow
