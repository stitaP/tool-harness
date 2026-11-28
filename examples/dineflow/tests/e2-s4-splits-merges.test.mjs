// US0414: tests for bill splits and merges (epic MF041 / E2).
// Run: node --test tests/e2-s4-splits-merges.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  splitBillByItems,
  splitBillEqual,
  splitAmountEqual,
  mergeBills,
  mergeTableBills,
  round2,
  isSplitMethod,
  SPLIT_METHODS,
} from '../src/modules/billing.ts';

/** @typedef {import('../src/modules/orders.ts').Bill} Bill */
/** @typedef {import('../src/modules/orders.ts').BillItem} BillItem */

function item(itemId, name, quantity, unitPrice) {
  return { itemId, name, quantity, unitPrice, lineTotal: round2(quantity * unitPrice) };
}

function makeBill(overrides = {}) {
  const items = overrides.items ?? [item('A', 'Item A', 1, 100), item('B', 'Item B', 1, 50)];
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
// Card test case 1: bill with items [A=100, B=50], split by items into two bills
// ---------------------------------------------------------------------------

test('split by items: [A=100, B=50] into two bills gives correct amounts', () => {
  const bill = makeBill();
  const result = splitBillByItems(bill, [['A'], ['B']]);

  assert.equal(result.method, 'items');
  assert.equal(result.sourceBillId, 'BILL-1');
  assert.equal(result.bills.length, 2);

  const [b1, b2] = result.bills;
  assert.equal(b1.items.length, 1);
  assert.equal(b1.items[0].itemId, 'A');
  assert.equal(b1.subtotal, 100);
  assert.equal(b1.total, 100);

  assert.equal(b2.items.length, 1);
  assert.equal(b2.items[0].itemId, 'B');
  assert.equal(b2.subtotal, 50);
  assert.equal(b2.total, 50);

  // split bills are new open bills derived from the source
  assert.equal(b1.status, 'open');
  assert.equal(b1.splitOf, 'BILL-1');
  assert.equal(b2.splitOf, 'BILL-1');
  assert.notEqual(b1.id, b2.id);
  assert.notEqual(b1.id, bill.id);

  // the split amounts add back up to the source total
  assert.equal(round2(b1.total + b2.total), bill.total);
});

test('split by items: one group can hold several items, ids are BILL-1-S1/S2', () => {
  const bill = makeBill({
    items: [item('A', 'A', 2, 100), item('B', 'B', 1, 50), item('C', 'C', 1, 25)],
  });
  const result = splitBillByItems(bill, [['A', 'C'], ['B']]);
  assert.equal(result.bills[0].id, 'BILL-1-S1');
  assert.equal(result.bills[1].id, 'BILL-1-S2');
  assert.equal(result.bills[0].subtotal, 225); // 2*100 + 25
  assert.equal(result.bills[1].subtotal, 50);
  assert.equal(round2(result.bills[0].total + result.bills[1].total), bill.total);
});

test('split by items: rejects unknown, duplicated or unassigned items', () => {
  const bill = makeBill();
  assert.throws(() => splitBillByItems(bill, [['A'], ['X']]), /unknown item id 'X'/);
  assert.throws(() => splitBillByItems(bill, [['A'], ['A']]), /more than one split group/);
  assert.throws(() => splitBillByItems(bill, [['A']]), /at least 2 groups/);
  assert.throws(() => splitBillByItems(bill, [['A'], []]), /non-empty array/);
  // an item left out of every group is rejected too
  const three = makeBill({ items: [item('A', 'A', 1, 100), item('B', 'B', 1, 50), item('C', 'C', 1, 25)] });
  assert.throws(() => splitBillByItems(three, [['A'], ['B']]), /not assigned to any split group/);
});

test('split by items: a paid bill cannot be split', () => {
  const bill = makeBill({ status: 'paid' });
  assert.throws(() => splitBillByItems(bill, [['A'], ['B']]), /only 'open' bills/);
});

test('split by items: delivery fee is divided across the split bills and sums up', () => {
  const bill = makeBill({ deliveryFee: 30 }); // total 180
  const result = splitBillByItems(bill, [['A'], ['B']]);
  assert.equal(round2(result.bills[0].deliveryFee + result.bills[1].deliveryFee), 30);
  assert.equal(round2(result.bills[0].total + result.bills[1].total), bill.total);
});

// ---------------------------------------------------------------------------
// Card test case 2: bill total 300 split equally into two shares of 150
// ---------------------------------------------------------------------------

test('equal split: total 300 into two shares creates two bills of 150', () => {
  const bill = makeBill({
    items: [item('A', 'Item A', 3, 100)], // subtotal 300
  });
  const result = splitBillEqual(bill, 2);

  assert.equal(result.method, 'equal');
  assert.equal(result.bills.length, 2);
  assert.equal(result.bills[0].total, 150);
  assert.equal(result.bills[1].total, 150);
  assert.equal(result.bills[0].id, 'BILL-1-S1');
  assert.equal(result.bills[1].id, 'BILL-1-S2');
  assert.equal(result.bills[0].status, 'open');
  assert.equal(result.bills[0].splitOf, 'BILL-1');
  assert.equal(result.bills[0].shareLabel, 'share 1/2');
  assert.equal(result.bills[1].shareLabel, 'share 2/2');
  // shares sum exactly to the source total
  assert.equal(round2(result.bills[0].total + result.bills[1].total), 300);
  // each share bill is internally consistent
  for (const b of result.bills) {
    assert.equal(round2(b.subtotal + b.deliveryFee), b.total);
  }
});

test('equal split: rounding rule — last share carries the remainder (100 into 3)', () => {
  assert.deepEqual(splitAmountEqual(100, 3), [33.33, 33.33, 33.34]);
  assert.deepEqual(splitAmountEqual(300, 2), [150, 150]);
  const shares = splitAmountEqual(10, 3); // 3.33, 3.33, 3.34
  assert.equal(round2(shares.reduce((a, b) => a + b, 0)), 10);

  const bill = makeBill({ items: [item('A', 'A', 1, 100)] });
  const result = splitBillEqual(bill, 3);
  assert.equal(result.bills.length, 3);
  assert.deepEqual(result.bills.map((b) => b.total), [33.33, 33.33, 33.34]);
  assert.equal(round2(result.bills.reduce((s, b) => s + b.total, 0)), bill.total);
});

test('equal split: rejects fewer than 2 shares and non-open bills', () => {
  const bill = makeBill();
  assert.throws(() => splitBillEqual(bill, 1), /integer >= 2/);
  assert.throws(() => splitBillEqual(bill, 2.5), /integer >= 2/);
  assert.throws(() => splitBillEqual(makeBill({ status: 'cancelled' }), 2), /only 'open' bills/);
});

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

test('merge: two dine-in table bills become one bill with summed items and totals', () => {
  const t1 = makeBill({ id: 'BILL-T1', orderId: 'ORD-T1', items: [item('A', 'Item A', 1, 100)] });
  const t2 = makeBill({ id: 'BILL-T2', orderId: 'ORD-T2', items: [item('B', 'Item B', 2, 50)] });

  const result = mergeTableBills([t1, t2], ['T1', 'T2'], { by: 'cashier-1' });

  assert.equal(result.mergedBillIds.length, 2);
  assert.deepEqual(result.mergedBillIds, ['BILL-T1', 'BILL-T2']);
  assert.deepEqual(result.tableIds, ['T1', 'T2']);

  const merged = result.bill;
  assert.equal(merged.id, 'BILL-T1-M');
  assert.equal(merged.status, 'open');
  assert.equal(merged.type, 'dine-in');
  assert.equal(merged.items.length, 2);
  assert.equal(merged.subtotal, 200); // 100 + 2*50
  assert.equal(merged.total, 200);
  assert.deepEqual(merged.mergedFrom, ['BILL-T1', 'BILL-T2']);
  assert.deepEqual(merged.tableIds, ['T1', 'T2']);
});

test('merge: same item on both bills adds quantities and line totals', () => {
  const t1 = makeBill({ id: 'B1', items: [item('A', 'Item A', 1, 100)] });
  const t2 = makeBill({ id: 'B2', items: [item('A', 'Item A', 2, 100)] });
  const { bill } = mergeBills([t1, t2]);
  assert.equal(bill.items.length, 1);
  assert.equal(bill.items[0].quantity, 3);
  assert.equal(bill.items[0].lineTotal, 300);
  assert.equal(bill.total, 300);
});

test('merge: delivery fees add up and total stays consistent', () => {
  const d1 = makeBill({ id: 'D1', type: 'delivery', deliveryFee: 20, items: [item('A', 'A', 1, 100)] });
  const d2 = makeBill({ id: 'D2', type: 'delivery', deliveryFee: 30, items: [item('B', 'B', 1, 50)] });
  const { bill } = mergeBills([d1, d2]);
  assert.equal(bill.deliveryFee, 50);
  assert.equal(bill.subtotal, 150);
  assert.equal(bill.total, 200);
  assert.equal(round2(bill.subtotal + bill.deliveryFee), bill.total);
});

test('merge: rejects mixed types, paid bills, duplicates and < 2 bills', () => {
  const dineIn = makeBill({ id: 'B1', type: 'dine-in' });
  const takeaway = makeBill({ id: 'B2', type: 'takeaway' });
  assert.throws(() => mergeBills([dineIn, takeaway]), /different types/);
  assert.throws(() => mergeBills([dineIn, makeBill({ id: 'B3', status: 'paid' })]), /only 'open' bills/);
  assert.throws(() => mergeBills([dineIn]), /at least 2 bills/);
  assert.throws(() => mergeTableBills([dineIn, makeBill({ id: 'B2' })], ['T1']), /at least 2 table ids/);
  assert.throws(() => mergeTableBills([dineIn, makeBill({ id: 'B2' })], ['T1', 'T1']), /duplicate table ids/);
  assert.throws(() => mergeBills([dineIn, makeBill({ id: 'B2' })], { tableIds: ['T1', 'T1'] }), /duplicate table ids/);
});

test('merge of a split bill keeps provenance: mergedFrom lists the split bills', () => {
  const bill = makeBill({ items: [item('A', 'A', 1, 100), item('B', 'B', 1, 50)] });
  const split = splitBillByItems(bill, [['A'], ['B']]);
  const { bill: merged } = mergeBills(split.bills);
  assert.deepEqual(merged.mergedFrom, ['BILL-1-S1', 'BILL-1-S2']);
  assert.equal(merged.total, 150); // back to the original total
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

test('helpers: isSplitMethod, SPLIT_METHODS, round2', () => {
  assert.deepEqual(SPLIT_METHODS, ['items', 'equal']);
  assert.ok(isSplitMethod('items'));
  assert.ok(isSplitMethod('equal'));
  assert.ok(!isSplitMethod('percentage'));
  assert.ok(!isSplitMethod(42));
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(33.335), 33.34);
});
