// US0417: POS payments — cash, card, UPI QR, and mixed — all in TEST MODE.
// Adapted from examples/oat-and-ember-bakes/src/modules/payments.ts (US01525:
// the company's own payment system, test mode only). No real money, no real keys.
//
// Security: no real payment keys are committed. Keys/IDs come from environment
// variables only; with none set we fall back to test placeholders.
//   DINEFLOW_TEST_UPI_ID   test UPI VPA of the restaurant test account (see upi.ts)
//   DINEFLOW_CARD_TERMINAL test card terminal id (recorded/manual terminal mode)
// TODO_OWNER: real test UPI ID / gateway test credentials are owner inputs;
// until provided, test placeholders are used and every payment is test mode.

export const TEST_MODE = true;

export function assertTestMode(): void {
  if (!TEST_MODE) {
    throw new Error('payments must run in test mode during build and testing');
  }
}

// ---------------------------------------------------------------------------
// Payment methods
// ---------------------------------------------------------------------------

export type PaymentMethod = 'cash' | 'card' | 'upi' | 'mixed';

export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'card', 'upi', 'mixed'];

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && (PAYMENT_METHODS as string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Bill helpers
// ---------------------------------------------------------------------------

export interface BillLike {
  id: string;
  subtotal?: number;
  tax?: number;
  discount?: number;
  total?: number;
  currency?: string;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function billTotal(bill: BillLike): number {
  if (typeof bill.total === 'number') return round2(bill.total);
  const subtotal = bill.subtotal ?? 0;
  const tax = bill.tax ?? 0;
  const discount = bill.discount ?? 0;
  return round2(subtotal + tax - discount);
}

export function isBillPaid(bill: BillLike, payments: PaymentRecord[]): boolean {
  const paid = payments
    .filter((p) => p.billId === bill.id)
    .reduce((sum, p) => sum + p.amount, 0);
  return round2(paid) >= billTotal(bill);
}

export function changeDueForCash(billAmount: number, tendered: number): number {
  return round2(Math.max(0, tendered - billAmount));
}

// ---------------------------------------------------------------------------
// Payment records (in-memory test ledger)
// ---------------------------------------------------------------------------

export type PaymentStatus = 'paid' | 'partial';

export interface PaymentLegInput {
  method: 'cash' | 'card' | 'upi';
  amount: number;
  tendered?: number;
  terminalRef?: string;
  reference?: string;
}

export interface PaymentLeg extends PaymentLegInput {
  method: 'cash' | 'card' | 'upi';
}

export interface PaymentRecord {
  id: string;
  billId: string;
  method: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  testMode: true;
  tendered?: number;
  change?: number;
  terminalRef?: string;
  reference?: string;
  legs: PaymentLeg[];
  receivedBy?: string;
  createdAt: string;
  /** Business day (YYYY-MM-DD) the payment belongs to, in Asia/Kolkata.
   *  Set from the caller's `date` when given, otherwise today's India date.
   *  Day close / shift close count payments by this field (US04114). */
  businessDate?: string;
}

/**
 * The calendar day (YYYY-MM-DD) of an ISO timestamp in Asia/Kolkata (IST).
 * Never use the UTC date prefix for business-day filtering: a payment at
 * 2026-11-27T20:00:00Z is 01:30 IST on 2026-11-28 (US04114).
 */
export function istDay(isoString: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(isoString));
}

export interface RecordPaymentInput {
  billId: string;
  method: PaymentMethod;
  /** Total of the bill being paid — used to decide paid vs partial and to
   *  reject overpayment. Required. */
  billTotal: number;
  amount?: number;
  tendered?: number;
  terminalRef?: string;
  reference?: string;
  legs?: PaymentLegInput[];
  receivedBy?: string;
  /** Business day (YYYY-MM-DD, Asia/Kolkata) this payment belongs to.
   *  Defaults to the current India date when not given (US04114). */
  date?: string;
}

const payments: PaymentRecord[] = [];
let seq = 0;

export function resetPayments(): void {
  payments.length = 0;
  seq = 0;
}

function nextId(): string {
  seq += 1;
  return `PAY-TEST-${String(seq).padStart(4, '0')}`;
}

function assertPositiveAmount(amount: number): void {
  if (typeof amount !== 'number' || Number.isNaN(amount) || amount <= 0) {
    throw new Error(`payment amount must be a positive number, got ${amount}`);
  }
}

function validateLeg(leg: PaymentLegInput): void {
  if (!isPaymentMethod(leg.method) || leg.method === 'mixed') {
    throw new Error(`mixed-payment leg method must be cash, card or upi, got ${leg.method}`);
  }
  assertPositiveAmount(leg.amount);
  if (leg.method === 'cash') {
    const tendered = leg.tendered ?? leg.amount;
    if (tendered < leg.amount) {
      throw new Error(`cash leg tendered ${tendered} is less than amount ${leg.amount}`);
    }
  }
  if (leg.method === 'card' && !leg.terminalRef) {
    throw new Error('card payment requires a terminal reference (recorded/manual terminal in test mode)');
  }
}

export function recordPayment(input: RecordPaymentInput): PaymentRecord {
  assertTestMode();
  if (!input || typeof input.billId !== 'string' || input.billId.length === 0) {
    throw new Error('recordPayment requires a non-empty billId');
  }
  if (!isPaymentMethod(input.method)) {
    throw new Error(`unknown payment method: ${input.method}`);
  }
  const total = round2(input.billTotal);
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error(`recordPayment requires a positive billTotal, got ${input.billTotal}`);
  }

  let legs: PaymentLeg[];
  let amount: number;

  if (input.method === 'mixed') {
    if (!Array.isArray(input.legs) || input.legs.length === 0) {
      throw new Error('mixed payment requires a non-empty legs array');
    }
    for (const leg of input.legs) validateLeg(leg);
    legs = input.legs.map((l) => ({ ...l }));
    amount = round2(legs.reduce((sum, l) => sum + l.amount, 0));
  } else {
    amount = round2(input.amount ?? 0);
    assertPositiveAmount(amount);
    const leg: PaymentLegInput = { method: input.method, amount };
    if (input.method === 'cash') {
      const tendered = input.tendered ?? amount;
      if (tendered < amount) {
        throw new Error(`cash tendered ${tendered} is less than payment amount ${amount}`);
      }
      leg.tendered = tendered;
    }
    if (input.method === 'card') {
      if (!input.terminalRef) {
        throw new Error('card payment requires a terminal reference (recorded/manual terminal in test mode)');
      }
      leg.terminalRef = input.terminalRef;
    }
    if (input.method === 'upi') {
      leg.reference = input.reference;
    }
    validateLeg(leg);
    legs = [leg];
  }

  // Payments for one bill must not exceed the bill total.
  const alreadyPaid = payments
    .filter((p) => p.billId === input.billId)
    .reduce((sum, p) => sum + p.amount, 0);
  if (round2(alreadyPaid + amount) > total) {
    throw new Error(`payment legs exceed the bill total (${round2(alreadyPaid + amount)} > ${total})`);
  }

  const status: PaymentStatus = round2(total - alreadyPaid - amount) <= 0.009 ? 'paid' : 'partial';

  const record: PaymentRecord = {
    id: nextId(),
    billId: input.billId,
    method: input.method,
    amount,
    status,
    testMode: true,
    legs,
    receivedBy: input.receivedBy,
    createdAt: new Date().toISOString(),
  };
  // US04114: keep the business date (IST) so day close / shift close count
  // the payment on the restaurant's business day, not the UTC day.
  record.businessDate = input.date ?? istDay(record.createdAt);
  if (input.method === 'cash') {
    record.tendered = input.tendered ?? amount;
    record.change = changeDueForCash(amount, record.tendered);
  }
  if (input.method === 'card') {
    record.terminalRef = input.terminalRef;
    record.reference = input.terminalRef;
  }
  if (input.method === 'upi') {
    record.reference = input.reference;
  }

  payments.push(record);
  return record;
}

export function getPayment(id: string): PaymentRecord {
  const found = payments.find((p) => p.id === id);
  if (!found) throw new Error(`no payment with id ${id}`);
  return found;
}

export function listPaymentsForBill(billId: string): PaymentRecord[] {
  return payments.filter((p) => p.billId === billId);
}

export function listPayments(): PaymentRecord[] {
  return [...payments];
}
