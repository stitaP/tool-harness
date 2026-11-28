/**
 * US0419: Owner live sales dashboard screen — tests.
 * Check: node --test tests/E2-G1-owner-dashboard.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Point the data dir at a temp folder BEFORE importing the route module.
const dir = mkdtempSync(join(tmpdir(), 'dineflow-owner-'));
process.env.DATA_DIR = dir;

const route = await import('../src/server/routes/owner-dashboard.ts');
const { buildDashboardState, pushOwnerEvent, ownerSse, handleOwnerDashboard } = route;

function seed() {
  writeFileSync(join(dir, 'pos-bills.json'), JSON.stringify([
    { id: 'b1', date: new Date().toISOString().slice(0, 10), totalInr: 500, channel: 'dine-in', payment: 'cash' },
    { id: 'b2', date: new Date().toISOString().slice(0, 10), totalInr: 300, channel: 'takeaway', payment: 'upi' },
  ]));
  writeFileSync(join(dir, 'tables.json'), JSON.stringify([
    { id: 'T1', state: 'occupied', channel: 'dine-in' },
    { id: 'T2', state: 'free', channel: 'dine-in' },
    { id: 'K1', state: 'billed', channel: 'takeaway' },
  ]));
  const now = new Date().toISOString();
  writeFileSync(join(dir, 'kots.json'), JSON.stringify([
    { id: 'KOT1', cook: 'Ravi', status: 'cooking', createdAt: new Date(Date.now() - 10 * 60000).toISOString() },
    { id: 'KOT2', cook: 'Ravi', status: 'queued', createdAt: new Date(Date.now() - 20 * 60000).toISOString() },
    { id: 'KOT3', cook: 'Meena', status: 'cooking', createdAt: now },
    { id: 'KOT4', cook: 'Meena', status: 'done', createdAt: now },
  ]));
  writeFileSync(join(dir, 'stock.json'), JSON.stringify([
    { sku: 'FLOUR', name: 'Flour', left: 2, threshold: 5 },
    { sku: 'MILK', name: 'Milk', left: 20, threshold: 5 },
  ]));
  writeFileSync(join(dir, 'staff.json'), JSON.stringify([
    { name: 'Asha', role: 'cashier', status: 'on-duty' },
    { name: 'Ravi', role: 'cook', status: 'on-duty' },
  ]));
  writeFileSync(join(dir, 'menu.json'), JSON.stringify([
    { id: 'D1', name: 'Dosa', priceInr: 80, available: true },
    { id: 'D2', name: 'Idli', priceInr: 50, available: false },
  ]));
  writeFileSync(join(dir, 'reports.json'), JSON.stringify([{ id: 'r1', title: 'Daily sales', at: now }]));
  writeFileSync(join(dir, 'accounts.json'), JSON.stringify([{ login: 'owner', role: 'owner' }]));
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ name: 'DineFlow Test Kitchen' }));
}

test('live sales total reflects POS bills (dine-in + takeaway)', () => {
  seed();
  const s = buildDashboardState();
  assert.equal(s.sales.orders, 2);
  assert.equal(s.sales.byChannel['dine-in'], 500);
  assert.equal(s.sales.byChannel['takeaway'], 300);
  assert.equal(s.sales.byPayment.cash, 500);
  assert.equal(s.sales.byPayment.upi, 300);
  assert.ok(s.sales.totalInr >= 800, 'total includes both bills');
});

test('table status reflects dine-in and takeaway states', () => {
  seed();
  const s = buildDashboardState();
  const t1 = s.tables.find((t) => t.id === 'T1');
  const k1 = s.tables.find((t) => t.id === 'K1');
  assert.equal(t1.state, 'occupied');
  assert.equal(t1.channel, 'dine-in');
  assert.equal(k1.state, 'billed');
  assert.equal(k1.channel, 'takeaway');
});

test('kitchen load per cook updates from KOT allotment (done KOTs excluded)', () => {
  seed();
  const s = buildDashboardState();
  const ravi = s.kitchen.find((k) => k.cook === 'Ravi');
  const meena = s.kitchen.find((k) => k.cook === 'Meena');
  assert.equal(ravi.load, 2);
  assert.deepEqual(ravi.kots.sort(), ['KOT1', 'KOT2']);
  assert.equal(meena.load, 1, 'done KOT4 not counted');
  assert.ok(s.waitMinutes >= 10, 'wait time from oldest open KOT');
});

test('stock alert appears when recipe stock is low', () => {
  seed();
  const s = buildDashboardState();
  assert.equal(s.stockAlerts.length, 1);
  assert.equal(s.stockAlerts[0].sku, 'FLOUR');
  assert.ok(s.stockAlerts[0].left <= s.stockAlerts[0].threshold);
});

test('owner view includes staff, menu/prices, reports, day close, settings, accounts, roles', () => {
  seed();
  const s = buildDashboardState();
  assert.equal(s.staff.length, 2);
  assert.equal(s.menu.find((m) => m.id === 'D1').priceInr, 80);
  assert.equal(s.menu.find((m) => m.id === 'D2').available, false);
  assert.equal(s.reports[0].title, 'Daily sales');
  assert.equal(s.dayClose.closed, false);
  assert.equal(s.settings.name, 'DineFlow Test Kitchen');
  assert.deepEqual(s.accounts, [{ login: 'owner', role: 'owner' }]);
  assert.ok(s.roles.includes('owner'));
});

test('live events are pushed over the SSE channel', async () => {
  const received = [];
  const fakeReq = { on() {}, once() {}, removeListener() {} };
  const chunks = [];
  const fakeRes = {
    writeHead() {}, setHeader() {}, flushHeaders() {},
    write(c) { chunks.push(String(c)); return true; }, end() {},
    on() {}, once() {}, removeListener() {},
  };
  ownerSse.subscribe(fakeReq, fakeRes);
  pushOwnerEvent('sale', { totalInr: 999 });
  await new Promise((r) => setTimeout(r, 20));
  const text = chunks.join('');
  assert.ok(text.includes('event: sale'), 'SSE frame carries the event name');
  assert.ok(text.includes('999'), 'SSE frame carries the payload');
});

test('GET /api/owner/dashboard returns the snapshot JSON', async () => {
  seed();
  const chunks = [];
  const res = {
    statusCode: 0, body: '',
    writeHead(code) { this.statusCode = code; },
    end(b) { this.body = String(b); },
  };
  await handleOwnerDashboard({}, res);
  assert.equal(res.statusCode, 200);
  const j = JSON.parse(res.body);
  assert.equal(j.ok, true);
  assert.equal(j.state.sales.orders, 2);
  assert.ok(j.state.roles.includes('owner'));
});

test('screen module renders all dashboard sections', async () => {
  const mod = await import('../apps/console/public/owner/live-sales.js');
  assert.deepEqual(mod.SECTIONS, ['sales', 'tables', 'kitchen', 'wait', 'stock', 'staff', 'menu', 'reports', 'dayClose', 'settings', 'accounts', 'roles']);
  const s = buildDashboardState();
  mod.applySnapshot(s);
  const mk = () => ({ innerHTML: '' });
  const els = Object.fromEntries(mod.SECTIONS.map((k) => [k, mk()]));
  const root = { querySelector: (sel) => els[sel.match(/data-section="(\w+)"/)[1]] };
  mod.renderAll(root);
  assert.ok(els.sales.innerHTML.includes('sales-total'));
  assert.ok(els.tables.innerHTML.includes('table-T1'));
  assert.ok(els.kitchen.innerHTML.includes('cook-Ravi'));
  assert.ok(els.stock.innerHTML.includes('stock-FLOUR'));
  assert.ok(els.menu.innerHTML.includes('menu-D1'));
  assert.ok(els.dayClose.innerHTML.includes('day-close'));
  assert.ok(els.roles.innerHTML.includes('role-owner'));
});
