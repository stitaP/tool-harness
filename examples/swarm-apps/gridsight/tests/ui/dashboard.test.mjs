import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { startServer } from '../../server.mjs';

const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json');
const { chromium } = require('playwright-core');
let server;
let browser;
let baseUrl;
const errors = [];

before(async () => {
  for (const file of ['public/dashboard/index.mjs', 'public/css/ui.css', 'public/dashboard/grid-model.js']) {
    assert.ok(existsSync(file), `${file} must exist before the browser checks run`);
    assert.ok(readFileSync(file, 'utf8').length > 500, `${file} must contain the implementation`);
  }
  assert.ok(existsSync('tests/ui/shots'), 'tests/ui/shots evidence directory must exist');
  server = await startServer(4800 + Math.floor(Math.random() * 500));
  baseUrl = `http://localhost:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function openApp(viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('401') && !message.text().includes('auth/me')) errors.push(message.text());
  });
  page.on('requestfailed', (request) => {
    if (!request.url().includes('/api/auth/me')) errors.push(`request failed: ${request.url()} ${request.failure()?.errorText}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && !(response.status() === 401 && /\/api\/auth\/(me|login)$/.test(new URL(response.url()).pathname))) errors.push(`${response.status()} ${response.url()}`);
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  if (await page.locator('#email').count() === 0) throw new Error(`startup: ${errors.join('; ')}`);
  await page.fill('#email', `dashboard-${Date.now()}-${Math.random()}@example.com`);
  await page.fill('#password', 'TestPass123!');
  await page.click('#sign-in-form button[type="submit"]');
  await page.waitForSelector('.grid-canvas .cell');
  return { context, page };
}

async function openDashboard(page) {
  await page.click('.app-left-rail [data-view="dashboard"]');
  await page.waitForSelector('#dashboard-container:not([hidden]) #add-tile');
}

async function addColumnChart(page) {
  await page.click('#add-tile');
  await page.waitForSelector('#add-tile-dialog[open]');
  assert.equal(await page.locator('#chart-gallery [data-chart-type]').count(), 15);
  await page.click('#chart-gallery [data-chart-type="column"]');
  await page.fill('#tile-range', 'Sheet1!A1:E13');
  await page.click('#confirm-add-tile');
  await page.waitForSelector('.dashboard-tile-chart canvas');
  await page.waitForTimeout(200);
}

async function canvasHash(page) {
  const data = await page.locator('.dashboard-tile-chart canvas').evaluate((canvas) => canvas.toDataURL());
  return createHash('sha256').update(data).digest('hex');
}

test('dashboard adds a non-blank column chart, redraws on cell edits, and exports HTML', async () => {
  const { context, page } = await openApp();
  try {
    await openDashboard(page);
    await page.screenshot({ path: 'tests/ui/shots/dashboard-empty-1440x900.png' });
    await addColumnChart(page);
    const pixels = await page.locator('.dashboard-tile-chart canvas').evaluate((canvas) => {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let colored = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] && (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255)) colored++;
      return { colored, width: canvas.width, height: canvas.height };
    });
    assert.ok(pixels.width > 100 && pixels.height > 100);
    assert.ok(pixels.colored > 500, `expected non-blank chart pixels, got ${pixels.colored}`);
    const beforeHash = await canvasHash(page);
    await page.screenshot({ path: 'tests/ui/shots/dashboard-chart-1440x900.png' });

    await page.click('.app-left-rail [data-view="sheets"]');
    await page.locator('.cell[data-row="1"][data-col="1"]').dblclick();
    await page.locator('.cell-editor').fill('240');
    await page.locator('.cell-editor').press('Enter');
    await openDashboard(page);
    await page.waitForFunction((hash) => window.gridSightApp.dashboard && document.querySelector('.dashboard-tile-chart canvas')?.toDataURL() !== hash, await canvasHash(page));
    const afterHash = await canvasHash(page);
    assert.notEqual(afterHash, beforeHash, 'chart pixels must change after a source cell edit');

    const downloadPromise = page.waitForEvent('download');
    await page.click('#dashboard-menu summary');
    await page.click('#export-dashboard-html');
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), 'gridsight-dashboard.html');
    assert.equal(await download.failure(), null);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('tile corner drag resizes and layout persists after reload', async () => {
  const { context, page } = await openApp();
  try {
    await openDashboard(page);
    await addColumnChart(page);
    const tile = page.locator('.dashboard-tile-chart');
    const before = await tile.boundingBox();
    const canvas = await page.locator('#dashboard-canvas').boundingBox();
    const model = await page.evaluate(() => window.gridSightApp.dashboard.model.getTiles()[0]);
    const scaleX = canvas.width / 1200;
    const scaleY = canvas.height / 700;
    const x = canvas.x + (model.x + model.width) * scaleX;
    const y = canvas.y + (model.y + model.height) * scaleY;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100, y + 60, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const resized = await tile.boundingBox();
    assert.ok(resized.width >= before.width + 70, `width should grow: ${before.width} -> ${resized.width}`);
    assert.ok(resized.height >= before.height + 30, `height should grow: ${before.height} -> ${resized.height}`);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gridsight-dashboard-v2')).model.tiles[0]);
    assert.ok(saved.width > model.width && saved.height > model.height);
    await page.screenshot({ path: 'tests/ui/shots/dashboard-resized-1440x900.png' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.grid-canvas .cell');
    await openDashboard(page);
    await page.waitForSelector('.dashboard-tile-chart canvas');
    const restored = await page.locator('.dashboard-tile-chart').boundingBox();
    assert.ok(Math.abs(restored.width - resized.width) < 2);
    assert.ok(Math.abs(restored.height - resized.height) < 2);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('phone dashboard remains usable and saves a screenshot', async () => {
  const { context, page } = await openApp({ width: 390, height: 844 });
  try {
    await page.click('#mobile-tabbar [data-tab="dashboard"]');
    await page.waitForSelector('#dashboard-container:not([hidden])');
    assert.equal(await page.locator('.app-left-rail').isVisible(), false);
    assert.equal(await page.locator('#add-tile').isVisible(), true);
    await page.click('#add-tile');
    assert.equal(await page.locator('#add-tile-dialog').isVisible(), true);
    await page.screenshot({ path: 'tests/ui/shots/dashboard-gallery-390x844.png' });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
