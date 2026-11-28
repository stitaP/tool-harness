// Refund approval service — cashier requests a refund, a manager approves or
// rejects it with the PIN through the existing ManagerApprovalGate (US0415),
// and only an approved refund is processed. REUSE FIRST: adapted from the
// refund approval flow in the owner's earlier project
// (oat-and-ember-bakes/apps/console/server.mjs, POST /api/refunds/request,
// /decide, /paid): capture -> decide (a rejection needs a note) -> execute
// with a settlement reference (UTR).

import {
  ManagerApprovalGate,
  type ApprovalRequest,
  type GateResult,
} from '../modules/managerApproval.ts';
import { listPaymentsForBill, type PaymentRecord } from '../modules/payments.ts';

export type RefundStatus = 'pending' | 'approved' | 'rejected' | 'processed';

export interface RefundRequest {
  id: string;
  billId: string;
  amountInr: number;
  reason: string;
  requestedBy: string;
  status: RefundStatus;
  approvalId: string;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
  createdAt: string;
}

export interface RefundRequestInput {
  billId: string;
  amountInr: number;
  reason: string;
  requestedBy: string;
  /** Optional bill lookup so the service can refuse refunds on unknown or
   *  unpaid bills. When omitted, only the payment ledger is checked. */
  findBill?: (billId: string) => { id: string; status: string; total: number } | undefined;
}

export interface RefundDecisionInput {
  id: string;
  pin: string;
  by: string;
  note?: string;
}

export interface RefundServiceResult {
  ok: boolean;
  errors: string[];
  value?: RefundRequest;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Refund approval flow on top of the manager approval gate. One service per
 * shift; the gate holds the PIN policy (TODO_OWNER: real manager PIN).
 */
export class RefundApprovalService {
  readonly gate: ManagerApprovalGate;
  readonly refunds: RefundRequest[] = [];
  private seq = 0;

  constructor(gate: ManagerApprovalGate = new ManagerApprovalGate()) {
    this.gate = gate;
  }

  /** Step 1: the cashier submits a refund request for a delivered (paid) bill. */
  requestRefund(input: RefundRequestInput): RefundServiceResult {
    const errors: string[] = [];
    if (!input || typeof input.billId !== 'string' || !input.billId.trim()) {
      errors.push('a bill id is required for a refund request');
    }
    if (typeof input.amountInr !== 'number' || Number.isNaN(input.amountInr) || input.amountInr <= 0) {
      errors.push(`refund amount must be a positive number, got ${input.amountInr}`);
    }
    if (typeof input.reason !== 'string' || !input.reason.trim()) {
      errors.push('a refund reason is required (owner input: refund request reason)');
    }
    if (typeof input.requestedBy !== 'string' || !input.requestedBy.trim()) {
      errors.push('the requesting cashier must be named');
    }
    if (errors.length) return { ok: false, errors };

    const billId = input.billId.trim();
    const amountInr = round2(input.amountInr);

    // A refund can only be requested for a bill that exists and was settled.
    if (input.findBill) {
      const bill = input.findBill(billId);
      if (!bill) errors.push(`no bill with id ${billId}`);
      else if (bill.status !== 'paid') errors.push(`bill ${billId} is ${bill.status}, only paid (delivered) bills can be refunded`);
      else if (amountInr > round2(bill.total)) errors.push(`refund ${amountInr} exceeds the bill total ${bill.total}`);
    }
    const paidSoFar = listPaymentsForBill(billId).reduce((s: number, p: PaymentRecord) => s + p.amount, 0);
    if (paidSoFar <= 0) errors.push(`bill ${billId} has no settled payments to refund`);
    else if (amountInr > round2(paidSoFar)) errors.push(`refund ${amountInr} exceeds the amount paid on bill ${billId} (${round2(paidSoFar)})`);
    if (errors.length) return { ok: false, errors };

    // Step 1 of the gate: register the approval request (action 'refund').
    const gateResult: GateResult<ApprovalRequest> = this.gate.request({
      action: 'refund',
      billId,
      requestedBy: input.requestedBy.trim(),
      payload: { amountInr, reason: input.reason.trim() },
    });
    if (!gateResult.ok || !gateResult.value) return { ok: false, errors: gateResult.errors };

    const r: RefundRequest = {
      id: `RF-${String(++this.seq).padStart(4, '0')}`,
      billId,
      amountInr,
      reason: input.reason.trim(),
      requestedBy: input.requestedBy.trim(),
      status: 'pending',
      approvalId: gateResult.value.id,
      createdAt: gateResult.value.createdAt,
    };
    this.refunds.push(r);
    return { ok: true, errors: [], value: { ...r } };
  }

  /** Step 2: a manager approves the refund with the PIN. */
  approveRefund(input: RefundDecisionInput): RefundServiceResult {
    return this.decide(input, 'approved');
  }

  /** Step 2: a manager rejects the refund with the PIN. */
  rejectRefund(input: RefundDecisionInput): RefundServiceResult {
    return this.decide(input, 'rejected');
  }

  private decide(input: RefundDecisionInput, decision: 'approved' | 'rejected'): RefundServiceResult {
    const r = this.refunds.find((x) => x.id === input.id);
    if (!r) return { ok: false, errors: [`no refund request with id ${input.id}`] };
    if (r.status !== 'pending') return { ok: false, errors: [`${r.id} is already ${r.status}`] };
    // From the reused flow: a rejection needs a note (server.mjs /api/refunds/decide).
    if (decision === 'rejected' && !(input.note ?? '').trim()) {
      return { ok: false, errors: ['a rejection needs a note'] };
    }
    const d = this.gate.decide(r.approvalId, input.pin, decision, input.by, input.note ?? '');
    if (!d.ok || !d.value) return { ok: false, errors: d.errors };
    r.status = decision;
    r.decidedBy = input.by;
    r.decidedAt = d.value.decidedAt;
    if (input.note) r.note = input.note;
    return { ok: true, errors: [], value: { ...r } };
  }

  /** Step 3: process an approved refund. From the reused flow
   *  (/api/refunds/paid) the money movement needs a settlement reference
   *  (the 12-digit UTR for UPI refunds). */
  processRefund(id: string, settlementRef?: string): RefundServiceResult {
    const r = this.refunds.find((x) => x.id === id);
    if (!r) return { ok: false, errors: [`no refund request with id ${id}`] };
    if (r.status !== 'approved') {
      return { ok: false, errors: [`refund ${id} must be manager-approved before processing (status: ${r.status})`] };
    }
    if (settlementRef !== undefined && !/^\d{12}$/.test(settlementRef)) {
      return { ok: false, errors: ['enter the 12-digit UTR of the refund sent'] };
    }
    r.status = 'processed';
    if (settlementRef !== undefined) r.note = `${r.note ? r.note + '; ' : ''}sent UTR ${settlementRef}`;
    return { ok: true, errors: [], value: { ...r } };
  }

  getRefund(id: string): RefundRequest {
    const r = this.refunds.find((x) => x.id === id);
    if (!r) throw new Error(`no refund request with id ${id}`);
    return { ...r };
  }

  listRefunds(): RefundRequest[] {
    return this.refunds.map((r) => ({ ...r }));
  }

  /** Refunds still awaiting a manager decision — these block shift close. */
  unresolvedRefunds(): RefundRequest[] {
    return this.refunds.filter((r) => r.status === 'pending').map((r) => ({ ...r }));
  }

  /** Approved-but-not-yet-processed refunds also block a clean close. */
  openRefunds(): RefundRequest[] {
    return this.refunds.filter((r) => r.status === 'pending' || r.status === 'approved').map((r) => ({ ...r }));
  }

  reset(): void {
    this.refunds.length = 0;
    this.seq = 0;
  }
}
