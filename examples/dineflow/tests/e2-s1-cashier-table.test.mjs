// US0411: tests for the cashier dine-in order and table state capture (E2-S1).
// Run: node --test tests/e2-s1-cashier-table.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../apps/console/server.mjs';
import { createSSEManager } from '../src/modules/events.ts';
import {
  OrderBook,
  TABLE_STATES,
  TABLE_TRANSITIONS,
  isTableState,
  canTransition,
  normalizeItems,
  POS_STATE_FILE,
} from '../src/modules/orders.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_PUBLIC = path.resolve(__dirname, '..', 'apps', 'console', 'public');

const DEMO_TABLES = [
  { id: 'table-1', seats: 4, area: 'indoor' },
  { id: 'table-2', seats: 4, area: 'indoor' },
  { id: 'table-3', seats: 6, area: 'rooftop' },
];

function makeBook(dir) {
  return new OrderBook({ tables: DEMO_TABLES, dir });
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dineflow-e2s1-'));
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
// Module: table state machine
// ---------------------------------------------------------------------------

test('E2-S1: table states are exactly the spec line 73 states', () => {
  assert.deepEqual(TABLE_STATES, ['free', 'seated', 'ordered', 'food_served', 'bill_asked', 'paid']);
  assert.ok(isTableState('ordered'));
  assert.ok(!isTableState('reserved'));
});

test('E2-S1: table transitions include free->seated, seated->ordered, ordered->food_served', () => {
  assert.ok(canTransition('free', 'seated'), 'free -> seated must be allowed');
  assert.ok(canTransition('seated', 'ordered'), 'seated -> ordered must be allowed');
  assert.ok(canTransition('ordered', 'food_served'), 'ordered -> food_served must be allowed');
  assert.ok(canTransition('food_served', 'bill_asked'));
  assert.ok(canTransition('bill_asked', 'paid'));
  assert.ok(canTransition('paid', 'free'));
  assert.ok(!canTransition('free', 'ordered'), 'free -> ordered must NOT be allowed (guests must be seated first)');
  assert.ok(!canTransition('free', 'paid'));
  assert.deepEqual(TABLE_TRANSITIONS.free, ['seated']);
});

test('E2-S1: normalizeItems accepts bare string item ids like ["burger"]', () => {
  const items = normalizeItems(['burger']);
  assert.equal(items.length, 1);
  assert.equal(items[0].itemId, 'burger');
  assert.equal(items[0].quantity, 1);
  assert.deepEqual(normalizeItems([]), []);
  assert.deepEqual(normalizeItems(null), []);
  assert.deepEqual(normalizeItems([{ itemId: 'pizza', quantity: 2, unitPrice: 250, name: 'Farmhouse Pizza' }]), [
    { itemId: 'pizza', name: 'Farmhouse Pizza', quantity: 2, unitPrice: 250 },
  ]);
});

// ---------------------------------------------------------------------------
// Module: test case 1 — tableId=table-1, items=[burger] -> order created,
// table state=ordered, KOT generated.
// ---------------------------------------------------------------------------

test('E2-S1: placing an order on table-1 with items=[burger] creates the order, sets table state=ordered and generates a KOT', () => {
  const book = makeBook(tmpDir());
  assert.equal(book.getTable('table-1').state, 'free');

  const { order, kot, table } = book.placeOrder({ tableId: 'table-1', items: ['burger'], by: 'cashier-1' });

  assert.ok(order.id, 'order should have an id');
  assert.equal(order.type, 'dine-in');
  assert.equal(order.tableId, 'table-1');
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].itemId, 'burger');
  assert.equal(order.status, 'open');
  assert.equal(table.state, 'ordered', 'table state should be ordered after the order is placed');
  assert.equal(table.currentOrderId, order.id);
  assert.equal(book.getTable('table-1').state, 'ordered');

  assert.ok(kot.id, 'KOT should have an id');
  assert.equal(kot.orderId, order.id);
  assert.equal(kot.tableId, 'table-1');
  assert.equal(kot.status, 'pending');
  assert.deepEqual(kot.items, [{ itemId: 'burger', name: 'burger', quantity: 1 }]);
  assert.equal(order.kotId, kot.id, 'order should reference its KOT');
  assert.equal(book.kotForOrder(order.id).id, kot.id);
  assert.equal(book.orderOf(kot.id), order.id, 'KOT reference should resolve back to the order');

  const kinds = book.timeline(order.id).map((e) => e.kind);
  assert.ok(kinds.includes('placed'), 'timeline should record the placed event');
  assert.ok(kinds.includes('kot'), 'timeline should record the KOT event');
});

test('E2-S1: placing an order on a free table passes through seated (free -> seated -> ordered)', () => {
  const book = makeBook(tmpDir());
  const seen = [];
  book.onEvent = (evt) => {
    if (evt.event === 'table.updated') seen.push(evt.data.state);
  };
  book.placeOrder({ tableId: 'table-1', items: ['burger'] });
  assert.deepEqual(seen, ['seated', 'ordered'], 'free table should go seated then ordered');
});

test('E2-S1: seating a table explicitly moves it free -> seated', () => {
  const book = makeBook(tmpDir());
  const t = book.seat('table-2');
  assert.equal(t.state, 'seated');
  assert.equal(book.getTable('table-2').state, 'seated');
  // seated -> ordered when the order is placed
  const { table } = book.placeOrder({ tableId: 'table-2', items: ['fries'] });
  assert.equal(table.state, 'ordered');
});

// ---------------------------------------------------------------------------
// Module: test case 2 — tableId=table-2, no items -> table remains free.
// ---------------------------------------------------------------------------

test('E2-S1: placing an order on table-2 with no items fails and the table remains free', () => {
  const book = makeBook(tmpDir());
  assert.throws(() => book.placeOrder({ tableId: 'table-2', items: [] }), /at least one item/);
  assert.equal(book.getTable('table-2').state, 'free', 'table must remain free when no items are given');
  assert.equal(book.listOrders().length, 0, 'no order should be created');
});

test('E2-S1: unknown table and invalid transitions are rejected', () => {
  const book = makeBook(tmpDir());
  assert.throws(() => book.placeOrder({ tableId: 'table-99', items: ['burger'] }), /unknown table/);
  assert.throws(() => book.transition('table-1', 'paid'), /invalid table state transition: free -> paid/);
  book.placeOrder({ tableId: 'table-1', items: ['burger'] });
  assert.throws(() => book.placeOrder({ tableId: 'table-1', items: ['cola'] }), /already has an open order/);
});

// ---------------------------------------------------------------------------
// Module: ordered -> food served (kitchen marks dishes done / waiter marks served)
// ---------------------------------------------------------------------------

test('E2-S1: marking the order served moves the table ordered -> food_served and the KOT to prepared', () => {
  const book = makeBook(tmpDir());
  const { order } = book.placeOrder({ tableId: 'table-1', items: ['burger'] });
  assert.equal(book.getTable('table-1').state, 'ordered');

  const { order: served, kot, table } = book.markServed(order.id, 'waiter-1');
  assert.equal(table.state, 'food_served');
  assert.equal(book.getTable('table-1').state, 'food_served');
  assert.equal(served.status, 'served');
  assert.equal(kot.status, 'prepared');
  assert.ok(book.timeline(order.id).some((e) => e.kind === 'served'));
});

test('E2-S1: full lifecycle ordered -> food_served -> bill_asked -> paid -> free', () => {
  const book = makeBook(tmpDir());
  const { order } = book.placeOrder({ tableId: 'table-3', items: [{ itemId: 'biryani', quantity: 2, unitPrice: 220 }] });
  assert.equal(book.getTable('table-3').state, 'ordered');
  assert.equal(order.total, 440);

  book.markServed(order.id);
  assert.equal(book.getTable('table-3').state, 'food_served');
  book.askBill(order.id);
  assert.equal(book.getTable('table-3').state, 'bill_asked');
  book.pay(order.id);
  assert.equal(book.getTable('table-3').state, 'paid');
  book.clearTable('table-3');
  assert.equal(book.getTable('table-3').state, 'free');
  assert.equal(book.getTable('table-3').currentOrderId, undefined);
});

test('E2-S1: state persists as JSON under the data dir', () => {
  const dir = tmpDir();
  const book = makeBook(dir);
  const { order } = book.placeOrder({ tableId: 'table-1', items: ['burger'] });
  const file = path.join(dir, POS_STATE_FILE);
  assert.ok(fs.existsSync(file), 'pos-state.json should be written');
  const reloaded = makeBook(dir);
  assert.equal(reloaded.getTable('table-1').state, 'ordered');
  assert.equal(reloaded.getOrder(order.id).tableId, 'table-1');
  assert.equal(reloaded.kotForOrder(order.id).items[0].itemId, 'burger');
});

// ---------------------------------------------------------------------------
// HTTP: cashier POS endpoints on the Node built-in server
// ---------------------------------------------------------------------------

test('E2-S1: POST /api/orders creates a table order over HTTP and GET /api/tables shows state=ordered', { timeout: 8000 }, async () => {
  const sseManager = createSSEManager();
  const orderBook = makeBook(tmpDir());
  const { server, port } = await startServer(sseManager, orderBook);
  try {
    const created = await postJson(port, '/api/orders', { tableId: 'table-1', items: ['burger'], by: 'cashier-1' });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, 'ok');
    assert.equal(created.body.order.tableId, 'table-1');
    assert.equal(created.body.order.items[0].itemId, 'burger');
    assert.equal(created.body.table.state, 'ordered');
    assert.ok(created.body.kot.id, 'response should include the generated KOT');
    assert.equal(created.body.kot.status, 'pending');
    assert.deepEqual(created.body.kot.items, [{ itemId: 'burger', name: 'burger', quantity: 1 }]);

    const tables = await getJson(port, '/api/tables');
    assert.equal(tables.status, 200);
    const t1 = tables.body.tables.find((t) => t.id === 'table-1');
    assert.equal(t1.state, 'ordered');
    assert.equal(t1.currentOrderId, created.body.order.id);

    const got = await getJson(port, `/api/orders/${created.body.order.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.body.kot.id, created.body.kot.id);
    assert.ok(got.body.timeline.some((e) => e.kind === 'kot'), 'order timeline should include the KOT event');
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E2-S1: POST /api/orders with no items returns 400 and the table stays free over HTTP', { timeout: 8000 }, async () => {
  const sseManager = createSSEManager();
  const orderBook = makeBook(tmpDir());
  const { server, port } = await startServer(sseManager, orderBook);
  try {
    const res = await postJson(port, '/api/orders', { tableId: 'table-2', items: [] });
    assert.equal(res.status, 400);
    assert.equal(res.body.status, 'error');
    const tables = await getJson(port, '/api/tables');
    assert.equal(tables.body.tables.find((t) => t.id === 'table-2').state, 'free');
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E2-S1: table-state endpoint moves a table through seated -> ordered -> food served over HTTP', { timeout: 8000 }, async () => {
  const sseManager = createSSEManager();
  const orderBook = makeBook(tmpDir());
  const { server, port } = await startServer(sseManager, orderBook);
  try {
    // seat the guests: free -> seated
    const seated = await postJson(port, '/api/tables/table-1/seat', { by: 'waiter-1' });
    assert.equal(seated.status, 200);
    assert.equal(seated.body.table.state, 'seated');

    // place the order: seated -> ordered
    const created = await postJson(port, '/api/orders', { tableId: 'table-1', items: ['burger'] });
    assert.equal(created.status, 201);
    assert.equal(created.body.table.state, 'ordered');

    // kitchen/waiter marks served: ordered -> food served
    const served = await postJson(port, `/api/orders/${created.body.order.id}/served`, { by: 'cook-1' });
    assert.equal(served.status, 200);
    assert.equal(served.body.table.state, 'food_served');
    assert.equal(served.body.kot.status, 'prepared');

    // invalid transition over HTTP is a 400
    const bad = await postJson(port, '/api/tables/table-1/state', { state: 'paid' });
    assert.equal(bad.status, 400);
    assert.match(bad.body.message, /invalid table state transition/);

    // explicit state endpoint also works for the remaining lifecycle
    const bill = await postJson(port, `/api/orders/${created.body.order.id}/bill`, {});
    assert.equal(bill.body.table.state, 'bill_asked');
    const pay = await postJson(port, `/api/orders/${created.body.order.id}/pay`, {});
    assert.equal(pay.body.table.state, 'paid');
    const cleared = await postJson(port, '/api/tables/table-1/state', { state: 'free' });
    assert.equal(cleared.body.table.state, 'free');
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E2-S1: POS actions publish live updates over the SSE channel', { timeout: 8000 }, async () => {
  const sseManager = createSSEManager();
  const orderBook = makeBook(tmpDir());
  const { server, port } = await startServer(sseManager, orderBook);
  try {
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/events`, {
      signal: controller.signal,
      headers: { Accept: 'text/event-stream' },
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const frames = [];
    const collect = (async () => {
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          if (/^data:/m.test(frame)) frames.push(frame);
        }
      }
    })();

    await postJson(port, '/api/orders', { tableId: 'table-1', items: ['burger'], by: 'cashier-1' });

    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !frames.some((f) => f.includes('kot.created'))) {
      await new Promise((r) => setTimeout(r, 10));
    }
    controller.abort();
    await res.body?.cancel().catch(() => {});
    await collect.catch(() => {});

    assert.ok(frames.some((f) => /event: order\.created/.test(f) && /table-1/.test(f)), 'order.created should be published');
    assert.ok(frames.some((f) => /event: kot\.created/.test(f) && /KOT-/.test(f)), 'kot.created should be published');
    assert.ok(frames.some((f) => /event: table\.updated/.test(f) && /"state":"ordered"/.test(f)), 'table.updated ordered should be published');
  } finally {
    await stopServer(server, sseManager);
  }
});

test('E2-S1: server is still a Node built-in http server and earlier routes still work', { timeout: 8000 }, async () => {
  const sseManager = createSSEManager();
  const orderBook = makeBook(tmpDir());
  const { server, port } = await startServer(sseManager, orderBook);
  try {
    assert.ok(server instanceof http.Server);
    const health = await getJson(port, '/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');
    const sw = await fetch(`http://127.0.0.1:${port}/sw.js`);
    assert.equal(sw.status, 200);
  } finally {
    await stopServer(server, sseManager);
  }
});
