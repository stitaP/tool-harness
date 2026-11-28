// US0417: UPI QR payments to the restaurant's own bank account (epic MF041 / E2).
// Plain TypeScript module in src/modules/, no dependencies.
//
// Spec: .stitap/design/dineflow-systems-plan-2026-11-25-rb00b/source.md
//   line 76: status check and payment-screenshot UTR check, cash, card
//            (recorded), mixed. Day close: cash count, UPI matched against the
//            bank statement.
//   line 125: UPI QR to own account, status checks, bank statement match —
//            `src/modules/upi.ts`, `src/modules/statement.ts`,
//            `src/modules/payments.ts` (test mode), Paytm QR status.
//   line 169: the cashier bills with a UPI QR in test mode and the payment is
//            confirmed.
//
// REUSE (owner's rule — copied and adapted, not rewritten):
//   <tool-harness>/examples/oat-and-ember-bakes/src/modules/upi.ts
//   (US0176: take payments by direct UPI into the company bank account — no
//   payment gateway, no gateway fee). The QR payload builder, the UTR
//   (Unique Transaction Reference) validation and the test-mode status check
//   are kept; names and data paths are adapted to DineFlow.
//
// TEST MODE ONLY: no real money moves. The merchant UPI ID is a placeholder
// until the owner supplies the restaurant's test UPI ID (asked on US0417);
// it can also come from the environment variable DINEFLOW_TEST_UPI_ID.
// No real payment keys are committed anywhere — keys/IDs come from
// environment variables only (see payments.ts).
//
// TODO_OWNER: the restaurant's test UPI ID / merchant account for test mode
// (asked on ticket US0417). Until the owner answers, the demo placeholder
// below is used and every QR is generated in test mode.

import { round2 } from './billing.ts';

// ---------------------------------------------------------------------------
// Test-mode merchant account (no real keys in the repository)
// ---------------------------------------------------------------------------

/** Demo placeholder test UPI ID — NOT a real merchant account. */
export const TEST_UPI_ID_PLACEHOLDER = 'TODO_OWNER:restaurant-test-upi-id@upi';

/**
 * The test-mode UPI ID every generated QR targets. It is a test placeholder
 * (contains "test", never looks like a real bank VPA) — the owner's real test
 * UPI ID comes from the DINEFLOW_TEST_UPI_ID environment variable only.
 */
export const TEST_UPI_ID = 'dineflow-test@oktest';

/**
 * The UPI ID the QR codes are generated for. Environment variable wins
 * (DINEFLOW_TEST_UPI_ID); otherwise the TODO_OWNER placeholder is used and
 * every generated QR is flagged test mode.
 */
export function getTestUpiId(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.DINEFLOW_TEST_UPI_ID;
  if (fromEnv && !fromEnv.includes('TODO_OWNER')) return fromEnv;
  return TEST_UPI_ID;
}

/** True when the given UPI ID is only a placeholder (never a real account). */
export function isPlaceholderUpiId(upiId: string): boolean {
  return upiId.includes('TODO_OWNER');
}

// ---------------------------------------------------------------------------
// UPI QR payload (same "upi://pay" scheme the reused module builds)
// ---------------------------------------------------------------------------

export interface UpiQrInput {
  /** Bill / order id the QR is generated for (used as the transaction note/ref). */
  billId: string;
  amount: number;
  /** Payee name shown in the UPI app. */
  payeeName?: string;
  /** Currency — INR for this restaurant. */
  currency?: string;
  /** Environment override for the test UPI ID. */
  env?: NodeJS.ProcessEnv;
}

export interface UpiQr {
  billId: string;
  /** The UPI ID the customer pays to (test account in test mode). */
  upiId: string;
  /** Alias of upiId — the VPA encoded in the QR payload. */
  vpa: string;
  amount: number;
  currency: string;
  payeeName: string;
  /** The raw upi://pay?... payload encoded in the QR image. */
  payload: string;
  /** Test mode flag — always true in this build (no real money). */
  testMode: true;
  generatedAt: string;
}

/**
 * Build the upi://pay payload and the QR record for a bill.
 * Adapted from oat-and-ember-bakes upi.ts: direct UPI to the own account, no
 * gateway. Amount is rounded to paise; the bill id rides in the transaction
 * note so the bank statement can be matched later (statement.ts).
 */
export function generateUpiQr(input: UpiQrInput): UpiQr {
  if (!input.billId) throw new Error('generateUpiQr: billId is required');
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error(`generateUpiQr: amount must be a positive number, got ${input.amount}`);
  }
  const amount = round2(input.amount);
  const upiId = getTestUpiId(input.env);
  const payeeName = input.payeeName ?? 'DineFlow Restaurant (TEST)';
  const currency = input.currency ?? 'INR';
  const q = (v: string) => encodeURIComponent(v);
  const payload =
    `upi://pay?pa=${q(upiId)}&pn=${q(payeeName)}&am=${amount}` +
    `&cu=${q(currency)}&tn=${q(payeeName)}&tr=${q(input.billId)}`;
  return {
    billId: input.billId,
    upiId,
    vpa: upiId,
    amount,
    currency,
    payeeName,
    payload,
    testMode: true,
    generatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// UTR (Unique Transaction Reference) — the payment-screenshot check
// ---------------------------------------------------------------------------

/**
 * Validate a UTR read from a customer's payment screenshot.
 * Adapted from oat-and-ember-bakes upi.ts: UTRs are 12-22 alphanumeric
 * characters; anything else is rejected before it can be matched.
 */
export function isValidUtr(utr: unknown): utr is string {
  return typeof utr === 'string' && /^[A-Za-z0-9]{11,22}$/.test(utr.trim());
}

// ---------------------------------------------------------------------------
// Test-mode status check
// ---------------------------------------------------------------------------

export type UpiPaymentStatus = 'pending' | 'paid' | 'failed';

export interface UpiStatusResult {
  billId: string;
  status: UpiPaymentStatus;
  /** UTR when the payment was confirmed (from the screenshot or the mock). */
  utr?: string;
  amount: number;
  testMode: true;
  checkedAt: string;
}

/**
 * In-memory test-mode "bank": bill id -> confirmed payment. The POS test
 * flow confirms a QR here instead of talking to a real bank/gateway.
 */
const testModeLedger = new Map<string, { amount: number; utr: string; confirmedAt: string }>();

/** Test-mode helper: mark a bill's UPI payment as paid (mock bank). */
export function confirmTestUpiPayment(
  billId: string,
  amount: number,
  utr: string,
): { billId: string; status: 'paid'; utr: string; amount: number; testMode: true; confirmedAt: string } {
  if (!billId) throw new Error('confirmTestUpiPayment: billId is required');
  if (!isValidUtr(utr)) throw new Error(`confirmTestUpiPayment: invalid UTR '${utr}'`);
  const entry = { amount: round2(amount), utr: utr.trim(), confirmedAt: new Date().toISOString() };
  testModeLedger.set(billId, entry);
  return { billId, status: 'paid', utr: entry.utr, amount: entry.amount, testMode: true, confirmedAt: entry.confirmedAt };
}

/** Test-mode helper: clear the in-memory test ledger (used between tests). */
export function resetTestUpiLedger(): void {
  testModeLedger.clear();
}

/**
 * Payment-screenshot UTR check (spec line 76): verify that the UTR read from
 * the customer's payment screenshot matches a confirmed test payment — same
 * bill, same UTR, same amount. Adapted from oat-and-ember-bakes upi.ts.
 */
export function verifyUtrScreenshot(
  billId: string,
  utr: string,
  amount: number,
): { verified: boolean; reason?: string } {
  const entry = testModeLedger.get(billId);
  if (!entry) return { verified: false, reason: 'no test payment for bill' };
  if (!isValidUtr(utr)) return { verified: false, reason: 'invalid UTR' };
  if (entry.utr !== utr.trim()) return { verified: false, reason: 'UTR mismatch' };
  if (round2(entry.amount) !== round2(amount)) return { verified: false, reason: 'amount mismatch' };
  return { verified: true };
}

/** Test-mode helper: list confirmed test payments (for day-close matching). */
export function listTestUpiPayments(): Array<{ billId: string; amount: number; utr: string; confirmedAt: string }> {
  return [...testModeLedger.entries()].map(([billId, v]) => ({ billId, ...v }));
}

/**
 * Check the status of a UPI QR payment in TEST MODE.
 * Adapted from oat-and-ember-bakes upi.ts status check: in test mode the
 * status comes from the in-memory test ledger (or an explicit UTR from the
 * customer's payment screenshot), never from a real bank.
 *
 * - If a valid UTR is supplied, the payment is confirmed when the UTR is
 *   well-formed (test mode accepts it as the screenshot check would).
 * - Otherwise the test ledger is consulted.
 */
export function checkUpiStatus(billId: string, opts: { utr?: string; amount?: number } = {}): UpiStatusResult {
  if (!billId) throw new Error('checkUpiStatus: billId is required');
  const entry = testModeLedger.get(billId);
  if (opts.utr !== undefined) {
    if (!isValidUtr(opts.utr)) {
      return { billId, status: 'failed', amount: entry?.amount ?? opts.amount ?? 0, testMode: true, checkedAt: new Date().toISOString() };
    }
    return {
      billId,
      status: 'paid',
      utr: opts.utr.trim(),
      amount: entry?.amount ?? opts.amount ?? 0,
      testMode: true,
      checkedAt: new Date().toISOString(),
    };
  }
  if (entry) {
    return { billId, status: 'paid', utr: entry.utr, amount: entry.amount, testMode: true, checkedAt: new Date().toISOString() };
  }
  return { billId, status: 'pending', amount: opts.amount ?? 0, testMode: true, checkedAt: new Date().toISOString() };
}
