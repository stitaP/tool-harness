// UI Shell Test for US0241
// Tests: sign-in card visibility, grid rendering, formula bar, cell selection
// Uses Playwright for real browser testing

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { createServer } from '../../server.mjs';
import { openDatabase } from '../../src/db/sqlite.mjs';

const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json');   // the harness's playwright-core matches the installed browsers
const { chromium } = require('playwright-core');

let server;
let baseUrl;
let testDb;
let browser;
let page;

describe('UI Shell Test (US0241)', () => {
  before(async () => {
    // Create in-memory test database
    testDb = openDatabase(':memory:');
    
    // Start server on random port
    server = await createServer();
    await new Promise((resolve) => server.listen(0, resolve));
    const addr = server.address();
    baseUrl = `http://localhost:${addr.port}`;
    console.log(`Test server at ${baseUrl}`);

    // Launch browser
    browser = await chromium.launch({ headless: true });
  });

  after(async () => {
    if (page) await page.close();
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (testDb) testDb.close();
  });

  describe('Signed out: sign-in card visible', () => {
    test('shows sign-in card and no console errors (except expected 401)', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      page = await context.newPage();

      const consoleErrors = [];
      const failedRequests = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          // Allow 401 from /api/auth/me before sign-in
          if (!msg.text().includes('401') && !msg.text().includes('auth/me')) {
            consoleErrors.push(msg.text());
          }
        }
      });

      page.on('requestfailed', (req) => {
        const url = req.url();
        if (!url.includes('/api/auth/me')) {
          failedRequests.push({ url, failure: req.failure()?.message });
        }
      });

      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      // Check sign-in card is visible
      const signInCard = await page.$('#sign-in-container');
      assert.ok(signInCard, 'Sign-in card should be visible when signed out');

      // Check for sign-in form elements
      const emailInput = await page.$('input[type="email"]');
      assert.ok(emailInput, 'Email input should be present');

      const passwordInput = await page.$('input[type="password"]');
      assert.ok(passwordInput, 'Password input should be present');

      // Check no unexpected console errors
      assert.strictEqual(consoleErrors.length, 0, 
        `No unexpected console errors, got: ${consoleErrors.join(', ')}`);

      await context.close();
    });
  });

  describe('Create account and sign in', () => {
    test('grid shows A1..Z100 headers, clicking C3 shows C3 in formula bar', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      page = await context.newPage();

      // Track console errors
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });

      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      // Create account
      const email = `test-${Date.now()}@example.com`;
      const password = 'TestPass123!';

      await page.fill('input[type="email"]', email);
      await page.fill('input[type="password"]', password);
      await page.click('button[type="submit"]');

      // Wait for sign-in to complete (grid should appear)
      await page.waitForSelector('.grid-canvas', { timeout: 5000 });

      // Check column headers A-Z
      const colHeaders = await page.$$('.col-header');
      assert.strictEqual(colHeaders.length, 26, 'Should have 26 column headers (A-Z)');

      // Verify column A header
      const colA = await page.textContent('.col-header:nth-child(1)');
      assert.strictEqual(colA.trim(), 'A', 'First column header should be A');

      // Verify column Z header
      const colZ = await page.textContent('.col-header:nth-child(26)');
      assert.strictEqual(colZ.trim(), 'Z', '26th column header should be Z');

      // Check row headers 1-100
      const rowHeaders = await page.$$('.row-header');
      assert.strictEqual(rowHeaders.length, 100, 'Should have 100 row headers');

      // Click cell C3
      const cellC3 = await page.$('.cell[data-row="2"][data-col="2"]');
      assert.ok(cellC3, 'Cell C3 should exist');
      await cellC3.click();

      // Check formula bar shows C3
      const formulaBarText = await page.textContent('.formula-bar-address');
      assert.strictEqual(formulaBarText.trim(), 'C3', 'Formula bar should show C3');

      await context.close();
    });
  });

  describe('Cell editing and formula calculation', () => {
    test('type 5 in A1, 7 in A2, =A1+A2 in A3: A3 shows 12', async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      page = await context.newPage();

      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      // Sign in (create account)
      const email = `calc-${Date.now()}@example.com`;
      const password = 'TestPass123!';
      await page.fill('input[type="email"]', email);
      await page.fill('input[type="password"]', password);
      await page.click('button[type="submit"]');
      await page.waitForSelector('.grid-canvas', { timeout: 5000 });

      // Click A1 and type 5
      const cellA1 = await page.$('.cell[data-row="0"][data-col="0"]');
      await cellA1.dblclick();
      await page.fill('.formula-bar-input', '5');
      await page.press('.formula-bar-input', 'Enter');

      // Click A2 and type 7
      const cellA2 = await page.$('.cell[data-row="1"][data-col="0"]');
      await cellA2.dblclick();
      await page.fill('.formula-bar-input', '7');
      await page.press('.formula-bar-input', 'Enter');

      // Click A3 and enter formula
      const cellA3 = await page.$('.cell[data-row="2"][data-col="0"]');
      await cellA3.dblclick();
      await page.fill('.formula-bar-input', '=A1+A2');
      await page.press('.formula-bar-input', 'Enter');

      // Check A3 shows 12
      const cellA3Text = await page.textContent('.cell[data-row="2"][data-col="0"]');
      assert.strictEqual(cellA3Text.trim(), '12', 'A3 should show 12 (5+7)');

      await context.close();
    });
  });

  describe('Responsive layout', () => {
    test('at 390x844 the rail becomes bottom tab bar', async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      page = await context.newPage();

      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      // Sign in first
      const email = `mobile-${Date.now()}@example.com`;
      const password = 'TestPass123!';
      await page.fill('input[type="email"]', email);
      await page.fill('input[type="password"]', password);
      await page.click('button[type="submit"]');
      await page.waitForSelector('.grid-canvas', { timeout: 5000 });

      // Check tab bar exists
      const tabBar = await page.$('.df-tabbar');
      assert.ok(tabBar, 'Bottom tab bar should be visible on mobile');

      // Check left rail is hidden
      const rail = await page.$('.app-left-rail');
      if (rail) {
        const isVisible = await page.evaluate(el => {
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden';
        }, rail);
        assert.strictEqual(isVisible, false, 'Left rail should be hidden on mobile');
      }

      await context.close();
    });
  });

  describe('Screenshots', () => {
    test('saves 1440x900 and 390x844 screenshots', async () => {
      // 1440x900 screenshot
      const context1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      page = await context1.newPage();
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.screenshot({ path: 'tests/ui/shots/shell-1440x900.png' });
      await context1.close();

      // 390x844 screenshot
      const context2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
      page = await context2.newPage();
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.screenshot({ path: 'tests/ui/shots/shell-390x844.png' });
      await context2.close();

      // Verify files exist
      const fs = await import('fs');
      assert.ok(fs.existsSync('tests/ui/shots/shell-1440x900.png'), '1440x900 screenshot should exist');
      assert.ok(fs.existsSync('tests/ui/shots/shell-390x844.png'), '390x844 screenshot should exist');
    });
  });
});