// Analyze screen UI test (US0244)
// Real browser (Chromium via playwright-core) against the real server.
//
// Test cases from the card:
//  1. Run on the sample workbook: at least 3 insight cards render and the fractal
//     map canvas has non-blank pixels.
//  2. Clicking a map node selects cells in the grid.
//  3. Inserting the =ML.FORECAST example puts a formula in the selected cell that
//     evaluates without an error.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json');
const { chromium } = require('playwright-core');

// The test writes ONLY into a temporary folder: it never creates the project
// files it checks. The committed screenshots in tests/ui/shots/ are produced by
// scripts/capture-analyze-shots.mjs.
const SHOTS_DIR = mkdtempSync(join(tmpdir(), 'gridsight-analyze-shots-'));

// Use a throw-away database so the test never touches data/gridsight.db.
// This must be set before server.mjs is imported (the DB is opened at import time).
const DB_DIR = mkdtempSync(join(tmpdir(), 'gridsight-analyze-db-'));
process.env.GRIDSIGHT_DB_PATH = join(DB_DIR, 'test.db');

const { startServer } = await import('../../server.mjs');

/** The same sample workbook the Analyze screen loads (with one clear outlier). */
function sampleTable() {
  const table = [['Trend', 'Seasonal', 'Group', 'Correlated']];
  for (let i = 0; i < 40; i++) {
    const seasonal = Math.sin((i * Math.PI) / 2) * 10 + (i === 23 ? 300 : 0);
    table.push([
      i,
      Math.round(seasonal * 100) / 100,
      Math.floor(i / 13) * 20,
      Math.round((i * 2 + Math.sin((i * Math.PI) / 2) * 5) * 100) / 100,
    ]);
  }
  return table;
}

/** A screenshot is only evidence when it is a real PNG with real content. */
function assertRealScreenshot(path, label) {
  assert.ok(existsSync(path), `${label}: screenshot ${path} should exist`);
  const bytes = readFileSync(path);
  assert.strictEqual(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${label}: ${path} is not a PNG`);
  assert.ok(bytes.length > 5000, `${label}: ${path} is suspiciously small (${bytes.length} bytes) — the screen was probably blank`);
  assert.ok(statSync(path).size > 5000, `${label}: ${path} is suspiciously small`);
}

let server;
let baseUrl;
let browser;

async function signIn(page) {
  const email = `analyze-${Date.now()}-${Math.floor(Math.random() * 100000)}@example.com`;
  const password = 'TestPass123!';
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.grid-canvas', { timeout: 15000 });
}

async function openAnalyze(page) {
  await page.click('[data-view="analyze"]');
  await page.waitForSelector('#analyze-view:not([hidden])', { timeout: 10000 });
  await page.waitForSelector('#generate-btn', { timeout: 10000 });
}

describe('Analyze screen (US0244)', () => {
  before(async () => {
    server = await startServer(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });

    // Fail fast (and clearly) when the Analyze API is not registered, instead of
    // letting every browser test time out.
    const probe = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table: [['a'], [1]] }),
    });
    assert.ok(probe.status !== 404, 'POST /api/analyze must be registered on the server');
  });

  after(async () => {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test('Analyze rail item opens the panel; Run renders 3+ insight cards and a non-blank fractal map', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const failedRequests = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('401')) consoleErrors.push(msg.text());
    });
    page.on('requestfailed', (req) => failedRequests.push(`${req.url()} ${req.failure()?.message}`));
    page.on('response', (res) => {
      // 401 on the auth endpoints is expected before sign-in (the sign-in form
      // tries to log in first and registers when the account does not exist).
      if (res.status() >= 400 && !res.url().includes('/api/auth/')) {
        failedRequests.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await signIn(page);
    await openAnalyze(page);

    // Load the sample workbook and run the analysis.
    await page.click('#load-sample-btn');
    await page.click('#generate-btn');

    await page.waitForFunction(() => document.querySelectorAll('.insight-card').length >= 3, null, { timeout: 30000 });

    const cardCount = await page.$$eval('.insight-card', (els) => els.length);
    assert.ok(cardCount >= 3, `expected at least 3 insight cards, got ${cardCount}`);

    // Every card has a plain-English sentence and a small chart.
    const cardInfo = await page.$$eval('.insight-card', (els) => els.map((el) => ({
      type: el.dataset.insightType,
      sentence: el.querySelector('.insight-sentence')?.textContent?.trim() ?? '',
      hasChart: Boolean(el.querySelector('canvas.insight-chart')),
    })));
    for (const card of cardInfo) {
      assert.ok(card.sentence.length > 10, `insight card ${card.type} needs a plain-English sentence`);
      assert.ok(card.hasChart, `insight card ${card.type} needs a small chart`);
    }
    const types = new Set(cardInfo.map((c) => c.type));
    assert.ok(types.size >= 3, `expected at least 3 distinct insight types, got ${[...types].join(',')}`);

    // The fractal map canvas must have non-blank pixels.
    const painted = await page.evaluate(() => {
      const canvas = document.getElementById('fractal-canvas');
      if (!canvas) return -1;
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0 && !(data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255)) count++;
      }
      return count;
    });
    assert.ok(painted > 100, `fractal map canvas should have non-blank pixels, got ${painted}`);

    await page.screenshot({ path: `${SHOTS_DIR}/analyze-1440x900.png` });
    assertRealScreenshot(`${SHOTS_DIR}/analyze-1440x900.png`, 'desktop analyze screen');

    assert.deepStrictEqual(consoleErrors, [], `console errors: ${consoleErrors.join(' | ')}`);
    assert.deepStrictEqual(failedRequests, [], `failed requests: ${failedRequests.join(' | ')}`);

    await context.close();
  });

  test('clicking a fractal map node selects cells in the grid', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await signIn(page);
    await openAnalyze(page);
    await page.click('#load-sample-btn');
    await page.click('#generate-btn');
    await page.waitForFunction(() => document.querySelectorAll('.insight-card').length >= 3, null, { timeout: 30000 });

    // Find a node that points at cells and compute its screen position.
    const target = await page.evaluate(() => {
      const panel = window.gridSightAnalyze;
      const node = (panel.currentLayoutNodes || []).find((n) => n.insightRef && n.insightRef.type === 'cells');
      if (!node) return null;
      const map = panel.fractalMap;
      const canvas = map.canvas;
      const rect = canvas.getBoundingClientRect();
      const t = map.getTransform();
      return {
        id: node.id,
        range: node.insightRef.range,
        x: rect.left + node.x * t.scale + t.translateX,
        y: rect.top + node.y * t.scale + t.translateY,
      };
    });
    assert.ok(target, 'the fractal map should contain a node with a cells insightRef');

    await page.mouse.click(target.x, target.y);
    await page.waitForFunction(() => document.querySelectorAll('.cell.selected').length > 0, null, { timeout: 10000 });

    const selected = await page.$$eval('.cell.selected', (els) => els.map((el) => ({
      row: Number(el.dataset.row),
      col: Number(el.dataset.col),
    })));
    assert.ok(selected.length > 0, 'clicking a map node should select cells in the grid');

    const address = await page.textContent('.formula-bar-address');
    assert.ok(address && address.trim().length > 0, 'the formula bar should show the selected cell');

    await page.screenshot({ path: `${SHOTS_DIR}/analyze-node-selected.png` });
    assertRealScreenshot(`${SHOTS_DIR}/analyze-node-selected.png`, 'analyze screen with selected cells');
    await context.close();
  });

  test('inserting the =ML.FORECAST example puts a formula in the selected cell that evaluates without an error', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('401')) consoleErrors.push(msg.text());
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await signIn(page);
    await openAnalyze(page);
    await page.click('#load-sample-btn');
    await page.click('#generate-btn');
    await page.waitForFunction(() => document.querySelectorAll('.insight-card').length >= 3, null, { timeout: 30000 });

    // Select cell F1 and insert the ML.FORECAST example.
    await page.click('.cell[data-row="0"][data-col="5"]');
    await page.click('.ml-insert[data-function="ML.FORECAST"]');

    await page.waitForFunction(() => {
      const el = document.getElementById('ml-eval-result');
      return el && el.textContent.includes('→');
    }, null, { timeout: 20000 });

    const resultText = (await page.textContent('#ml-eval-result')).trim();
    assert.ok(!resultText.includes('#'), `ML.FORECAST should evaluate without an error, got: ${resultText}`);
    assert.ok(!/error/i.test(resultText), `ML.FORECAST should evaluate without an error, got: ${resultText}`);

    const cell = await page.evaluate(() => {
      const app = window.gridSightApp;
      const c = app.spreadsheet.getCell(0, 5);
      return { formula: c.formula, value: c.value, formatted: c.formatted };
    });
    assert.strictEqual(cell.formula, '=ML.FORECAST(A2:A41,3,4)');
    assert.ok(!String(cell.formatted).startsWith('#'), `the cell should not show an error, got ${cell.formatted}`);

    await page.screenshot({ path: `${SHOTS_DIR}/analyze-ml-forecast.png` });
    assertRealScreenshot(`${SHOTS_DIR}/analyze-ml-forecast.png`, 'analyze screen with the ML.FORECAST example');
    assert.deepStrictEqual(consoleErrors, [], `console errors: ${consoleErrors.join(' | ')}`);

    await context.close();
  });

  test('the Analyze screen is usable on a phone viewport (390x844)', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await signIn(page);
    await page.click('#mobile-tabbar [data-tab="analyze"]');
    await page.waitForSelector('#analyze-view:not([hidden])', { timeout: 10000 });
    await page.click('#load-sample-btn');
    await page.click('#generate-btn');
    await page.waitForFunction(() => document.querySelectorAll('.insight-card').length >= 3, null, { timeout: 30000 });

    await page.screenshot({ path: `${SHOTS_DIR}/analyze-390x844.png` });
    assertRealScreenshot(`${SHOTS_DIR}/analyze-390x844.png`, 'phone analyze screen');

    // The phone screen must really show the results, not just an empty pane.
    const phoneCards = await page.$$eval('.insight-card', (els) => els.length);
    assert.ok(phoneCards >= 3, `the phone screen should show at least 3 insight cards, got ${phoneCards}`);
    const phonePainted = await page.evaluate(() => {
      const canvas = document.getElementById('fractal-canvas');
      if (!canvas) return -1;
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0 && !(data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255)) count++;
      }
      return count;
    });
    assert.ok(phonePainted > 100, `the phone fractal map should have non-blank pixels, got ${phonePainted}`);

    await context.close();
  });

  test('the implementation files exist and contain the Analyze screen contract', async () => {
    // These assertions fail when the work is missing, so the check cannot pass
    // on an empty project.
    const panel = readFileSync('public/analyze/panel.mjs', 'utf8');
    assert.ok(panel.includes('export class AnalyzePanel'), 'public/analyze/panel.mjs must export AnalyzePanel');
    assert.ok(panel.includes('export function createAnalyzePanel'), 'public/analyze/panel.mjs must export createAnalyzePanel');
    assert.ok(panel.includes("from './fractalMap.mjs'"), 'the panel must reuse the existing FractalMap module');
    for (const id of ['fractal-canvas', 'insights-panel', 'generate-btn', 'sheet-picker', 'range-input', 'ml-function-list']) {
      assert.ok(panel.includes(id), `the panel must use the ${id} element`);
    }
    for (const fn of ['ML.REGRESS', 'ML.KMEANS', 'ML.FORECAST']) {
      assert.ok(panel.includes(fn), `the ML side sheet must offer ${fn}`);
    }

    const html = readFileSync('public/index.html', 'utf8');
    assert.ok(html.includes('id="analyze-view"'), 'public/index.html must contain the #analyze-view pane');
    assert.ok(html.includes('/analyze/panel.css'), 'public/index.html must load the Analyze panel stylesheet');

    const app = readFileSync('public/js/app.mjs', 'utf8');
    assert.ok(app.includes("from '../analyze/panel.mjs'"), 'the shell must import the Analyze panel');
    assert.ok(app.includes('showView'), 'the shell must be able to switch to the Analyze view');

    const api = readFileSync('src/api/analyze.mjs', 'utf8');
    assert.ok(api.includes("'/api/analyze'"), 'the server must expose POST /api/analyze');
    assert.ok(api.includes("'/api/ml/evaluate'"), 'the server must expose POST /api/ml/evaluate');
    assert.ok(api.includes('computeInsights'), 'the analyze API must reuse the insights engine');
    assert.ok(api.includes('computeFractalLayout'), 'the analyze API must reuse the fractal layout');
  });

  test('POST /api/analyze returns insights and fractal layout nodes for the sample table', async () => {
    const table = sampleTable();

    const response = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table, sheetName: 'Sheet1', range: 'A1:D41' }),
    });
    assert.strictEqual(response.status, 200);
    const payload = await response.json();
    assert.strictEqual(payload.status, 'ok');
    assert.ok(Array.isArray(payload.insights.correlations) && payload.insights.correlations.length > 0, 'correlations should be found');
    assert.ok(Array.isArray(payload.insights.trends) && payload.insights.trends.length > 0, 'trends should be found');
    assert.ok(Array.isArray(payload.insights.outliers) && payload.insights.outliers.length > 0, 'outliers should be found');
    assert.ok(Array.isArray(payload.insights.clusters) && payload.insights.clusters.length > 0, 'clusters should be found');
    assert.ok(Array.isArray(payload.layoutNodes) && payload.layoutNodes.length > 3, 'fractal layout nodes should be returned');
    assert.ok(payload.layoutNodes.some((n) => n.id === 'dataset-center'), 'the layout should have a dataset centre node');
  });

  test('POST /api/ml/evaluate evaluates =ML.FORECAST without an error', async () => {
    const table = sampleTable();

    const response = await fetch(`${baseUrl}/api/ml/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formula: '=ML.FORECAST(A2:A41,3,4)', table }),
    });
    assert.strictEqual(response.status, 200);
    const payload = await response.json();
    assert.strictEqual(payload.status, 'ok', `ML.FORECAST should evaluate cleanly, got ${JSON.stringify(payload)}`);
    assert.ok(!String(payload.display).startsWith('#'), `ML.FORECAST should not return an error, got ${payload.display}`);
    assert.ok(Number.isFinite(Number(payload.display)), `ML.FORECAST should return a number, got ${payload.display}`);
  });
});
