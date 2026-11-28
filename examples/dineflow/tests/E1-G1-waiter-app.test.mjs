// US0406: waiter app module + routes tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OrderBook } from '../src/modules/orders.ts';
import { KotService } from '../src/modules/kot.ts';
import { SSEManager } from '../src/modules/events.ts';
import {
  tableMap, openTable, addItems, sendKot, markServed, callBill,
  formatWaitRange, dishViews,
  DISH_SERVED_EVENT, TABLE_BILL_CALLED_EVENT,
} from '../src/modules/waiter.ts';
import { registerWaiterRoutes } from '../src/server/routes/waiter.ts';
import { createServer } from 'node:http';

const DEMO_TABLES = Array.from({ length: 24 }, (_, i) => ({
  id: `T${i + 1}`, area: i < 16 ? 'indoor' : 'rooftop', seats: i % 4 === 0 ? 6 : 4,
}));

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'waiter-test-'));
  const book = new OrderBook({ tables: DEMO_TABLES, dir });
  const kots = new KotService({ dir });
  const sse = new SSEManager();
  const events = [];
  const orig = sse.publishJson.bind(sse);
  sse.publishJson = (name, payload) => { events.push({ name, payload }); return orig(name, payload); };
  return { book, kots, sse, events };
}

const LINES = [
  { itemId: 'paneer-tikka', name: 'Paneer Tikka', quantity: 2, unitPrice: 240 },
  { itemId: 'dal', name: 'Dal', quantity: 1, unitPrice: 180 },
];

test('T5 free -> add items -> sendKot -> one KOT with 2 lines, state waiting', () => {
  const { book, kots, sse } = setup();
  assert.equal(book.getTable('T5').state, 'free');
  openTable(book, 'T5', 'w1', sse);
  addItems(book, 'T5', LINES);
  const kot = sendKot(book, kots, 'T5', sse);
  assert.equal(kot.items.length, 2);
  assert.equal(book.getTable('T5').state, 'ordered');
  assert.equal(tableMap(book).find((t) => t.id === 'T5').waiterState, 'waiting');
});

test('estimator range 10-14 formats as "10-14 min" and dish view shows the range', () => {
  assert.equal(formatWaitRange({ min: 10, max: 14 }), '10-14 min');
  const { book, kots, sse } = setup();
  openTable(book, 'T5', 'w1', sse);
  addItems(book, 'T5', LINES);
  const kot = sendKot(book, kots, 'T5', sse);
  const dishes = dishViews(kots, kot.orderId, () => ({ min: 10, max: 14 }));
  assert.ok(dishes.every((d) => d.ready === '10-14 min'));
});

test('mark both lines served -> state eating, dish.served published', () => {
  const { book, kots, sse, events } = setup();
  openTable(book, 'T5', 'w1', sse);
  addItems(book, 'T5', LINES);
  const kot = sendKot(book, kots, 'T5', sse);
  for (let i = 0; i < kot.items.length; i++) markServed(book, kots, 'T5', `${kot.id}:${i}`, sse);
  assert.equal(book.getTable('T5').state, 'food_served');
  assert.equal(tableMap(book).find((t) => t.id === 'T5').waiterState, 'eating');
  assert.ok(events.some((e) => e.name === DISH_SERVED_EVENT));
});

test('callBill(T5) -> bill_called, table.bill_called published', () => {
  const { book, kots, sse, events } = setup();
  openTable(book, 'T5', 'w1', sse);
  addItems(book, 'T5', LINES);
  const kot = sendKot(book, kots, 'T5', sse);
  for (let i = 0; i < kot.items.length; i++) markServed(book, kots, 'T5', `${kot.id}:${i}`, sse);
  callBill(book, 'T5', sse);
  assert.equal(book.getTable('T5').state, 'bill_asked');
  assert.equal(tableMap(book).find((t) => t.id === 'T5').waiterState, 'bill_called');
  assert.ok(events.some((e) => e.name === TABLE_BILL_CALLED_EVENT));
});

test('routes: no session -> 401, wrong role -> 403, waiter -> 200', async () => {
  const { book, kots, sse } = setup();
  const routes = [];
  const register = (method, pattern, handler) => routes.push({ method, pattern, handler });
  registerWaiterRoutes(
    { book, kots, sse, roleOf: (req) => req.headers['x-role'] ?? null },
    register,
  );
  const server = createServer((req, res) => {
    for (const r of routes) {
      const m = req.url.match(r.pattern);
      if (m && req.method === r.method) return r.handler(req, res, m);
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const get = (path, role) => fetch(`http://127.0.0.1:${port}${path}`, { headers: role ? { 'x-role': role } : {} });
  assert.equal((await get('/api/waiter/tables')).status, 401);
  assert.equal((await get('/api/waiter/tables', 'cashier')).status, 403);
  assert.equal((await get('/api/waiter/tables', 'waiter')).status, 200);
  assert.equal((await get('/api/waiter/tables', 'owner')).status, 200);
  const body = await (await get('/api/waiter/tables', 'waiter')).json();
  assert.equal(body.tables.length, 24);
  assert.ok(body.tables.some((t) => t.area === 'rooftop'));
  server.close();
});
