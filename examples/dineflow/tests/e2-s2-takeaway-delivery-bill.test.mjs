// US0412: tests for cashier takeaway and delivery order capture with basic bill
// creation (E2-S2). Run: node --test tests/e2-s2-takeaway-delivery-bill.test.mjs
//
// Test cases from the card:
//   - orderType=takeaway, items=[idli]            -> bill type=takeaway, correct total
//   - orderType=delivery, items=[biryani], deliveryFee=50 -> bill with the fee included
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../apps/console/server.mjs';
import { createSSEManager } from '../src/modules/events.ts';
import {
  OrderBook,
  ORDER_TYPES,
  isOrderType,
  normalizeItems,
  deliveryFeeFor,
  DELIVERY_FEE_RULE,
  ORDER_ID_PREFIX,
} from '../src/modules/orders.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_PUBLIC = path.resolve(__dirname, '..', 'apps', 'console', 'public');
const CASHIER_PAGE = path.join(CONSOLE_PUBLIC, 'apps', 'cashier', 'index.html');

const DEMO_TABLES = [
  { id: 'table-1', seats: 4, area: 'indoor' },
  { id: 'table-2', seats: 4, area: 'indoor' },
];

function makeBook(dir) {
  return new OrderBook({ tables: DEMO_TABLES, dir });
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dineflow-e2s2-'));
}

function startServer(sseManager, orderBook) {
  const server = createServer({ publicDir: CONSOLE_PUBLIC, sseManager, orderBook });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function stopServer(server, sseManager) {
  sseManager.closeAll();
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

async function postJson(port, pathname, body) {
  const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await res.json() };
}

async function getJson(port, pathname) {
  const res = await fetch(`http://127.0.0.1:${port}${pathname}`);
  return { status: res.status, body: await res.json() };
}

// ---------------------------------------------------------------------------
// Module: order types include takeaway and delivery (spec line 73)
// ---------------------------------------------------------------------------

test('E2-S2: order types are exactly dine-in, takeaway, delivery, online', () => {
  assert.deepEqual(ORDER_TYPES, ['dine-in', 'takeaway', 'delivery', 'online']);
  assert.ok(isOrderType('takeaway'));
  assert.ok(isOrderType('delivery'));
  assert.ok(!isOrderType('pickup'));
  assert.equal(ORDER_ID_PREFIX.takeaway, 'TAK');
  assert.equal(ORDER_ID_PREFIX.delivery, 'DLV');
});

// ---------------------------------------------------------------------------
// Module: delivery fee rule (adapted from the owner's checkout shipping rules)
// ---------------------------------------------------------------------------

test('E2-S2: only delivery orders carry a delivery fee; other types are free', () => {
  assert.equal(deliveryFeeFor('takeaway', 500), 0);
  assert.equal(deliveryFeeFor('dine-in', 500), 0);
  assert.equal(deliveryFeeFor('online', 500), 0);
  assert.equal(deliveryFeeFor('delivery', 500), DELIVERY_FEE_RULE.flatFeeInr);
  // an explicit fee from the POS input wins
  assert.equal(deliveryFeeFor('delivery', 500, 50), 50);
  assert.equal(deliveryFeeFor('delivery', 500, 0), 0);
  assert.throws(() => deliveryFeeFor('delivery', 500, -5), /non-negative/);
});

// ---------------------------------------------------------------------------
// Test case 1 — orderType=takeaway, items=[idli] -> bill type=takeaway, correct total
// ---------------------------------------------------------------------------

test('E2-S2: takeaway order with items=[idli] creates a bill of type takeaway with the correct total', () => {
  const book = makeBook(tmpDir());
  const { order, bill } = book.placeCounterOrder({
    type: 'takeaway',
    items: [{ itemId: 'idli', name: 'Idli', quantity: 2, unitPrice: 40 }],
    by: 'cashier-1',
  });

  assert.equal(order.type, 'takeaway');
  assert.ok(order.id.startsWith('TAK-'), `takeaway order id should start with TAK-, got ${order.id}`);
  assert.equal(order.tableId, undefined, 'a takeaway order has no table');
  assert.equal(bill.type, 'takeaway');
  assert.equal(bill.orderId, order.id);
  assert.equal(bill.items.length, 1);
  assert.equal(bill.items[0].itemId, 'idli');
  assert.equal(bill.items[0].lineTotal, 80, '2 x 40 = 80');
  assert.equal(bill.subtotal, 80);
  assert.equal(bill.deliveryFee, 0, 'takeaway never carries a delivery fee');
  assert.equal(bill.total, 80, 'total = subtotal + delivery fee');
  assert.equal(bill.status, 'open', 'no payment flow yet — the bill starts open');
  assert.ok(bill.createdAt);
  assert.deepEqual(book.billsForOrder(order.id).map((b) => b.id), [bill.id]);
});

test('E2-S2: takeaway bill from a bare string item id [idli] is created with type=takeaway', () => {
  const book = makeBook(tmpDir());
  const bill = book.createBill({ type: 'takeaway', items: ['idli'], by: 'cashier-1' });
  assert.equal(bill.type, 'takeaway');
  assert.equal(bill.items[0].itemId, 'idli');
  assert.equal(bill.items[0].quantity, 1);
  assert.equal(bill.deliveryFee, 0);
  assert.equal(bill.total, bill.subtotal);
  assert.equal(bill.status, 'open');
});

// ---------------------------------------------------------------------------
// Test case 2 — orderType=delivery, items=[biryani], deliveryFee=50 -> fee included
// ---------------------------------------------------------------------------

test('E2-S2: delivery order with items=[biryani] and deliveryFee=50 includes the fee in the bill total', () => {
  const book = makeBook(tmpDir());
  const { order, bill } = book.placeCounterOrder({
    type: 'delivery',
    items: [{ itemId: 'biryani', name: 'Chicken Biryani', quantity: 1, unitPrice: 220 }],
    deliveryFee: 50,
    customer: { name: 'Asha', phone: '9876543210', address: '12 Rose Lane' },
    by: 'cashier-1',
  });

  assert.equal(order.type, 'delivery');
  assert.ok(order.id.startsWith('DLV-'), `delivery order id should start with DLV-, got ${order.id}`);
  assert.equal(bill.type, 'delivery');
  assert.equal(bill.orderId, order.id);
  assert.equal(bill.subtotal, 220, '1 x 220 = 220');
  assert.equal(bill.deliveryFee, 50, 'the explicit delivery fee is included');
  assert.equal(bill.total, 270, 'total = 220 + 50 delivery fee');
  assert.equal(bill.status, 'open');
  // the bill is linked to the order (OrderHub-style reference)
  assert.equal(book.orderOf(bill.id), order.id);
  const tl = book.timeline(order.id);
  assert.ok(tl.some((e) => e.kind === 'bill_created' && e.ref === bill.id));
});

test('E2-S2: delivery bill without an explicit fee uses the DELIVERY_FEE_RULE flat fee', () => {
  const book = makeBook(tmpDir());
  const bill = book.createBill({
    type: 'delivery',
    items: [{ itemId: 'biryani', quantity: 1, unitPrice: 220 }],
  });
  assert.equal(bill.deliveryFee, DELIVERY_FEE_RULE.flatFeeInr);
  assert.equal(bill.total, 220 + DELIVERY_FEE_RULE.flatFeeInr);
});

// ---------------------------------------------------------------------------
// Module: validation and edge cases
// ---------------------------------------------------------------------------

test('E2-S2: counter orders reject dine-in and empty item lists', () => {
  const book = makeBook(tmpDir());
  assert.throws(() => book.placeCounterOrder({ type: 'dine-in', items: ['idli'] }), /dine-in/);
  assert.throws(() => book.placeCounterOrder({ type: 'takeaway', items: [] }), /at least one item/);
  assert.throws(() => book.createBill({ type: 'takeaway', items: [] }), /at least one item/);
  assert.throws(() => book.createBill({ type: 'pickup', items: ['idli'] }), /unknown order type/);
  assert.equal(book.listBills().length, 0, 'failed attempts create no bills');
});

test('E2-S2: bills persist across OrderBook reloads (JSON under the data dir)', () => {
  const dir = tmpDir();
  const book = makeBook(dir);
  const { bill } = book.placeCounterOrder({
    type: 'delivery',
    items: [{ itemId: 'biryani', quantity: 1, unitPrice: 220 }],
    deliveryFee: 50,
  });
  const reloaded = makeBook(dir);
  const again = reloaded.getBill(bill.id);
  assert.equal(again.type, 'delivery');
  assert.equal(again.total, 270);
  assert.equal(again.deliveryFee, 50);
});

test('E2-S2: normalizeItems handles quantities and prices for bill line totals', () => {
  const items = normalizeItems([
    { itemId: 'idli', quantity: 3, unitPrice: 40 },
    'dosa',
  ]);
  assert.deepEqual(items[0], { itemId: 'idli', name: 'idli', quantity: 3, unitPrice: 40 });
  assert.deepEqual(items[1], { itemId: 'dosa', name: 'dosa', quantity: 1, unitPrice: 0 });
  assert.throws(() => normalizeItems([{ itemId: 'x', quantity: 0 }]), /positive integer/);
  assert.throws(() => normalizeItems([{ itemId: 'x', unitPrice: -1 }]), /non-negative/);
});

// ---------------------------------------------------------------------------
// POS API: cashier creates takeaway / delivery orders and bills over HTTP
// ---------------------------------------------------------------------------

test('E2-S2: POS API creates a takeaway order+bill and a delivery order+bill (POST /api/orders/counter)', async () => {
  const sse = createSSEManager();
  const book = makeBook(tmpDir());
  const { server, port } = await startServer(sse, book);
  try {
    // takeaway
    const tak = await postJson(port, '/api/orders/counter', {
      type: 'takeaway',
      items: [{ itemId: 'idli', name: 'Idli', quantity: 2, unitPrice: 40 }],
      by: 'cashier-1',
    });
    assert.equal(tak.status, 201);
    assert.equal(tak.body.status, 'ok');
    assert.equal(tak.body.order.type, 'takeaway');
    assert.equal(tak.body.bill.type, 'takeaway');
    assert.equal(tak.body.bill.total, 80);
    assert.equal(tak.body.bill.deliveryFee, 0);
    assert.ok(tak.body.kot.id, 'a KOT is generated for the kitchen');

    // delivery with an explicit fee
    const dlv = await postJson(port, '/api/orders/counter', {
      type: 'delivery',
      items: [{ itemId: 'biryani', name: 'Biryani', quantity: 1, unitPrice: 220 }],
      deliveryFee: 50,
      by: 'cashier-1',
    });
    assert.equal(dlv.status, 201);
    assert.equal(dlv.body.order.type, 'delivery');
    assert.equal(dlv.body.bill.type, 'delivery');
    assert.equal(dlv.body.bill.subtotal, 220);
    assert.equal(dlv.body.bill.deliveryFee, 50);
    assert.equal(dlv.body.bill.total, 270);

    // bills list + one bill + bills of one order
    const list = await getJson(port, '/api/bills');
    assert.equal(list.status, 200);
    assert.equal(list.body.bills.length, 2);
    const one = await getJson(port, `/api/bills/${dlv.body.bill.id}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.bill.total, 270);
    const ofOrder = await getJson(port, `/api/orders/${dlv.body.order.id}/bills`);
    assert.equal(ofOrder.body.bills.length, 1);
    assert.equal(ofOrder.body.bills[0].id, dlv.body.bill.id);

    // direct bill creation from selected items (POST /api/bills)
    const direct = await postJson(port, '/api/bills', {
      type: 'takeaway',
      items: ['idli'],
      by: 'cashier-1',
    });
    assert.equal(direct.status, 201);
    assert.equal(direct.body.bill.type, 'takeaway');
    assert.equal(direct.body.bill.items[0].itemId, 'idli');

    // invalid input -> 400, no bill
    const bad = await postJson(port, '/api/orders/counter', { type: 'takeaway', items: [] });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.status, 'error');
  } finally {
    await stopServer(server, sse);
  }
});

test('E2-S2: bill.created events go out over the SSE live channel', async () => {
  const sse = createSSEManager();
  const book = makeBook(tmpDir());
  const seen = [];
  book.onEvent = (evt) => seen.push(evt);
  book.placeCounterOrder({ type: 'takeaway', items: ['idli'] });
  book.placeCounterOrder({ type: 'delivery', items: [{ itemId: 'biryani', unitPrice: 220 }], deliveryFee: 50 });
  const billEvents = seen.filter((e) => e.event === 'bill.created');
  assert.equal(billEvents.length, 2);
  assert.equal(billEvents[0].data.type, 'takeaway');
  assert.equal(billEvents[1].data.type, 'delivery');
  assert.equal(billEvents[1].data.deliveryFee, 50);
  assert.equal(billEvents[1].data.total, 270);
});

// ---------------------------------------------------------------------------
// Cashier app screen exists and is served by the console server
// ---------------------------------------------------------------------------

test('E2-S2: the cashier POS screen apps/console/public/apps/cashier/index.html exists and is served', async () => {
  assert.ok(fs.existsSync(CASHIER_PAGE), 'apps/console/public/apps/cashier/index.html must exist');
  const html = fs.readFileSync(CASHIER_PAGE, 'utf8');
  assert.match(html, /takeaway/i);
  assert.match(html, /delivery/i);
  assert.match(html, /\/api\/orders\/counter|orders\/counter/);

  const sse = createSSEManager();
  const book = makeBook(tmpDir());
  const { server, port } = await startServer(sse, book);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/apps/cashier/index.html`);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.match(body, /DineFlow Cashier/);
  } finally {
    await stopServer(server, sse);
  }
});
