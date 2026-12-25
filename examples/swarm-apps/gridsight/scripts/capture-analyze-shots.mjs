// Capture the Analyze screen screenshots for US0244.
//
// The test (tests/ui/analyze.test.mjs) writes its screenshots to a temporary
// folder so it never creates the files it is checking. This script is the one
// that produces the committed evidence in tests/ui/shots/.
//
// Usage: node scripts/capture-analyze-shots.mjs

import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Use a throw-away database so capturing screenshots never touches
// data/gridsight.db. This must be set before server.mjs is imported.
process.env.GRIDSIGHT_DB_PATH = join(mkdtempSync(join(tmpdir(), 'gridsight-shots-db-')), 'shots.db');

const { startServer } = await import('../server.mjs');

const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json');
const { chromium } = require('playwright-core');

const SHOTS_DIR = 'tests/ui/shots';

async function signIn(page) {
  const email = `shots-${Date.now()}-${Math.floor(Math.random() * 100000)}@example.com`;
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', 'TestPass123!');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.grid-canvas', { timeout: 15000 });
}

async function runAnalysis(page) {
  await page.click('#load-sample-btn');
  await page.click('#generate-btn');
  await page.waitForFunction(() => document.querySelectorAll('.insight-card').length >= 3, null, { timeout: 30000 });
}

const server = await startServer(0);
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
mkdirSync(SHOTS_DIR, { recursive: true });

try {
  // Desktop
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await desktop.newPage();
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await signIn(page);
  await page.click('[data-view="analyze"]');
  await page.waitForSelector('#analyze-view:not([hidden])');
  await runAnalysis(page);
  await page.screenshot({ path: `${SHOTS_DIR}/analyze-1440x900.png` });

  // ML.FORECAST example inserted (before the node click, which jumps to the grid)
  await page.click('.cell[data-row="0"][data-col="5"]');
  await page.click('.ml-insert[data-function="ML.FORECAST"]');
  await page.waitForFunction(() => {
    const el = document.getElementById('ml-eval-result');
    return el && el.textContent.includes('→');
  }, null, { timeout: 20000 });
  await page.screenshot({ path: `${SHOTS_DIR}/analyze-ml-forecast.png` });

  // Node click -> jumps to the grid with the cells selected
  const target = await page.evaluate(() => {
    const panel = window.gridSightAnalyze;
    const node = (panel.currentLayoutNodes || []).find((n) => n.insightRef && n.insightRef.type === 'cells');
    if (!node) return null;
    const map = panel.fractalMap;
    const rect = map.canvas.getBoundingClientRect();
    const t = map.getTransform();
    return {
      x: rect.left + node.x * t.scale + t.translateX,
      y: rect.top + node.y * t.scale + t.translateY,
    };
  });
  if (target) {
    await page.mouse.click(target.x, target.y);
    await page.waitForFunction(() => document.querySelectorAll('.cell.selected').length > 0, null, { timeout: 10000 });
  }
  await page.screenshot({ path: `${SHOTS_DIR}/analyze-node-selected.png` });
  await desktop.close();

  // Phone
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phonePage = await phone.newPage();
  await phonePage.goto(baseUrl, { waitUntil: 'networkidle' });
  await signIn(phonePage);
  await phonePage.click('#mobile-tabbar [data-tab="analyze"]');
  await phonePage.waitForSelector('#analyze-view:not([hidden])');
  await runAnalysis(phonePage);
  await phonePage.screenshot({ path: `${SHOTS_DIR}/analyze-390x844.png` });
  await phone.close();

  console.log(`Screenshots written to ${SHOTS_DIR}/`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
