// US04111 — Takeaway counter bill service (epic MF041 / E2).
// Standalone counter-bill flow for off-premise (takeaway) orders:
//   1. create takeaway counter bill
//   2. capture payment (test mode) and generate the GST invoice
//   3. link pickup / delivery fulfilment status
// Reuses src/modules/payments.ts (US0417) and src/modules/gstInvoice.ts (US0416).

import {
  recordPayment,
  isPaymentMethod,
  isBillPaid,
  listPaymentsForBill,
  resetPayments,
  round2,
  type PaymentMethod,
  type PaymentRecord,
  type PaymentLegInput,
} from '../modules/payments.ts';
import {
  generateInvoice,
  financialYearFor,
  invoiceNumberFor,
  gstBreakup,
  type GstInvoice,
} from '../modules/gstInvoice.ts';

/** The Bill shape expected by gstInvoice.generateInvoice (US0412/US0414 Bill). */
type Bill = Parameters<typeof generateInvoice>[0]['bill'];

export type TakeawayCustomerType = 'walk-in' | 'regular' | 'online';
export const TAKEAWAY_CUSTOMER_TYPES: TakeawayCustomerType[] = ['walk-in', 'regular', 'online'];

export type FulfilmentStatus = 'pending' | 'ready' | 'pickup' | 'delivery';
export const FULFILMENT_STATUSES: FulfilmentStatus[] = ['pending', 'ready', 'pickup', 'delivery'];

export interface TakeawayItemInput {
  itemId: string;
  name: string;
  qty: number;
  price: number;
}

export interface TakeawayBill extends Bill {
  customerType: TakeawayCustomerType;
  fulfilmentStatus: FulfilmentStatus;
  createdBy?: string;
  createdAt: string;
  invoice?: GstInvoice;
}

export interface CreateTakeawayBillInput {
  id?: string;
  orderId?: string;
  items: TakeawayItemInput[];
  customerType?: TakeawayCustomerType;
  /** Delivery fee applies when the takeaway is handed to a delivery partner. */
  deliveryFee?: number;
  createdBy?: string;
}

export interface CapturePaymentInput {
  method: PaymentMethod;
  amount?: number;
  tendered?: number;
  terminalRef?: string;
  reference?: string;
  legs?: PaymentLegInput[];
  receivedBy?: string;
}

// ---------------------------------------------------------------------------
// In-memory takeaway bill ledger (test-mode, like payments.ts)
// ---------------------------------------------------------------------------

const bills = new Map<string, TakeawayBill>();
const invoiceSequences: Record<string, number> = {};
let billSeq = 0;

function nextBillId(): string {
  billSeq += 1;
  return `TB-${String(billSeq).padStart(4, '0')}`;
}

export function resetTakeawayBills(): void {
  bills.clear();
  billSeq = 0;
  for (const key of Object.keys(invoiceSequences)) delete invoiceSequences[key];
  resetPayments();
}

export function listTakeawayBills(): TakeawayBill[] {
  return [...bills.values()];
}

export function getTakeawayBill(billId: string): TakeawayBill {
  const bill = bills.get(billId);
  if (!bill) throw new Error(`takeaway bill not found: ${billId}`);
  return bill;
}

/** Undo support (card "HOW TO UNDO IT"): delete a temporary counter bill. */
export function deleteTakeawayBill(billId: string): boolean {
  return bills.delete(billId);
}

// ---------------------------------------------------------------------------
// Step 1 — create the takeaway counter bill
// ---------------------------------------------------------------------------

export function createTakeawayBill(input: CreateTakeawayBillInput): TakeawayBill {
  if (!input || !Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('createTakeawayBill requires a non-empty items array');
  }
  for (const item of input.items) {
    if (!item.itemId || typeof item.itemId !== 'string') throw new Error('each item needs an itemId');
    if (!Number.isFinite(item.qty) || item.qty <= 0) throw new Error(`item ${item.itemId} qty must be positive`);
    if (!Number.isFinite(item.price) || item.price < 0) throw new Error(`item ${item.itemId} price must be >= 0`);
  }
  const customerType: TakeawayCustomerType = input.customerType ?? 'walk-in';
  if (!TAKEAWAY_CUSTOMER_TYPES.includes(customerType)) {
    throw new Error(`unknown customer type: ${customerType}`);
  }
  const items = input.items.map((it) => ({
    itemId: it.itemId,
    name: it.name,
    qty: it.qty,
    unitPrice: round2(it.price),
    lineTotal: round2(it.qty * it.price),
  }));
  const subtotal = round2(items.reduce((sum, l) => sum + l.lineTotal, 0));
  const deliveryFee = round2(input.deliveryFee ?? 0);
  const bill = {
    id: input.id ?? nextBillId(),
    orderId: input.orderId,
    type: 'takeaway',
    items,
    subtotal,
    deliveryFee,
    discount: 0,
    customerType,
    fulfilmentStatus: 'pending' as FulfilmentStatus,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  } as TakeawayBill;
  bills.set(bill.id, bill);
  return bill;
}

/** Amount the customer must pay: taxable base (subtotal + delivery fee) + GST. */
export function takeawayBillPayable(bill: TakeawayBill): number {
  return gstBreakup(round2(bill.subtotal + bill.deliveryFee)).total;
}

// ---------------------------------------------------------------------------
// Step 2 — capture payment (test mode) and generate the GST invoice
// ---------------------------------------------------------------------------

export function captureTakeawayPayment(billId: string, input: CapturePaymentInput): PaymentRecord {
  const bill = getTakeawayBill(billId);
  if (!isPaymentMethod(input?.method)) {
    throw new Error(`unknown payment method: ${input?.method}`);
  }
  const payable = takeawayBillPayable(bill);
  const payment = recordPayment({
    billId: bill.id,
    method: input.method,
    billTotal: payable,
    amount: input.amount ?? payable,
    tendered: input.tendered,
    terminalRef: input.terminalRef,
    reference: input.reference,
    legs: input.legs,
    receivedBy: input.receivedBy,
  });
  return payment;
}

export function isTakeawayBillPaid(billId: string): boolean {
  const bill = getTakeawayBill(billId);
  return isBillPaid(bill, listPaymentsForBill(bill.id));
}

export function generateTakeawayInvoice(billId: string): GstInvoice {
  const bill = getTakeawayBill(billId);
  const financialYear = financialYearFor(new Date());
  const sequence = (invoiceSequences[financialYear] ?? 0) + 1;
  invoiceSequences[financialYear] = sequence;
  const invoice = generateInvoice({
    bill,
    invoiceNumber: invoiceNumberFor(financialYear, sequence),
    financialYear,
    sequence,
  });
  bill.invoice = invoice;
  return invoice;
}

// ---------------------------------------------------------------------------
// Step 3 — link pickup / delivery status
// ---------------------------------------------------------------------------

export function linkFulfilmentStatus(billId: string, status: FulfilmentStatus): TakeawayBill {
  const bill = getTakeawayBill(billId);
  if (!FULFILMENT_STATUSES.includes(status)) {
    throw new Error(`unknown fulfilment status: ${status}`);
  }
  bill.fulfilmentStatus = status;
  return bill;
}
