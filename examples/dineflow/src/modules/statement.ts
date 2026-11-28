// US0417: bank-statement matching for UPI payments (epic MF041 / E2).
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 76: Day close: cash count, UPI matched against the bank statement.
//   line 125: UPI QR to own account, status checks, bank statement match —
//            `src/modules/statement.ts`.
//
// REUSE (owner's rule — copied and adapted, not rewritten):
//   <tool-harness>/examples/oat-and-ember-bakes/src/modules/statement.ts
//   (match UPI payments from the bank statement). The statement-line parsing
//   and the UTR/amount matching are kept; the input is adapted to DineFlow
//   payments (src/modules/payments.ts) and UPI test ledger (src/modules/upi.ts).
//
// TEST MODE: the "bank statement" here is a plain list of statement lines
// (CSV-ish text or objects). In test mode the confirmed UPI payments come
// from the in-memory test ledger; in production the statement file would be
// uploaded by the owner — no bank credentials are stored in this repository.

import { round2 } from './billing.ts';
import { isValidUtr, listTestUpiPayments } from './upi.ts';
import type { Payment } from './payments.ts';

// ---------------------------------------------------------------------------
// Bank statement lines
// ---------------------------------------------------------------------------

export interface StatementLine {
  /** Date of the credit (ISO string). */
  date: string;
  /** Narration / description from the bank. */
  narration: string;
  /** UTR when the bank line carries one. */
  utr?: string;
  amount: number;
  /** Credit (money in) or debit. UPI payments to the restaurant are credits. */
  type: 'credit' | 'debit';
}

/**
 * Parse a bank statement in the simple CSV shape the reused module used:
 *   date,narration,utr,amount,type
 * Blank lines and a header line are ignored. Amounts are absolute; the type
 * column decides credit/debit.
 */
export function parseStatement(text: string): StatementLine[] {
  const lines: StatementLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.toLowerCase().startsWith('date,')) continue;
    const [date, narration, utr, amountStr, type] = line.split(',');
    const amount = Number(amountStr);
    if (!date || !Number.isFinite(amount)) continue;
    lines.push({
      date: date.trim(),
      narration: (narration ?? '').trim(),
      utr: utr && utr.trim() ? utr.trim() : undefined,
      amount: round2(Math.abs(amount)),
      type: type && type.trim().toLowerCase() === 'debit' ? 'debit' : 'credit',
    });
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

export interface StatementMatch {
  paymentBillId: string;
  utr: string;
  amount: number;
  matched: boolean;
  statementLine?: StatementLine;
}

export interface StatementMatchResult {
  matches: StatementMatch[];
  unmatchedStatementCredits: StatementLine[];
  matchedCount: number;
  unmatchedCount: number;
}

/**
 * Match UPI payments against the bank statement (spec line 76, day close).
 * A payment matches a credit line when the UTR is equal and the amount is
 * equal (paise-rounded). Adapted from oat-and-ember-bakes statement.ts.
 */
export function matchStatement(
  upiPayments: Array<{ billId: string; amount: number; utr?: string }>,
  statement: StatementLine[],
): StatementMatchResult {
  const credits = statement.filter((l) => l.type === 'credit');
  const used = new Set<StatementLine>();
  const matches: StatementMatch[] = upiPayments.map((p) => {
    let statementLine: StatementLine | undefined;
    if (p.utr && isValidUtr(p.utr)) {
      statementLine = credits.find((l) => !used.has(l) && l.utr === p.utr && round2(l.amount) === round2(p.amount));
    }
    if (statementLine) used.add(statementLine);
    return {
      paymentBillId: p.billId,
      utr: p.utr ?? '',
      amount: round2(p.amount),
      matched: Boolean(statementLine),
      statementLine,
    };
  });
  const unmatchedStatementCredits = credits.filter((l) => !used.has(l));
  return {
    matches,
    unmatchedStatementCredits,
    matchedCount: matches.filter((m) => m.matched).length,
    unmatchedCount: matches.filter((m) => !m.matched).length,
  };
}

/**
 * Day-close UPI match for the POS: take the UPI legs of recorded payments
 * (or the test-mode UPI ledger) and match them against a statement.
 */
export function matchUpiPaymentsToStatement(payments: Payment[], statement: StatementLine | string): StatementMatchResult {
  const lines = typeof statement === 'string' ? parseStatement(statement) : statement;
  const upiPayments: Array<{ billId: string; amount: number; utr?: string }> = [];
  for (const p of payments) {
    for (const leg of p.legs) {
      if (leg.method === 'upi') upiPayments.push({ billId: p.billId, amount: leg.amount, utr: leg.reference });
    }
  }
  // In test mode also include the confirmed test-ledger entries (no screenshot UTR recorded).
  for (const t of listTestUpiPayments()) {
    if (!upiPayments.some((u) => u.billId === t.billId)) {
      upiPayments.push({ billId: t.billId, amount: t.amount, utr: t.utr });
    }
  }
  return matchStatement(upiPayments, lines);
}
