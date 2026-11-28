// US04111 — Cashier takeaway counter screen (epic MF041 / E2).
// Plain Node.js ES module driving the standalone takeaway counter flow:
// create counter bill -> capture payment (test mode) -> GST invoice ->
// link pickup/delivery status. All logic lives in src/services/takeawayBill.ts.

import {
  createTakeawayBill,
  captureTakeawayPayment,
  generateTakeawayInvoice,
  linkFulfilmentStatus,
  takeawayBillPayable,
  isTakeawayBillPaid,
  getTakeawayBill,
  listTakeawayBills,
  resetTakeawayBills,
  type TakeawayBill,
  type TakeawayItemInput,
  type TakeawayCustomerType,
  type FulfilmentStatus,
} from '../../services/takeawayBill.ts';
import type { PaymentMethod } from '../../modules/payments.ts';
import type { GstInvoice } from '../../modules/gstInvoice.ts';

export interface TakeawayCounterSession {
  cashier: string;
  createdAt: string;
}

export function openTakeawayCounter(cashier: string): TakeawayCounterSession {
  if (!cashier || typeof cashier !== 'string') throw new Error('openTakeawayCounter requires a cashier name');
  return { cashier, createdAt: new Date().toISOString() };
}

/** Step 1: create a takeaway counter bill from the order items. */
export function counterCreateBill(
  session: TakeawayCounterSession,
  items: TakeawayItemInput[],
  customerType?: TakeawayCustomerType,
  deliveryFee?: number,
): TakeawayBill {
  return createTakeawayBill({ items, customerType, deliveryFee, createdBy: session.cashier });
}

/** Step 2: capture the payment and generate the GST invoice. */
export function counterBillAndInvoice(
  billId: string,
  method: PaymentMethod,
  options: { amount?: number; tendered?: number; terminalRef?: string; reference?: string } = {},
): { bill: TakeawayBill; paid: boolean; payable: number; invoice: GstInvoice } {
  const bill = getTakeawayBill(billId);
  const payable = takeawayBillPayable(bill);
  captureTakeawayPayment(billId, { method, ...options });
  const paid = isTakeawayBillPaid(billId);
  const invoice = generateTakeawayInvoice(billId);
  return { bill: getTakeawayBill(billId), paid, payable, invoice };
}

/** Step 3: link pickup or delivery status. */
export function counterLinkStatus(billId: string, status: FulfilmentStatus): TakeawayBill {
  return linkFulfilmentStatus(billId, status);
}

export {
  resetTakeawayBills,
  listTakeawayBills,
  getTakeawayBill,
  takeawayBillPayable,
  isTakeawayBillPaid,
};
