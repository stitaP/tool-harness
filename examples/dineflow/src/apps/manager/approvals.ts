// US04112: Manager approval screen logic for voids and discounts.
// Plain ES module (no framework) matching the other app screens: it drives the
// ManagerApprovalGate (US0415) and writes every decision to the ApprovalAuditLog.

import {
  type ApprovalAction,
  ManagerApprovalGate,
} from '../../modules/managerApproval.ts';
import {
  ApprovalAuditLog,
  type ApprovalAuditRecord,
  recordManagerApproval,
} from '../../services/approvalAudit.ts';

export interface ApprovalScreenState {
  gate: ManagerApprovalGate;
  log: ApprovalAuditLog;
}

export function createApprovalScreen(gate: ManagerApprovalGate, log: ApprovalAuditLog): ApprovalScreenState {
  return { gate, log };
}

/** Manager approves (or rejects) a discount on a bill; the decision is audit-logged. */
export function approveDiscount(
  state: ApprovalScreenState,
  args: { billId: string; requestedBy: string; payload: Record<string, unknown>; pin: string; approver: string; note?: string },
) {
  return recordManagerApproval({
    gate: state.gate,
    log: state.log,
    action: 'discount' as ApprovalAction,
    billId: args.billId,
    requestedBy: args.requestedBy,
    payload: args.payload,
    pin: args.pin,
    approver: args.approver,
    note: args.note,
  });
}

/** Manager approves (or rejects) a void on a bill; the decision is audit-logged. */
export function approveVoid(
  state: ApprovalScreenState,
  args: { billId: string; requestedBy: string; amountMinor: number; reason: string; pin: string; approver: string; note?: string },
) {
  return recordManagerApproval({
    gate: state.gate,
    log: state.log,
    action: 'void' as ApprovalAction,
    billId: args.billId,
    requestedBy: args.requestedBy,
    payload: { amountMinor: args.amountMinor, reason: args.reason },
    pin: args.pin,
    approver: args.approver,
    note: args.note,
  });
}

/** Manager review: the audit trail for one bill, one action, one approver or a time range. */
export function reviewAudit(
  state: ApprovalScreenState,
  query: { billId?: string; action?: ApprovalAction; approver?: string; from?: string; to?: string } = {},
): ApprovalAuditRecord[] {
  return state.log.query(query);
}
