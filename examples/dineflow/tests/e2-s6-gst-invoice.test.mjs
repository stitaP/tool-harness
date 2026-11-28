// US0416: tests for GST invoice generation and numbering (epic MF041 / E2).
// Run: node --test tests/e2-s6-gst-invoice.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  RESTAURANT_GST_RATE,
  GST_RATE_PERCENT,
  DEFAULT_HSN_SAC,
  RESTAURANT_DETAILS,
  INVOICE_ID_PREFIX,
  GST_INVOICE_STATE_FILE,
  financialYearFor,
  invoiceNumberFor,
  gstBreakup,
  generateInvoice,
  InvoiceSequence,
  TODO_OWNER,
} from '../src/modules/gstInvoice.ts';
import { round2 } from '../src/modules/billing.ts';
import { isPlaceholder } from '../src/modules/roles.ts';

/** @typedef {import('../src/modules/orders.ts').Bill} Bill */

function item(itemId, name, quantity, unitPrice) {
  return { itemId, name, quantity, unitPrice, lineTotal: round2(quantity * unitPrice) };
}

function makeBill(overrides = {}) {
  const items = overrides.items ?? [item('A', 'Paneer Tikka', 1, 200), item('B', 'Dal Makhani', 1, 250)];
  const subtotal = round2(items.reduce((s, it) => s + it.lineTotal, 0));
  const deliveryFee = overrides.deliveryFee ?? 0;
  return {
    id: overrides.id ?? 'BILL-1',
    orderId: overrides.orderId ?? 'ORD-1',
    type: overrides.type ?? 'dine-in',
    items,
    subtotal,
    deliveryFee,
    total: round2(subtotal + deliveryFee),
    status: overrides.status ?? 'open',
    createdAt: overrides.createdAt ?? '2026-11-26T10:00:00.000Z',
    by: overrides.by ?? 'cashier-1',
  };
}

// ---------------------------------------------------------------------------
// Card test case 1: two taxable items -> CGST and SGST at the restaurant
// service rate (5% total, 2.5% + 2.5% intra-state).
// ---------------------------------------------------------------------------

test('two taxable items: CGST and SGST are calculated correctly at the 5% restaurant service rate', () => {
  const bill = makeBill(); // subtotal 200 + 250 = 450
  const inv = generateInvoice({
    bill,
    invoiceNumber: 'INV-2026-27-0001',
    financialYear: '2026-27',
    sequence: 1,
    invoiceDate: '2026-11-26T12:00:00.000Z',
  });

  assert.equal(inv.subtotal, 450);
  assert.equal(inv.taxableAmount, 450);
  assert.equal(inv.gstRatePercent, GST_RATE_PERCENT);
  assert.equal(inv.gstRatePercent, 5);
  assert.equal(RESTAURANT_GST_RATE, 0.05);

  // 5% of 450 = 22.50 total GST, split 11.25 CGST + 11.25 SGST
  assert.equal(inv.totalGst, 22.5);
  assert.equal(inv.cgst, 11.25);
  assert.equal(inv.sgst, 11.25);
  assert.equal(round2(inv.cgst + inv.sgst), inv.totalGst);
  assert.equal(inv.total, 472.5);

  // every line item is taxable and carries the HSN/SAC placeholder
  assert.equal(inv.items.length, 2);
  for (const line of inv.items) {
    assert.equal(line.hsnSac, DEFAULT_HSN_SAC);
    assert.ok(isPlaceholder(line.hsnSac));
  }
});

test('gstBreakup: odd paise split keeps cgst + sgst === totalGst exactly', () => {
  // 5% of 101 = 5.05 -> cgst 2.52, sgst 2.53
  const g = gstBreakup(101);
  assert.equal(g.totalGst, 5.05);
  assert.equal(g.cgst, 2.52);
  assert.equal(g.sgst, 2.53);
  assert.equal(round2(g.cgst + g.sgst), g.totalGst);
  assert.equal(g.total, 106.05);

  // delivery fee is part of the taxable base
  const bill = makeBill({ type: 'delivery', deliveryFee: 50 });
  const inv = generateInvoice({
    bill,
    invoiceNumber: 'INV-2026-27-0002',
    financialYear: '2026-27',
    sequence: 2,
    invoiceDate: '2026-11-26T12:05:00.000Z',
  });
  assert.equal(inv.taxableAmount, 500); // 450 + 50 delivery fee
  assert.equal(inv.totalGst, 25);
  assert.equal(inv.cgst, 12.5);
  assert.equal(inv.sgst, 12.5);
  assert.equal(inv.total, 525);
});

// ---------------------------------------------------------------------------
// Card test case 2: first invoice -> invoice number for the current
// financial year (sequence starts at 1).
// ---------------------------------------------------------------------------

test('first invoice: number is generated for the current financial year, sequence 1', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gst-seq-'));
  try {
    const seq = new InvoiceSequence(join(dir, 'seq.json'));
    const n = await seq.next(new Date('2026-11-26T10:00:00.000Z'));
    assert.equal(n.financialYear, '2026-27');
    assert.equal(n.sequence, 1);
    assert.equal(n.invoiceNumber, 'INV-2026-27-0001');

    // second invoice in the same FY continues the sequence
    const n2 = await seq.next(new Date('2026-12-01T09:00:00.000Z'));
    assert.equal(n2.financialYear, '2026-27');
    assert.equal(n2.sequence, 2);
    assert.equal(n2.invoiceNumber, 'INV-2026-27-0002');

    // a new financial year restarts at 1
    const n3 = await seq.next(new Date('2027-04-02T09:00:00.000Z'));
    assert.equal(n3.financialYear, '2027-28');
    assert.equal(n3.sequence, 1);
    assert.equal(n3.invoiceNumber, 'INV-2027-28-0001');

    // full invoice through the ledger
    const inv = await seq.invoiceFor(makeBill(), { invoiceDate: new Date('2026-11-26T12:00:00.000Z') });
    assert.equal(inv.invoiceNumber, 'INV-2026-27-0003');
    assert.equal(inv.financialYear, '2026-27');
    assert.equal(inv.sequence, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Acceptance criteria: invoice content (restaurant details, line items, GST
// rate, HSN/SAC, CGST/SGST split, invoice number) + FY sequence.
// ---------------------------------------------------------------------------

test('invoice includes restaurant details, line items, GST rate, HSN/SAC, CGST/SGST split and invoice number', () => {
  const bill = makeBill();
  const inv = generateInvoice({
    bill,
    invoiceNumber: invoiceNumberFor('2026-27', 7),
    financialYear: '2026-27',
    sequence: 7,
    invoiceDate: '2026-11-26T12:00:00.000Z',
  });

  assert.equal(inv.invoiceNumber, 'INV-2026-27-0007');
  assert.equal(inv.financialYear, '2026-27');
  assert.equal(inv.sequence, 7);
  assert.equal(inv.invoiceDate, '2026-11-26T12:00:00.000Z');

  // restaurant details (placeholders until the owner supplies real ones)
  assert.deepEqual(inv.restaurant, RESTAURANT_DETAILS);
  assert.ok(isPlaceholder(inv.restaurant.gstin));
  assert.ok(inv.restaurant.gstin.startsWith(`${TODO_OWNER}:`));
  assert.ok(inv.hasPlaceholderLegalFields);

  // line items mirror the bill
  assert.equal(inv.items.length, 2);
  assert.equal(inv.items[0].itemId, 'A');
  assert.equal(inv.items[0].lineTotal, 200);
  assert.equal(inv.items[1].itemId, 'B');
  assert.equal(inv.items[1].lineTotal, 250);
  assert.equal(inv.billId, 'BILL-1');
  assert.equal(inv.orderId, 'ORD-1');
  assert.equal(inv.type, 'dine-in');

  // GST fields
  assert.equal(inv.gstRatePercent, 5);
  assert.equal(inv.hsnSac, DEFAULT_HSN_SAC);
  assert.ok(isPlaceholder(inv.hsnSac));
  assert.equal(inv.cgst, 11.25);
  assert.equal(inv.sgst, 11.25);
  assert.equal(inv.totalGst, 22.5);
  assert.equal(inv.total, 472.5);
});

test('financialYearFor: April-March boundaries', () => {
  assert.equal(financialYearFor('2026-11-26'), '2026-27');
  assert.equal(financialYearFor('2027-03-31'), '2026-27');
  assert.equal(financialYearFor('2027-04-01'), '2027-28');
  assert.equal(financialYearFor(new Date('2026-01-15T00:00:00Z')), '2025-26');
});

test('invoiceNumberFor: FY sequence format and validation', () => {
  assert.equal(invoiceNumberFor('2026-27', 1), `${INVOICE_ID_PREFIX}-2026-27-0001`);
  assert.equal(invoiceNumberFor('2026-27', 123), `${INVOICE_ID_PREFIX}-2026-27-0123`);
  assert.throws(() => invoiceNumberFor('2026-27', 0));
  assert.throws(() => invoiceNumberFor('bad', 1));
  assert.equal(GST_INVOICE_STATE_FILE, 'data/gst-invoice-sequence.json');
});

test('owner-provided HSN/SAC and restaurant details replace the placeholders', () => {
  const restaurant = {
    legalName: 'Test Kitchen Pvt Ltd',
    address: '1 MG Road, Bengaluru',
    gstin: '29ABCDE1234F1Z5',
    fssai: '10012345678901',
    phone: '080-12345678',
  };
  const inv = generateInvoice({
    bill: makeBill(),
    invoiceNumber: 'INV-2026-27-0009',
    financialYear: '2026-27',
    sequence: 9,
    invoiceDate: '2026-11-26T12:00:00.000Z',
    restaurant,
    hsnSac: '9963',
    hsnSacByItem: { A: '9963' },
  });
  assert.equal(inv.hsnSac, '9963');
  assert.equal(inv.items[0].hsnSac, '9963');
  assert.equal(inv.items[1].hsnSac, '9963'); // falls back to invoice-level code
  assert.deepEqual(inv.restaurant, restaurant);
  assert.equal(inv.hasPlaceholderLegalFields, false);
});
