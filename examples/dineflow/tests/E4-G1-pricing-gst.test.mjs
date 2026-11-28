// US0436: tests for INR GST menu pricing (epic MF043 / E4).
// Run: node --test tests/E4-G1-pricing-gst.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Each test gets its own empty data dir (CC_DATA-style), so no real data is touched.
function makeDataDir() {
  return mkdtempSync(join(tmpdir(), 'us0436-'));
}

const {
  MENU_GST_PERCENT,
  priceView,
  updatePrice,
  updateVariantPrice,
  updateAddOnPrice,
  billView,
  gstRatePercent,
  validateHsnSac,
} = await import('../src/modules/menuPricing.ts');
const { GST_RATE_PERCENT, gstBreakup } = await import('../src/modules/gstInvoice.ts');

test('menu item price accepts INR value', async () => {
  const dir = makeDataDir();
  const item = await updatePrice('m1', 250, dir);
  assert.equal(item.price, 250);
  assert.equal(item.priceInr, 250);
  const view = priceView(item);
  assert.equal(view.priceInr, 250);
  assert.equal(view.gstInr, 11.9); // 250 * 5 / 105
  assert.equal(view.netInr, 238.1);
  rmSync(dir, { recursive: true, force: true });
});

test('half variant price updates correctly', async () => {
  const dir = makeDataDir();
  const updated = await updateVariantPrice('m1-half', 120, dir);
  assert.equal(updated.priceInr, 120);
  const bill = billView([{ itemId: 'm1', variantId: 'm1-half' }], dir);
  assert.equal(bill.lines[0].priceInr, 120);
  assert.equal(bill.totalInr, 120);
  rmSync(dir, { recursive: true, force: true });
});

test('add-on price updates bill', async () => {
  const dir = makeDataDir();
  await updatePrice('m1', 200, dir);
  await updateAddOnPrice('m1-extra-cheese', 30, dir);
  const base = billView([{ itemId: 'm1' }], dir);
  const withAddOn = billView([{ itemId: 'm1', addOnIds: ['m1-extra-cheese'] }], dir);
  assert.equal(base.totalInr, 200);
  assert.equal(withAddOn.totalInr, 230);
  assert.equal(withAddOn.totalInr - base.totalInr, 30);
  rmSync(dir, { recursive: true, force: true });
});

test('GST rate remains 5 percent', () => {
  assert.equal(gstRatePercent(), 5);
  assert.equal(MENU_GST_PERCENT, 5);
  assert.equal(GST_RATE_PERCENT, 5);
});

test('invoice tax split uses CGST and SGST', async () => {
  const dir = makeDataDir();
  await updatePrice('m1', 210, dir);
  const bill = billView([{ itemId: 'm1', quantity: 2 }], dir);
  assert.equal(bill.totalInr, 420);
  assert.ok(bill.tax.cgstInr > 0);
  assert.ok(bill.tax.sgstInr > 0);
  assert.equal(bill.tax.cgstInr, bill.tax.sgstInr);
  assert.equal(bill.tax.cgstInr + bill.tax.sgstInr, bill.gstInr);
  assert.equal(bill.tax.ratePercent, 5);
  const direct = gstBreakup(100, 0.05);
  assert.equal(direct.cgst, 2.5);
  assert.equal(direct.sgst, 2.5);
  assert.equal(direct.gstRatePercent, 5);
  rmSync(dir, { recursive: true, force: true });
});

test('HSN/SAC placeholder is flagged until the owner supplies a code', () => {
  const dir = makeDataDir();
  const v = validateHsnSac(undefined, dir);
  assert.equal(v.isPlaceholder, true);
  assert.ok(v.hsnSac.includes('TODO_OWNER'));
  const real = validateHsnSac('9963');
  assert.equal(real.isPlaceholder, false);
  assert.equal(real.hsnSac, '9963');
  rmSync(dir, { recursive: true, force: true });
});
