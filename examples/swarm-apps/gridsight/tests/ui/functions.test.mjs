// Functions in the formula bar, checked in a real browser: typing a name after "=" lists matching functions with their
// syntax, Enter inserts one, a hint shows the syntax with the current argument in bold, the Functions panel lists and
// searches every function, and library functions (VLOOKUP, SUMIF, MEDIAN …) compute in the grid.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { startServer } from '../../server.mjs';

const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json');
const { chromium } = require('playwright-core');

let server, baseUrl, browser, session;

async function open(viewport) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', storageState: session });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('.grid-canvas .cell');
  await page.evaluate(() => window.gridSightApp.setSheetTable([['Fruit', 'Qty'], ['apple', 3], ['pear', 5], ['fig', 7]]));
  return { context, page, errors };
}

async function typeFormula(page, row, col, text) {
  await page.click(`.cell[data-row="${row}"][data-col="${col}"]`);
  await page.click('#formula-bar-input');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
}

describe('formula bar functions', () => {
  before(async () => {
    server = await startServer(4800 + Math.floor(Math.random() * 500));
    baseUrl = `http://localhost:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.goto(baseUrl);
    const status = await page.evaluate(() => fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `fn-${Date.now()}@example.com`, password: 'TestPass123!' }) }).then((r) => r.status));
    assert.equal(status, 201);
    session = await context.storageState();
    await context.close();
  });
  after(async () => {
    await browser?.close();
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test('typing a name lists matching functions with syntax; Enter inserts it and the hint follows the arguments', async () => {
    const { context, page, errors } = await open({ width: 1440, height: 900 });
    await typeFormula(page, 6, 1, '=VL');
    const first = page.locator('#formula-suggest li').first();
    await first.waitFor();
    assert.match(await first.innerText(), /VLOOKUP\(lookup_value, table, column/);
    await page.keyboard.press('Enter');
    assert.equal(await page.inputValue('#formula-bar-input'), '=VLOOKUP(');
    assert.ok(await page.locator('#formula-suggest').isHidden());
    await page.keyboard.type('"pear", A1:B4, ');
    assert.equal(await page.locator('#formula-hint b').innerText(), 'column', 'the third argument is the current one');
    await page.keyboard.type('2, FALSE)');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.cell[data-row="6"][data-col="1"]').innerText(), '5');
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('library functions compute in the grid', async () => {
    const { context, page } = await open({ width: 1440, height: 900 });
    for (const [formula, want] of [['=SUMIF(B2:B4,">4")', '12'], ['=MEDIAN(B2:B4)', '5'], ['=UPPER(A2)', 'APPLE'], ['=IF(B2>2,"big","small")', 'big'], ['=INDEX(B2:B4,3)', '7'], ['=ROUND(PI(),2)', '3.14']]) {
      await typeFormula(page, 7, 1, formula);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      assert.equal(await page.locator('.cell[data-row="7"][data-col="1"]').innerText(), want, formula);
    }
    await context.close();
  });

  for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    test(`${label}: the Functions panel lists, searches and inserts functions`, async () => {
      const { context, page } = await open(viewport);
      await page.click('.cell[data-row="8"][data-col="1"]');
      await page.click('#formula-bar-functions');
      const panel = page.locator('#functions-panel');
      await panel.waitFor();
      assert.ok(await page.locator('.functions-item').count() > 100, 'every function is listed');
      const box = await panel.boundingBox();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, `panel inside the screen: ${JSON.stringify(box)}`);
      await page.fill('#functions-search', 'average');
      const names = await page.locator('.functions-item code').allInnerTexts();
      assert.ok(names.some((n) => n.startsWith('AVERAGEIF(')), names.join(' | '));
      await page.click('.functions-cats [data-cat="Lookup"]');
      await page.fill('#functions-search', '');
      assert.equal(await page.locator('.functions-item').count(), 5);
      await page.click('.functions-item[data-fn="MATCH"]');
      assert.ok(await panel.isHidden());
      assert.equal(await page.inputValue('#formula-bar-input'), '=MATCH(');
      assert.match(await page.locator('#formula-hint').innerText(), /MATCH\(lookup_value/);
      await context.close();
    });
  }
});
