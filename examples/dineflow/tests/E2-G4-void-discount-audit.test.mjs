// US04112: Manager approval void and discount audit log (epic MF041 / E2).
// Run: node --test tests/E2-G4-void-discount-audit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { ManagerApprovalGate } from '../src/modules/managerApproval.ts';
import { ApprovalAuditLog, recordManagerApproval } from '../src/services/approvalAudit.ts';
import { approveDiscount, approveVoid, createApprovalScreen, reviewAudit } from '../src/apps/manager/approvals.ts';

const PIN = '1234'; // test PIN; the real manager PIN is TODO_OWNER
const CASHIER = 'cashier-1';
const MANAGER = 'manager-1'; // approver ID
const AT = '2026-11-26T10:00:00.000Z';

function makeEnv() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'us04112-audit-'));
  const gate = new ManagerApprovalGate({ managerPin: PIN });
  const log = new ApprovalAuditLog(dataDir);
  const screen = createApprovalScreen(gate, log);
  return { dataDir, gate, log, screen };
}

test('discount approval writes an immutable audit record with approver, timestamp and amount', () => {
  const { log, screen } = makeEnv();
  const res = approveDiscount(screen, {
    billId: 'BILL-101',
    requestedBy: CASHIER,
    payload: { kind: 'amount', amountMinor: 5000 },
    pin: PIN,
    approver: MANAGER,
    note: 'goodwill discount',
  });
  assert.equal(res.ok, true, res.errors.join('; '));
  assert.equal(res.audit.action, 'discount');
  assert.equal(res.audit.billId, 'BILL-101');
  assert.equal(res.audit.amountMinor, 5000);
  assert.equal(res.audit.approver, MANAGER);
  assert.equal(res.audit.requestedBy, CASHIER);
  assert.equal(res.audit.decision, 'approved');
  assert.equal(res.audit.seq, 1);

  // The record is queryable for manager review.
  const trail = reviewAudit(screen, { billId: 'BILL-101', action: 'discount' });
  assert.equal(trail.length, 1);
  assert.equal(trail[0].approver, MANAGER);
  assert.equal(trail[0].amountMinor, 5000);
  assert.equal(log.records.length, 1);
});

test('void approval writes an audit record when the void flow exists', () => {
  const { log, screen } = makeEnv();
  const res = approveVoid(screen, {
    billId: 'BILL-202',
    requestedBy: CASHIER,
    amountMinor: 12000,
    reason: 'wrong order entered',
    pin: PIN,
    approver: MANAGER,
  });
  assert.equal(res.ok, true, res.errors.join('; '));
  assert.equal(res.audit.action, 'void');
  assert.equal(res.audit.billId, 'BILL-202');
  assert.equal(res.audit.amountMinor, 12000);
  assert.equal(res.audit.approver, MANAGER);
  assert.equal(res.audit.decision, 'approved');

  const voids = reviewAudit(screen, { action: 'void' });
  assert.equal(voids.length, 1);
  assert.equal(voids[0].requestId, res.request.id);
  assert.equal(log.records.length, 1);
});

test('audit records persist to JSONL and replay on a new log instance (append-only)', () => {
  const { dataDir, screen } = makeEnv();
  recordManagerApproval({
    gate: screen.gate,
    log: screen.log,
    action: 'discount',
    billId: 'BILL-303',
    requestedBy: CASHIER,
    payload: { kind: 'percent', percent: 10 },
    pin: PIN,
    approver: MANAGER,
    at: AT,
  });
  const file = path.join(dataDir, 'approval-audit.jsonl');
  assert.ok(fs.existsSync(file));
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  const persisted = JSON.parse(lines[0]);
  assert.equal(persisted.action, 'discount');
  assert.equal(persisted.at, AT);
  assert.equal(persisted.approver, MANAGER);

  // A fresh log over the same folder replays the record and continues the seq.
  const reloaded = new ApprovalAuditLog(dataDir);
  assert.equal(reloaded.records.length, 1);
  assert.equal(reloaded.records[0].seq, 1);
  const again = recordManagerApproval({
    gate: screen.gate,
    log: reloaded,
    action: 'void',
    billId: 'BILL-303',
    requestedBy: CASHIER,
    payload: { amountMinor: 700, reason: 'duplicate line item' },
    pin: PIN,
    approver: MANAGER,
  });
  assert.equal(again.ok, true);
  assert.equal(again.audit.seq, 2);
});

test('rejected decisions are audit-logged too, and a wrong PIN writes no audit record', () => {
  const { log, screen } = makeEnv();
  const rejected = approveDiscount(screen, {
    billId: 'BILL-404',
    requestedBy: CASHIER,
    payload: { kind: 'percent', percent: 50 },
    pin: PIN,
    approver: MANAGER,
    note: 'rejected: exceeds policy',
  });
  // approveDiscount defaults to 'approved'; drive a rejection through the gate + log directly.
  assert.equal(rejected.ok, true);
  const req = screen.gate.request({
    action: 'void',
    billId: 'BILL-404',
    requestedBy: CASHIER,
    payload: { amountMinor: 100, reason: 'test' },
  });
  const denied = screen.gate.decide(req.value.id, PIN, 'rejected', MANAGER, 'no');
  assert.equal(denied.ok, true);
  const rec = log.record({ gate: screen.gate, requestId: req.value.id, decision: 'rejected', approver: MANAGER });
  assert.equal(rec.decision, 'rejected');
  assert.equal(rec.action, 'void');
  assert.equal(log.query({ approver: MANAGER }).length, 2);

  // Wrong PIN: gate refuses, nothing is written to the audit log.
  const before = log.records.length;
  const bad = screen.gate.request({
    action: 'discount',
    billId: 'BILL-404',
    requestedBy: CASHIER,
    payload: { kind: 'amount', amountMinor: 10 },
  });
  const wrongPin = screen.gate.decide(bad.value.id, '0000', 'approved', MANAGER);
  assert.equal(wrongPin.ok, false);
  assert.equal(log.records.length, before);
});

test('audit query filters by approver and time range for manager review', () => {
  const { screen } = makeEnv();
  approveDiscount(screen, {
    billId: 'BILL-505', requestedBy: CASHIER, payload: { kind: 'amount', amountMinor: 100 },
    pin: PIN, approver: MANAGER,
  });
  recordManagerApproval({
    gate: screen.gate, log: screen.log, action: 'void', billId: 'BILL-505',
    requestedBy: CASHIER, payload: { amountMinor: 200, reason: 'void' },
    pin: PIN, approver: 'manager-2', at: '2026-11-25T09:00:00.000Z',
  });
  assert.equal(reviewAudit(screen, { approver: MANAGER }).length, 1);
  assert.equal(reviewAudit(screen, { approver: 'manager-2' }).length, 1);
  assert.equal(reviewAudit(screen, { from: '2026-11-26T00:00:00.000Z' }).length, 1);
  assert.equal(reviewAudit(screen, { to: '2026-11-25T23:59:59.999Z' }).length, 1);
  assert.equal(reviewAudit(screen, {}).length, 2);
});
