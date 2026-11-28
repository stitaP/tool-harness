// Cashier shift close screen logic — refund requests plus shift reconciliation
// (cash / UPI / card / split) and the guarded shift close. REUSE FIRST:
// reconciliation shapes and the cash-count check come from
// src/modules/dayClose.ts (US0418, itself adapted from the owner's earlier
// project oat-and-ember-bakes/src/modules/finance.ts), the refund approval
// flow from src/services/refundApproval.ts (adapted from
// oat-and-ember-bakes/apps/console/server.mjs).

import { listPayments, type PaymentRecord } from '../../modules/payments.ts';
import { reconcileCash, type CashReconciliation } from '../../modules/dayClose.ts';
import { gstIncluded } from '../../modules/finance.ts';
import {
  RefundApprovalService,
  type RefundRequest,
} from '../../services/refundApproval.ts';

export interface Shift {
  id: string;
  cashierId: string;
  openedAt: string;
  closedAt?: string;
  status: 'open' | 'closed';
}

export interface ShiftReconciliation {
  shiftId: string;
  billsClosed: number;
  grossInr: number;
  gstInsideInr: number;
  refundsInr: number;
  netInr: number;
  byMethod: { cashInr: number; upiInr: number; cardInr: number; splitInr: number };
  cash: CashReconciliation;
  unresolvedRefunds: RefundRequest[];
}

export interface CloseShiftInput {
  shiftId: string;
  countedCashInr: number;
  /** Required when cash does not match or any refund is unresolved. */
  reconciliationNote?: string;
}

export interface CloseShiftResult {
  ok: boolean;
  errors: string[];
  shift?: Shift;
  reconciliation?: ShiftReconciliation;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * The cashier shift-close screen. Holds the open shifts, computes the
 * reconciliation summary from the POS payment ledger, and closes a shift only
 * when no refund request is unresolved (or a manual reconciliation note is
 * given for a cash discrepancy).
 */
export class ShiftCloseScreen {
  readonly refunds: RefundApprovalService;
  readonly shifts: Shift[] = [];
  private seq = 0;

  constructor(refunds: RefundApprovalService = new RefundApprovalService()) {
    this.refunds = refunds;
  }

  /** Open a shift for a cashier. TODO_OWNER: the real cashier shift ID comes
   *  from the owner's roster; a generated id is used until then. */
  openShift(cashierId: string, shiftId?: string, now = new Date()): Shift {
    if (!cashierId || !cashierId.trim()) throw new Error('a cashier id is required to open a shift');
    const shift: Shift = {
      id: shiftId ?? `SHIFT-${String(++this.seq).padStart(4, '0')}`, // TODO_OWNER: cashier shift ID
      cashierId: cashierId.trim(),
      openedAt: now.toISOString(),
      status: 'open',
    };
    this.shifts.push(shift);
    return { ...shift };
  }

  getShift(shiftId: string): Shift {
    const s = this.shifts.find((x) => x.id === shiftId);
    if (!s) throw new Error(`no shift with id ${shiftId}`);
    return { ...s };
  }

  /** Reconciliation summary for the shift: bills closed, refunds, and the
   *  cash / UPI / card / split totals from the payment ledger. */
  reconciliation(shiftId: string, date: string, billsClosed: string[] = [], countedCashInr?: number): ShiftReconciliation {
    const shift = this.getShift(shiftId);
    if (shift.status !== 'open') throw new Error(`shift ${shiftId} is already closed`);

    const payments: PaymentRecord[] = listPayments();
    const byMethod = { cashInr: 0, upiInr: 0, cardInr: 0, splitInr: 0 };
    let grossInr = 0;
    for (const p of payments) {
      if (billsClosed.length && !billsClosed.includes(p.billId)) continue;
      grossInr = round2(grossInr + p.amount);
      if (p.method === 'mixed') byMethod.splitInr = round2(byMethod.splitInr + p.amount);
      for (const leg of p.legs) {
        if (leg.method === 'cash') byMethod.cashInr = round2(byMethod.cashInr + leg.amount);
        else if (leg.method === 'upi') byMethod.upiInr = round2(byMethod.upiInr + leg.amount);
        else if (leg.method === 'card') byMethod.cardInr = round2(byMethod.cardInr + leg.amount);
      }
    }

    const refundsInr = round2(
      this.refunds.listRefunds()
        .filter((r) => r.status === 'approved' || r.status === 'processed')
        .reduce((s, r) => s + r.amountInr, 0),
    );
    const netInr = round2(grossInr - refundsInr);
    // Prices include 18% GST (finance.ts, reused from the owner's earlier
    // project): the GST inside the shift gross is gross × 18 / 118.
    const gstInsideInr = round2(gstIncluded(grossInr));

    const cash = reconcileCash(date, countedCashInr ?? byMethod.cashInr, payments);
    const unresolvedRefunds = this.refunds.unresolvedRefunds();

    return {
      shiftId,
      billsClosed: billsClosed.length,
      grossInr,
      gstInsideInr,
      refundsInr,
      netInr,
      byMethod,
      cash,
      unresolvedRefunds,
    };
  }

  /** Close the shift. Blocked while any refund request is unresolved; a cash
   *  discrepancy needs a manual reconciliation note. */
  closeShift(input: CloseShiftInput, date: string, billsClosed: string[] = []): CloseShiftResult {
    const errors: string[] = [];
    let shift: Shift;
    try {
      shift = this.getShift(input.shiftId);
    } catch (e) {
      return { ok: false, errors: [(e as Error).message] };
    }
    if (shift.status !== 'open') return { ok: false, errors: [`shift ${input.shiftId} is already closed`] };

    const rec = this.reconciliation(input.shiftId, date, billsClosed, input.countedCashInr);

    if (rec.unresolvedRefunds.length > 0) {
      errors.push(
        `shift close blocked: ${rec.unresolvedRefunds.length} unresolved refund request(s): ` +
          rec.unresolvedRefunds.map((r) => r.id).join(', '),
      );
    }
    if (rec.cash.status !== 'match' && !(input.reconciliationNote ?? '').trim()) {
      errors.push(
        `cash ${rec.cash.status} by ${rec.cash.varianceInr} INR: a manual reconciliation note is required to close`,
      );
    }
    if (errors.length) return { ok: false, errors, reconciliation: rec };

    shift.status = 'closed';
    shift.closedAt = new Date().toISOString();
    return { ok: true, errors: [], shift: { ...shift }, reconciliation: rec };
  }

  reset(): void {
    this.shifts.length = 0;
    this.seq = 0;
    this.refunds.reset();
  }
}
