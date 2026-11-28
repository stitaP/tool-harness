// US04111 — Takeaway counter bill and payment capture (epic MF041 / E2).
// Check: node --test tests/E2-G3-takeaway-counter.test.mjs

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  createTakeawayBill,
  captureTakeawayPayment,
  generateTakeawayInvoice,
  linkFulfilmentStatus,
  takeawayBillPayable,
  isTakeawayBillPaid,
  getTakeawayBill,
  listTakeawayBills,
  deleteTakeawayBill,
  resetTakeawayBills,
} from '../src/services/takeawayBill.ts';
import {
  openTakeawayCounter,
  counterCreateBill,
  counterBillAndInvoice,
  counterLinkStatus,
} from '../src/apps/cashier/takeaway-counter.ts';
import { listPaymentsForBill } from '../src/modules/payments.ts';
import { GST_RATE_PERCENT, INVOICE_ID_PREFIX } from '../src/modules/gstInvoice.ts';

const ITEMS = [
  { itemId: 'DOSA-01', name: 'Masala Dosa', qty: 2, price: 120 },
  { itemId: 'IDLI-02', name: 'Idli Sambar', qty: 1, price: 60 },
];

beforeEach(() => {
  resetTakeawayBills();
});

test('takeaway counter bill is created with items, customer type and pending status', () => {
  const bill = createTakeawayBill({ items: ITEMS, customerType: 'walk-in', createdBy: 'cashier-1' });
  assert.equal(bill.type, 'takeaway');
  assert.equal(bill.customerType, 'walk-in');
  assert.equal(bill.fulfilmentStatus, 'pending');
  assert.equal(bill.subtotal, 300); // 2*120 + 1*60
  assert.equal(bill.items.length, 2);
  assert.equal(bill.items[0].lineTotal, 240);
  assert.ok(listTakeawayBills().some((b) => b.id === bill.id));
});

test('takeaway counter bill rejects empty items and bad customer type', () => {
  assert.throws(() => createTakeawayBill({ items: [] }), /non-empty items/);
  assert.throws(() => createTakeawayBill({ items: ITEMS, customerType: 'alien' }), /unknown customer type/);
});

test('payment capture (UPI, test mode) marks the bill paid and records the payment', () => {
  const bill = createTakeawayBill({ items: ITEMS });
  const payable = takeawayBillPayable(bill);
  assert.equal(payable, 315); // 300 + 5% GST
  const payment = captureTakeawayPayment(bill.id, { method: 'upi', reference: 'UPI-TEST-1' });
  assert.equal(payment.billId, bill.id);
  assert.equal(payment.method, 'upi');
  assert.equal(payment.testMode, true);
  assert.equal(payment.amount, payable);
  assert.equal(isTakeawayBillPaid(bill.id), true);
  assert.equal(listPaymentsForBill(bill.id).length, 1);
});

test('cash payment captures change due', () => {
  const bill = createTakeawayBill({ items: ITEMS });
  const payable = takeawayBillPayable(bill);
  const payment = captureTakeawayPayment(bill.id, { method: 'cash', tendered: 500 });
  assert.equal(payment.method, 'cash');
  assert.equal(payment.change, Math.round((500 - payable) * 100) / 100);
  assert.equal(isTakeawayBillPaid(bill.id), true);
});

test('GST invoice is generated for the takeaway bill with correct breakup and numbering', () => {
  const bill = createTakeawayBill({ items: ITEMS, orderId: 'ORD-TK-1' });
  captureTakeawayPayment(bill.id, { method: 'upi', reference: 'UPI-TEST-2' });
  const invoice = generateTakeawayInvoice(bill.id);
  assert.ok(invoice.invoiceNumber.startsWith(INVOICE_ID_PREFIX));
  assert.equal(invoice.billId, bill.id);
  assert.equal(invoice.orderId, 'ORD-TK-1');
  assert.equal(invoice.type, 'takeaway');
  assert.equal(invoice.subtotal, 300);
  assert.equal(invoice.taxableAmount, 300);
  assert.equal(invoice.gstRatePercent, GST_RATE_PERCENT);
  assert.equal(invoice.totalGst, 15);
  assert.equal(invoice.cgst, 7.5);
  assert.equal(invoice.sgst, 7.5);
  assert.equal(invoice.total, 315);
  assert.equal(invoice.items.length, 2);
  // invoice numbers advance within the financial year
  const bill2 = createTakeawayBill({ items: ITEMS });
  const invoice2 = generateTakeawayInvoice(bill2.id);
  assert.equal(invoice2.sequence, invoice.sequence + 1);
});

test('delivery fee is part of the taxable base when linked to delivery', () => {
  const bill = createTakeawayBill({ items: ITEMS, deliveryFee: 40 });
  const invoice = generateTakeawayInvoice(bill.id);
  assert.equal(invoice.deliveryFee, 40);
  assert.equal(invoice.taxableAmount, 340);
  assert.equal(invoice.total, 357); // 340 + 5% = 17 GST
});

test('pickup / delivery status can be linked to the bill', () => {
  const bill = createTakeawayBill({ items: ITEMS });
  assert.equal(linkFulfilmentStatus(bill.id, 'ready').fulfilmentStatus, 'ready');
  assert.equal(linkFulfilmentStatus(bill.id, 'pickup').fulfilmentStatus, 'pickup');
  assert.equal(getTakeawayBill(bill.id).fulfilmentStatus, 'pickup');
  assert.throws(() => linkFulfilmentStatus(bill.id, 'teleport'), /unknown fulfilment status/);
});

test('cashier screen flow: create bill, capture payment, generate invoice end-to-end', () => {
  const session = openTakeawayCounter('cashier-1');
  const bill = counterCreateBill(session, ITEMS, 'regular');
  const result = counterBillAndInvoice(bill.id, 'card', { terminalRef: 'TERM-TEST-1' });
  assert.equal(result.paid, true);
  assert.equal(result.payable, 315);
  assert.equal(result.invoice.type, 'takeaway');
  assert.equal(result.invoice.total, 315);
  const linked = counterLinkStatus(bill.id, 'pickup');
  assert.equal(linked.fulfilmentStatus, 'pickup');
});

test('undo: temporary takeaway counter bill can be deleted', () => {
  const bill = createTakeawayBill({ items: ITEMS });
  assert.equal(deleteTakeawayBill(bill.id), true);
  assert.equal(listTakeawayBills().length, 0);
  assert.throws(() => getTakeawayBill(bill.id), /not found/);
});
