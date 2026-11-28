// US0415: Discounts and complimentary items with manager approval.
// Check: node --test tests/e2-s5-manager-approval.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ManagerApprovalGate,
  APPROVAL_ACTIONS,
  isApprovalAction,
  validatePayload,
  DEFAULT_POLICY,
} from '../src/modules/managerApproval.ts';

// A fixed clock so expiry is deterministic in tests.
let tick = 0;
const now = () => new Date(Date.UTC(2026, 10, 26, 12, 0, 0) + tick++ * 1000);

const PIN = '9876'; // test PIN; the real one is a TODO_OWNER placeholder in the module

function gate() {
  return new ManagerApprovalGate({ managerPin: PIN }, now);
}

test('action model: discount and complimentary are approval actions', () => {
  assert.ok(APPROVAL_ACTIONS.includes('discount'));
  assert.ok(APPROVAL_ACTIONS.includes('complimentary'));
  assert.ok(isApprovalAction('discount'));
  assert.ok(isApprovalAction('complimentary'));
  assert.ok(!isApprovalAction('nonsense'));
});

test('cashier applies 10% discount without PIN: blocked, bill unchanged, nothing logged as applied', () => {
  const g = gate();
  const bill = { id: 'B-1', totalMinor: 50000, discountMinor: 0 };
  const res = g.applyDiscount(bill, 10, 'cashier-1');
  assert.equal(res.ok, false);
  assert.match(res.errors.join(' '), /blocked/);
  assert.equal(bill.totalMinor, 50000, 'bill total must not change without approval');
  assert.equal(bill.discountMinor, 0);
  assert.equal(
    g.auditLog.filter((e) => e.type === 'discount_applied').length,
    0,
    'no discount_applied audit event without approval',
  );
});

test('cashier marks a complimentary item without PIN: blocked', () => {
  const g = gate();
  const bill = { id: 'B-2', compedItemIds: [] };
  const res = g.applyComplimentary(bill, 'ITEM-7', 1, 'cashier-1');
  assert.equal(res.ok, false);
  assert.match(res.errors.join(' '), /blocked/);
  assert.deepEqual(bill.compedItemIds, []);
  assert.equal(g.auditLog.filter((e) => e.type === 'complimentary_applied').length, 0);
});

test('wrong manager PIN: not approved, and the gate locks after the retry limit', () => {
  const g = gate();
  const req = g.request({ action: 'discount', billId: 'B-3', requestedBy: 'cashier-1', payload: { kind: 'percent', percent: 10 } });
  assert.equal(req.ok, true);
  for (let i = 1; i <= DEFAULT_POLICY.maxPinAttempts; i++) {
    const d = g.decide(req.value.id, '0000', 'approved', 'manager-1');
    assert.equal(d.ok, false, `attempt ${i} with a wrong PIN must fail`);
    assert.match(d.errors.join(' '), /wrong manager PIN/);
  }
  const locked = g.decide(req.value.id, PIN, 'approved', 'manager-1');
  assert.equal(locked.ok, false, 'even the right PIN is refused once locked');
  assert.match(locked.errors.join(' '), /locked/);
  assert.equal(g.find(req.value.id).status, 'pending');
  assert.ok(g.auditLog.some((e) => e.type === 'pin_locked' && e.requestId === req.value.id));
});

test('manager approves a 10% discount via valid PIN: applied and approval logged for audit', () => {
  const g = gate();
  const bill = { id: 'B-4', totalMinor: 50000, discountMinor: 0 };
  const req = g.request({ action: 'discount', billId: bill.id, requestedBy: 'cashier-1', payload: { kind: 'percent', percent: 10 } });
  assert.equal(req.ok, true);
  assert.equal(g.find(req.value.id).status, 'pending');

  const decided = g.decide(req.value.id, PIN, 'approved', 'manager-1', 'happy hour');
  assert.equal(decided.ok, true);
  assert.equal(decided.value.status, 'approved');
  assert.equal(decided.value.decidedBy, 'manager-1');

  const applied = g.applyDiscount(bill, 10, 'cashier-1');
  assert.equal(applied.ok, true, applied.errors.join(' '));
  assert.equal(applied.value.discountMinor, 5000, '10% of 50000 minor units');
  assert.equal(applied.value.totalMinor, 45000);

  // Audit: the request, the grant and the application are all recorded.
  const types = g.auditLog.map((e) => e.type);
  assert.ok(types.includes('approval_requested'));
  assert.ok(types.includes('approval_granted'));
  assert.ok(types.includes('discount_applied'));
  const grant = g.auditLog.find((e) => e.type === 'approval_granted');
  assert.equal(grant.requestId, req.value.id);
  assert.equal(grant.action, 'discount');
  assert.equal(grant.billId, 'B-4');
  assert.equal(grant.actor, 'manager-1');
  const appliedEvent = g.auditLog.find((e) => e.type === 'discount_applied');
  assert.equal(appliedEvent.detail.approvedBy, 'manager-1');
  assert.equal(appliedEvent.detail.payload.percent, 10);
});

test('complimentary item with manager approval: applied and audited', () => {
  const g = gate();
  const bill = { id: 'B-5', compedItemIds: [] };
  const req = g.request({
    action: 'complimentary',
    billId: bill.id,
    requestedBy: 'cashier-2',
    payload: { itemId: 'ITEM-3', quantity: 2 },
  });
  assert.equal(req.ok, true);
  assert.equal(g.decide(req.value.id, PIN, 'approved', 'manager-2').ok, true);
  const res = g.applyComplimentary(bill, 'ITEM-3', 2, 'cashier-2');
  assert.equal(res.ok, true, res.errors.join(' '));
  assert.deepEqual(res.value.compedItemIds, ['ITEM-3', 'ITEM-3']);
  assert.ok(g.auditLog.some((e) => e.type === 'complimentary_applied' && e.action === 'complimentary'));
});

test('an approval expires after the TTL and can no longer be applied', () => {
  const g = new ManagerApprovalGate({ managerPin: PIN, approvalTtlMs: 1000 }, now);
  const bill = { id: 'B-6', totalMinor: 1000, discountMinor: 0 };
  const req = g.request({ action: 'discount', billId: bill.id, requestedBy: 'cashier-1', payload: { kind: 'percent', percent: 10 } });
  assert.equal(g.decide(req.value.id, PIN, 'approved', 'manager-1').ok, true);
  tick += 5; // move past the 1s TTL
  const res = g.applyDiscount(bill, 10, 'cashier-1');
  assert.equal(res.ok, false);
  assert.match(res.errors.join(' '), /expired/);
  assert.equal(bill.totalMinor, 1000);
  assert.ok(g.auditLog.some((e) => e.type === 'approval_expired'));
});

test('a rejected approval cannot be applied', () => {
  const g = gate();
  const bill = { id: 'B-7', totalMinor: 1000, discountMinor: 0 };
  const req = g.request({ action: 'discount', billId: bill.id, requestedBy: 'cashier-1', payload: { kind: 'percent', percent: 50 } });
  assert.equal(g.decide(req.value.id, PIN, 'rejected', 'manager-1', 'too much').ok, true);
  const res = g.applyDiscount(bill, 50, 'cashier-1');
  assert.equal(res.ok, false);
  assert.match(res.errors.join(' '), /rejected/);
  assert.equal(bill.totalMinor, 1000);
});

test('payload validation: discount percent bounds and complimentary itemId', () => {
  assert.deepEqual(validatePayload('discount', { kind: 'percent', percent: 10 }), []);
  assert.ok(validatePayload('discount', { kind: 'percent', percent: 0 }).length > 0);
  assert.ok(validatePayload('discount', { kind: 'percent', percent: 101 }).length > 0);
  assert.ok(validatePayload('discount', { kind: 'weird' }).length > 0);
  assert.deepEqual(validatePayload('complimentary', { itemId: 'X', quantity: 1 }), []);
  assert.ok(validatePayload('complimentary', { itemId: '', quantity: 1 }).length > 0);
  assert.ok(validatePayload('refund', { reason: '' }).length > 0);
});

test('the manager PIN stays a TODO_OWNER placeholder by default (never a real value in code)', () => {
  const g = new ManagerApprovalGate({}, now);
  assert.ok(g.pinIsPlaceholder, 'default PIN must be a marked placeholder');
  assert.ok(DEFAULT_POLICY.managerPin.startsWith('TODO_OWNER:'));
});
