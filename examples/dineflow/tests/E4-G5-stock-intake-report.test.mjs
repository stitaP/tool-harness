// US04310: Operational stock purchase and supplier intake report.
// Acceptance: store keeper can record purchase and wastage; stock deduction
// updates correctly (exact numbers below); intake report shows totals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { recordPurchase, recordWastage, intakeReport } from '../src/modules/stockIntake.ts';
import { loadStock, saveStock } from '../src/modules/stock.ts';

async function tmpDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'dineflow-g5-'));
}

function seedStock(dir, items) {
  saveStock(items, dir);
}

test('recordPurchase appends to purchases.jsonl and receives stock', async () => {
  const dir = await tmpDir();
  seedStock(dir, { rice: { name: 'Rice', unit: 'g', onHand: 10000, lowAt: 2000 } });
  const p = await recordPurchase(
    { supplierId: 'SUP-1', ingredientId: 'rice', qty: 5000, unitCostInr: 0.08, at: '2026-11-20T10:00:00.000Z' },
    dir,
  );
  assert.equal(p.supplierId, 'SUP-1');
  assert.equal(p.qty, 5000);
  assert.equal(p.costInr, 400);
  assert.ok(p.id && p.at);
  const lines = (await fs.readFile(path.join(dir, 'purchases.jsonl'), 'utf8')).trim().split('\n');
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).costInr, 400);
  assert.equal(loadStock(dir).rice.onHand, 15000);
});

test('recordWastage deducts stock exactly and appends to wastage.jsonl', async () => {
  const dir = await tmpDir();
  seedStock(dir, { rice: { name: 'Rice', unit: 'g', onHand: 10000, lowAt: 2000 } });
  const w = await recordWastage(
    { ingredientId: 'rice', qty: 4000, reason: 'spoiled', at: '2026-11-21T09:00:00.000Z' },
    dir,
  );
  assert.equal(w.qty, 4000);
  assert.equal(w.reason, 'spoiled');
  assert.equal(loadStock(dir).rice.onHand, 6000);
  const lines = (await fs.readFile(path.join(dir, 'wastage.jsonl'), 'utf8')).trim().split('\n');
  assert.equal(lines.length, 1);
});

test('recordWastage never lets stock go below 0 and writes nothing', async () => {
  const dir = await tmpDir();
  seedStock(dir, { rice: { name: 'Rice', unit: 'g', onHand: 3000, lowAt: 2000 } });
  await assert.rejects(
    recordWastage({ ingredientId: 'rice', qty: 5000, reason: 'spill' }, dir),
    /Insufficient stock/,
  );
  assert.equal(loadStock(dir).rice.onHand, 3000);
  await assert.rejects(fs.readFile(path.join(dir, 'wastage.jsonl'), 'utf8'));
});

test('intakeReport shows purchase lines, wastage totals and grand totals', async () => {
  const dir = await tmpDir();
  seedStock(dir, {
    rice: { name: 'Rice', unit: 'g', onHand: 20000, lowAt: 2000 },
    oil: { name: 'Oil', unit: 'ml', onHand: 8000, lowAt: 1000 },
  });
  await recordPurchase({ supplierId: 'SUP-1', ingredientId: 'rice', qty: 5000, unitCostInr: 0.08, at: '2026-11-20T10:00:00.000Z' }, dir);
  await recordPurchase({ supplierId: 'SUP-2', ingredientId: 'oil', qty: 2000, unitCostInr: 0.15, at: '2026-11-22T10:00:00.000Z' }, dir);
  await recordPurchase({ supplierId: 'SUP-1', ingredientId: 'rice', qty: 1000, unitCostInr: 0.09, at: '2026-12-01T10:00:00.000Z' }, dir);
  await recordWastage({ ingredientId: 'rice', qty: 2000, reason: 'spoiled', at: '2026-11-21T09:00:00.000Z' }, dir);
  await recordWastage({ ingredientId: 'rice', qty: 1000, reason: 'spill', at: '2026-11-23T09:00:00.000Z' }, dir);
  await recordWastage({ ingredientId: 'oil', qty: 1000, reason: 'spill', at: '2026-12-02T09:00:00.000Z' }, dir);

  const report = await intakeReport('2026-11-01', '2026-11-30', dir);
  assert.deepEqual(report.purchases, [
    { supplierId: 'SUP-1', ingredientId: 'rice', qty: 5000, costInr: 400 },
    { supplierId: 'SUP-2', ingredientId: 'oil', qty: 2000, costInr: 300 },
  ]);
  assert.deepEqual(report.wastage, [
    { ingredientId: 'rice', qty: 3000 },
  ]);
  assert.equal(report.totalCostInr, 700);
  assert.equal(report.totalWastageQty, 3000);
  // Stock reflects purchases minus wastage: rice 20000+5000+1000-3000=23000, oil 8000+2000-1000=9000.
  assert.equal(loadStock(dir).rice.onHand, 23000);
  assert.equal(loadStock(dir).oil.onHand, 9000);
});
