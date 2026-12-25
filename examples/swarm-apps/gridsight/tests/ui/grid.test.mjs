// US0242: spreadsheet interaction polish, in a real browser.
// Range selection with Count/Sum in the status bar, fill handle with reference shifting, undo,
// number formats from the toolbar, in-cell editing (F2, Escape), error values, keyboard moves.
// Screenshots go to tests/ui/shots/ (git-ignored; Playwright creates the folder).

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { fileURLToPath } from 'node:url';
import { createServer } from '../../server.mjs';

const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json');   // the harness's playwright-core matches the installed browsers
const { chromium } = require('playwright-core');
const SHOTS = fileURLToPath(new URL('./shots/', import.meta.url));

let server, baseUrl, browser, context, page;
const errors = [];
const cell = (ref) => {
  const col = ref.charCodeAt(0) - 65, row = Number(ref.slice(1)) - 1;
  return `.cell[data-row="${row}"][data-col="${col}"]`;
};
const text = async (ref) => (await page.textContent(cell(ref))).trim();

/** Type into a cell the way a person does: select it, type, Enter. */
async function enter(ref, value) {
  await page.click(cell(ref));
  await page.keyboard.type(value);
  await page.keyboard.press('Enter');
}

describe('Spreadsheet interaction (US0242)', () => {
  before(async () => {
    server = await createServer();
    await new Promise((resolve) => server.listen(0, resolve));
    baseUrl = `http://localhost:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/401|auth\/me/.test(m.text())) errors.push(m.text()); });
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.fill('input[type="email"]', `grid-${Date.now()}@example.com`);
    await page.fill('input[type="password"]', 'TestPass123!');
    await page.click('button[type="submit"]');
    await page.waitForSelector('.grid-canvas .cell', { timeout: 10000 });
  });

  after(async () => {
    await context?.close();
    await browser?.close();
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test('typing into a cell edits it in place and Enter moves down', async () => {
    await enter('B2', '1');
    const active = await page.$eval('.cell.active', (el) => `${el.dataset.row},${el.dataset.col}`);
    assert.equal(active, '2,1', 'Enter moves the selection to B3');
    assert.equal(await text('B2'), '1');
  });

  test('drag B2:D4 shows Count 9 and Sum 45 in the status bar', async () => {
    let n = 1;
    for (const r of [2, 3, 4]) for (const c of ['B', 'C', 'D']) await enter(`${c}${r}`, String(n++));
    const a = await page.$(cell('B2')), b = await page.$(cell('D4'));
    const ba = await a.boundingBox(), bb = await b.boundingBox();
    await page.mouse.move(ba.x + 5, ba.y + 5);
    await page.mouse.down();
    await page.mouse.move(bb.x + 5, bb.y + 5, { steps: 5 });
    await page.mouse.up();
    const stats = await page.textContent('#status-stats');
    assert.match(stats, /Count: 9/);
    assert.match(stats, /Sum: 45/);
    assert.match(stats, /Average: 5/);
    assert.equal(await page.$$eval('.cell.selected', (els) => els.length), 9);
    await page.screenshot({ path: `${SHOTS}grid-range.png` });
  });

  test('Shift+arrows extend the selection', async () => {
    await page.click(cell('B2'));
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowRight');
    assert.match(await page.textContent('#status-stats'), /Count: 4/);
  });

  test('fill handle drags =A1+1 from A2 to A5 with shifted references', async () => {
    await enter('A1', '1');
    await enter('A2', '=A1+1');
    await page.click(cell('A2'));
    const h = await (await page.$('.fill-handle')).boundingBox();
    const t = await (await page.$(cell('A5'))).boundingBox();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + 10, t.y + t.height / 2, { steps: 8 });
    await page.mouse.up();
    assert.equal(await text('A5'), '5');
    await page.click(cell('A5'));
    assert.equal(await page.inputValue('.formula-bar-input'), '=A4+1');
    await page.screenshot({ path: `${SHOTS}grid-fill.png` });
  });

  test('Ctrl+Z undoes the fill and Ctrl+Y redoes it', async () => {
    await page.keyboard.press('Control+z');
    assert.equal(await text('A5'), '');
    assert.equal(await text('A2'), '2');
    await page.keyboard.press('Control+y');
    assert.equal(await text('A5'), '5');
  });

  test('number format 0.00 from the toolbar shows 1.00', async () => {
    await page.click(cell('A1'));
    await page.selectOption('[data-action="number-format"]', '0.00');
    assert.equal(await text('A1'), '1.00');
    await page.click(cell('A1'));
    assert.equal(await page.inputValue('[data-action="number-format"]'), '0.00', 'the menu follows the active cell');
  });

  test('bold from the toolbar and Ctrl+B toggles the whole range', async () => {
    await page.click(cell('B2'));
    await page.click('[data-action="bold"]');
    assert.equal(await page.$eval(cell('B2'), (el) => el.style.fontWeight), '700');
    await page.keyboard.press('Control+b');
    assert.equal(await page.$eval(cell('B2'), (el) => el.style.fontWeight), '');
  });

  test('F2 edits the current value and Escape cancels', async () => {
    await page.click(cell('C2'));
    await page.keyboard.press('F2');
    await page.waitForSelector('.cell-editor');
    assert.equal(await page.inputValue('.cell-editor'), '2');
    await page.keyboard.type('99');
    await page.keyboard.press('Escape');
    assert.equal(await page.$('.cell-editor'), null);
    assert.equal(await text('C2'), '2');
  });

  test('a broken reference shows an error value, styled as an error', async () => {
    await enter('E1', '=1/0');
    assert.equal(await text('E1'), '#DIV/0!');
    assert.ok(await page.$eval(cell('E1'), (el) => el.classList.contains('cell-error')));
    await enter('E2', '=NOPE(1)');
    assert.equal(await text('E2'), '#NAME?');
  });

  test('Delete clears the selected range', async () => {
    await page.click(cell('D2'));
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Delete');
    assert.equal(await text('D2'), '');
    assert.equal(await text('D3'), '');
    await page.keyboard.press('Control+z');
    assert.equal(await text('D2'), '3');
  });

  test('no page errors', () => {
    assert.deepEqual(errors, []);
  });
});
