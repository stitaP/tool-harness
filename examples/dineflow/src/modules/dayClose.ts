// US0418: owner dashboard day close and sales summary (epic MF041 / E2).
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 35: Owner / manager web dashboard includes "day close" and "reports".
//   line 76: Day close: cash count, UPI matched against the bank statement.
//
// REUSE (owner's rule — copied and adapted, not rewritten):
//   <tool-harness>/examples/oat-and-ember-bakes/src/modules/finance.ts
//   (dailySummary: orders, paid, pending, refunds, GST inside totals — the
//   gstIncluded() helper and the summary shape are kept, adapted to DineFlow
//   POS bills and payments).
// Reuses the already-built modules (do not rewrite):
//   src/modules/payments.ts  — listPayments(), PaymentRecord (cash/upi/card legs)
//   src/modules/statement.ts — matchUpiPaymentsToStatement() for the bank match
//   src/modules/billing.ts   — round2()
//
// TEST MODE: everything runs in test mode (payments.TEST_MODE). The "bank
// statement" is a plain CSV text or StatementLine[] supplied at close time;
// no bank credentials are stored in this repository.
//
// TODO_OWNER: whether the owner wants the sales summary split by cash/UPI/card
// (asked on ticket US0418). Until answered, the summary includes the
// by-method split (cashInr / upiInr / cardInr) in addition to the totals.

import { round2 } from './billing.ts';
// REUSE FIRST: gstIncluded() is imported from the copied finance.ts (owner's
// earlier project), not re-implemented here.
import { gstIncluded } from './finance.ts';
import { listPayments, istDay, type PaymentRecord } from './payments.ts';
import {
  matchUpiPaymentsToStatement,
  type StatementLine,
  type StatementMatchResult,
} from './statement.ts';
import type { Bill } from './orders.ts';

// ---------------------------------------------------------------------------
// Sales summary — adapted from oat-and-ember-bakes finance.ts dailySummary()
// ---------------------------------------------------------------------------

export interface SalesSummary {
  date: string;
  /** Total POS bills for the day. */
  bills: number;
  paidBills: number;
  openBills: number;
  cancelledBills: number;
  /** Sum of totals of paid bills (GST-inclusive). */
  grossInr: number;
  /** Refunds for the day. TODO_OWNER: the POS has no refund flow yet, so this
   *  is 0 until refunds land; kept in the shape of the reused dailySummary. */
  refundsInr: number;
  /** grossInr - refundsInr. */
  netInr: number;
  /** GST inside the net amount (prices are GST-inclusive). */
  gstInr: number;
  /** Total still pending on open bills. */
  pendingInr: number;
  /** Sales split by payment method (owner input TODO_OWNER, see header). */
  byMethod: { cashInr: number; upiInr: number; cardInr: number };
}

/** The GST inside a GST-inclusive amount — re-exported from finance.ts (reused). */
export { gstIncluded };

function dayPrefix(date: string): string {
  return date; // YYYY-MM-DD
}

/**
 * US04114: the business day of a payment — its recorded businessDate when
 * present, otherwise the Asia/Kolkata day of createdAt. Never the UTC date
 * prefix: a payment at 2026-11-27T20:00:00Z is 01:30 IST on 2026-11-28.
 */
function paymentBusinessDay(p: PaymentRecord): string {
  return p.businessDate ?? istDay(p.createdAt);
}

/**
 * Basic sales summary from POS bills and their payments for one day.
 * Adapted from finance.ts dailySummary(): orders -> bills, paid/pending
 * statuses come from the bill status, GST stays inside the totals.
 */
export function salesSummaryForDay(
  date: string,
  bills: Bill[],
  payments: PaymentRecord[] = listPayments(),
): SalesSummary {
  const day = bills.filter((b) => istDay(b.createdAt ?? '') === dayPrefix(date));
  const paid = day.filter((b) => b.status === 'paid');
  const open = day.filter((b) => b.status === 'open');
  const cancelled = day.filter((b) => b.status === 'cancelled');
  const grossInr = round2(paid.reduce((a, b) => a + b.total, 0));
  const refundsInr = 0; // TODO_OWNER: refund flow not built yet (see header)
  const netInr = round2(grossInr - refundsInr);
  const pendingInr = round2(open.reduce((a, b) => a + b.total, 0));

  const dayPayments = payments.filter((p) => paymentBusinessDay(p) === dayPrefix(date));
  const byMethod = { cashInr: 0, upiInr: 0, cardInr: 0 };
  for (const p of dayPayments) {
    for (const leg of p.legs) {
      if (leg.method === 'cash') byMethod.cashInr = round2(byMethod.cashInr + leg.amount);
      else if (leg.method === 'upi') byMethod.upiInr = round2(byMethod.upiInr + leg.amount);
      else if (leg.method === 'card') byMethod.cardInr = round2(byMethod.cardInr + leg.amount);
    }
  }

  return {
    date,
    bills: day.length,
    paidBills: paid.length,
    openBills: open.length,
    cancelledBills: cancelled.length,
    grossInr,
    refundsInr,
    netInr,
    gstInr: gstIncluded(netInr),
    pendingInr,
    byMethod,
  };
}

// ---------------------------------------------------------------------------
// Cash count reconciliation
// ---------------------------------------------------------------------------

export interface CashReconciliation {
  /** Cash the POS recorded for the day (sum of cash legs). */
  expectedInr: number;
  /** Cash physically counted at closing (owner input). */
  countedInr: number;
  /** countedInr - expectedInr; negative = short, positive = over. */
  varianceInr: number;
  status: 'match' | 'short' | 'over';
}

export function reconcileCash(date: string, countedInr: number, payments: PaymentRecord[] = listPayments()): CashReconciliation {
  const dayPayments = payments.filter((p) => paymentBusinessDay(p) === dayPrefix(date));
  let expectedInr = 0;
  for (const p of dayPayments) {
    for (const leg of p.legs) {
      if (leg.method === 'cash') expectedInr = round2(expectedInr + leg.amount);
    }
  }
  const varianceInr = round2(countedInr - expectedInr);
  return {
    expectedInr,
    countedInr: round2(countedInr),
    varianceInr,
    status: varianceInr === 0 ? 'match' : varianceInr < 0 ? 'short' : 'over',
  };
}

// ---------------------------------------------------------------------------
// Day close
// ---------------------------------------------------------------------------

export interface DayCloseInput {
  /** Day being closed, YYYY-MM-DD. */
  date: string;
  /** POS bills (all of them; the day's are picked by createdAt). */
  bills: Bill[];
  /** Recorded payments; defaults to the POS payment ledger. */
  payments?: PaymentRecord[];
  /** Cash physically counted at closing — owner input, never made up. */
  cashCountInr: number;
  /** Bank statement for the day: CSV text or parsed lines. */
  statement: StatementLine[] | string;
  closedBy?: string;
}

export interface UpiReconciliation extends StatementMatchResult {
  matchedInr: number;
  unmatchedInr: number;
}

export interface DayCloseRecord {
  date: string;
  sales: SalesSummary;
  cash: CashReconciliation;
  upi: UpiReconciliation;
  /** Human-readable list of every mismatch surfaced at close. */
  mismatches: string[];
  closedBy?: string;
  closedAt: string;
  testMode: true;
}

const dayCloses: DayCloseRecord[] = [];

/**
 * Close the day (spec line 76): cash count + UPI matched against the bank
 * statement + basic sales summary from POS bills. Every mismatch is surfaced
 * in `mismatches`.
 */
export function closeDay(input: DayCloseInput): DayCloseRecord {
  if (!input || !input.date) throw new Error('closeDay: date is required');
  if (typeof input.cashCountInr !== 'number' || !Number.isFinite(input.cashCountInr)) {
    throw new Error('closeDay: cashCountInr (cash counted at closing) is required');
  }
  const payments = input.payments ?? listPayments();
  const sales = salesSummaryForDay(input.date, input.bills, payments);
  const cash = reconcileCash(input.date, input.cashCountInr, payments);
  const upiMatch = matchUpiPaymentsToStatement(payments, input.statement);
  const upi: UpiReconciliation = {
    ...upiMatch,
    matchedInr: round2(upiMatch.matches.filter((m) => m.matched).reduce((a, m) => a + m.amount, 0)),
    unmatchedInr: round2(upiMatch.matches.filter((m) => !m.matched).reduce((a, m) => a + m.amount, 0)),
  };

  const mismatches: string[] = [];
  if (cash.status !== 'match') {
    mismatches.push(
      `cash ${cash.status}: expected INR ${cash.expectedInr} from POS cash legs, counted INR ${cash.countedInr} (variance ${cash.varianceInr})`,
    );
  }
  for (const m of upi.matches) {
    if (!m.matched) mismatches.push(`UPI payment for bill ${m.paymentBillId} (INR ${m.amount}, UTR ${m.utr || 'none'}) not found in the bank statement`);
  }
  for (const l of upi.unmatchedStatementCredits) {
    mismatches.push(`bank statement credit INR ${l.amount} (${l.narration || 'no narration'}${l.utr ? `, UTR ${l.utr}` : ''}) has no matching POS UPI payment`);
  }

  const record: DayCloseRecord = {
    date: input.date,
    sales,
    cash,
    upi,
    mismatches,
    closedBy: input.closedBy,
    closedAt: new Date().toISOString(),
    testMode: true,
  };
  dayCloses.push(record);
  return record;
}

export function listDayCloses(): DayCloseRecord[] {
  return [...dayCloses];
}

export function getDayClose(date: string): DayCloseRecord {
  const found = dayCloses.find((d) => d.date === date);
  if (!found) throw new Error(`no day close recorded for ${date}`);
  return found;
}

export function resetDayCloses(): void {
  dayCloses.length = 0;
}
