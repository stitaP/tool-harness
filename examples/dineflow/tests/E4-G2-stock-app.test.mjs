// US0437: tests for the store keeper phone stock app (epic MF043 / E4).
// Run: node --test tests/E4-G2-stock-app.test.mjs
//
// Covers the card's test cases:
//  - Stock app renders purchase and count actions
//  - Daily stock count updates stock state
//  - Wastage is recorded
//  - Low-stock alert appears
//  - Purchase request is created
//
// The app screen is plain HTML/JS under apps/console/public/stock/; its
// actions call the stock module (src/modules/stock.ts, US0433) through
// /api/stock/* routes. These tests exercise the same module functions the
// routes call, plus the app files' structure, against a temp data dir.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const appDir = join(root, 'apps', 'console', 'public', 'stock');

const {
  loadStock,
  receive,
  countStock,
  wastage,
  lowStock,
  createPurchaseRequest,
  loadWastage,
  loadPurchaseRequests,
  setStockItem,
} = await import(join(root, 'src', 'modules', 'stock.ts'));

let dir;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'us0437-stock-'));
  // Seed one stock item with a low-stock threshold.
  setStockItem('flour', { name: 'Flour', unit: 'g', onHand: 10, lowAt: 5 }, dir);
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

test('stock app files exist and render purchase and count actions', () => {
  const html = readFileSync(join(appDir, 'index.html'), 'utf8');
  const js = readFileSync(join(appDir, 'app.js'), 'utf8');
  // Entry screen with the purchase receipt form and daily count action.
  assert.match(html, /id="form-receive"/, 'purchase receipt form missing');
  assert.match(html, /id="form-count"/, 'daily stock count form missing');
  assert.match(html, /id="form-waste"/, 'wastage form missing');
  assert.match(html, /id="form-pr"/, 'purchase request form missing');
  assert.match(html, /id="low-list"/, 'low-stock list missing');
  assert.match(js, /\/api\/stock\/receive/, 'app must call the receive route');
  assert.match(js, /\/api\/stock\/count/, 'app must call the count route');
  assert.match(js, /\/api\/stock\/wastage/, 'app must call the wastage route');
  assert.match(js, /\/api\/stock\/request/, 'app must call the purchase request route');
  assert.match(js, /\/api\/stock\/low/, 'app must call the low-stock route');
});

test('store keeper can enter received purchases', () => {
  const item = receive('flour', 20, dir);
  assert.equal(item.onHand, 30);
  assert.equal(loadStock(dir).flour.onHand, 30);
});

test('daily stock count updates stock state', () => {
  const item = countStock('flour', 12, dir);
  assert.equal(item.onHand, 12);
  assert.equal(loadStock(dir).flour.onHand, 12);
});

test('wastage is recorded with a reason and never drives stock below 0', () => {
  const rec = wastage('flour', 2, 'spoiled', 'left out overnight', dir);
  assert.equal(rec.ingredientId, 'flour');
  assert.equal(rec.qty, 2);
  assert.equal(rec.reason, 'spoiled');
  assert.ok(rec.id && rec.at, 'record needs id and ISO at');
  assert.equal(loadStock(dir).flour.onHand, 10);
  const all = loadWastage(dir);
  assert.equal(all.length, 1);
  assert.equal(all[0].reason, 'spoiled');
  // Stock never goes below 0: reject instead.
  assert.throws(() => wastage('flour', 999, 'other', undefined, dir), /below 0|insufficient/i);
  assert.equal(loadStock(dir).flour.onHand, 10);
});

test('low-stock alert appears when on hand drops to the threshold', () => {
  assert.deepEqual(lowStock(dir), []);
  countStock('flour', 5, dir); // at lowAt
  assert.deepEqual(lowStock(dir), ['flour']);
  countStock('flour', 4, dir); // below lowAt
  assert.deepEqual(lowStock(dir), ['flour']);
});

test('purchase request is created', () => {
  const pr = createPurchaseRequest('flour', 25, 'weekly reorder', dir);
  assert.equal(pr.ingredientId, 'flour');
  assert.equal(pr.qty, 25);
  assert.equal(pr.status, 'open');
  assert.ok(pr.id && pr.at, 'request needs id and ISO at');
  const all = loadPurchaseRequests(dir);
  assert.equal(all.length, 1);
  assert.equal(all[0].note, 'weekly reorder');
  assert.ok(existsSync(join(dir, 'purchase-requests.jsonl')), 'requests file written');
});
