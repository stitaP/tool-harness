// US0245: UI quality pass, checked in a real browser at 1440x900 and 390x844.
// Shell regions never overlap, every button has a name, focus is visible, text contrast >= 4.5:1,
// 44px touch targets on the phone, empty states with a hint and a primary action, one font family,
// keyboard reachable grid. Screenshots go to tests/ui/shots/quality-*.png.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { startServer } from '../../server.mjs';

const require = createRequire('/Users/prasu/Documents/GitHub/tool-harness/agent/package.json');   // the harness's playwright-core matches the installed browsers
const { chromium } = require('playwright-core');

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const SCREENS = ['sheets', 'dashboard', 'analyze'];
let server, baseUrl, browser, session;

async function openApp(viewport) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', storageState: session });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/401|auth\/me/.test(m.text())) errors.push(m.text()); });
  page.on('requestfailed', (r) => { if (!r.url().includes('/api/auth/me')) errors.push(`request failed: ${r.url()}`); });
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname;
    if (r.status() >= 400 && !(r.status() === 401 && /\/api\/auth\/(me|login)$/.test(path))) errors.push(`${r.status()} ${path}`);
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('.grid-canvas .cell');
  return { context, page, errors };
}

/** Sign in once and reuse the session: the login route allows 5 attempts per window (rate limit). */
async function signInOnce() {
  const context = await browser.newContext({ viewport: DESKTOP, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.fill('input[type="email"]', `quality-${Date.now()}@example.com`);
  await page.fill('input[type="password"]', 'TestPass123!');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.grid-canvas .cell');
  session = await context.storageState();
  await context.close();
}

async function show(page, view, phone) {
  await page.click(phone ? `#mobile-tabbar [data-tab="${view}"]` : `.app-left-rail [data-view="${view}"]`);
  await page.waitForTimeout(250);
}

/** The visible shell regions and their boxes. */
function shellBoxes(page, view) {
  return page.evaluate((view) => {
    const main = { sheets: '#spreadsheet-container', dashboard: '#dashboard-container', analyze: '#analyze-view' }[view];
    const regions = { header: '.app-header', rail: '.app-left-rail', formula: '#formula-bar', main, footer: '.app-footer', tabbar: '#mobile-tabbar' };
    const out = {};
    for (const [name, sel] of Object.entries(regions)) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[hidden]') || r.width < 1 || r.height < 1) continue;
      out[name] = { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    return out;
  }, view);
}

const overlaps = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

/** Visible buttons (and role=button / tab) with no accessible name. */
function unnamedButtons(page) {
  return page.evaluate(() => {
    const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim()
      || (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join('').trim()
      || [...(el.labels ?? [])].map((l) => l.textContent).join('').trim();
    return [...document.querySelectorAll('button, [role="button"], [role="tab"], input[type="color"], select')]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.closest('[hidden]') && getComputedStyle(el).visibility !== 'hidden'; })
      .filter((el) => !name(el))
      .map((el) => el.outerHTML.slice(0, 120));
  });
}

/** Visible text elements whose colour on their effective background is under 4.5:1. */
function lowContrast(page) {
  return page.evaluate(() => {
    const rgb = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
    const bgOf = (el) => {
      const layers = [];
      for (let n = el; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
      return layers.reverse().reduce((acc, c) => blend(c, acc), { r: 255, g: 255, b: 255, a: 1 });
    };
    const bad = [];
    const seen = new Set();
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('[hidden], svg, canvas, .grid-canvas, [aria-hidden="true"]')) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (el.disabled || el.closest('[disabled]')) continue;   // WCAG excludes disabled controls
      const fg = rgb(cs.color); if (!fg) continue;
      const bg = bgOf(el);
      const L1 = lum(blend(fg, bg)), L2 = lum(bg);
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      if (ratio < 4.5) {
        const key = `${el.tagName}.${el.className}`;
        if (seen.has(key)) continue;
        seen.add(key);
        bad.push(`${ratio.toFixed(2)} ${key} "${el.textContent.trim().slice(0, 30)}"`);
      }
    }
    return bad;
  });
}

describe('UI quality pass (US0245)', () => {
  before(async () => {
    server = await startServer(4800 + Math.floor(Math.random() * 500));
    baseUrl = `http://localhost:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    await signInOnce();
  });
  after(async () => {
    await browser?.close();
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  for (const [label, viewport] of [['desktop', DESKTOP], ['phone', PHONE]]) {
    test(`${label} ${viewport.width}x${viewport.height}: every screen has no overlap, named buttons, readable text and no errors`, async () => {
      const { context, page, errors } = await openApp(viewport);
      const phone = viewport === PHONE;
      for (const view of SCREENS) {
        await show(page, view, phone);
        await page.screenshot({ path: `tests/ui/shots/quality-${label}-${view}.png` });
        const boxes = await shellBoxes(page, view);
        assert.ok(boxes.main, `${view}: its main area is visible`);
        if (phone) {
          assert.ok(boxes.tabbar, `${view}: the bottom tab bar shows on a phone`);
          assert.equal(boxes.rail, undefined, `${view}: the side rail is hidden on a phone`);
        } else {
          assert.ok(boxes.rail, `${view}: the side rail shows on a laptop`);
        }
        const names = Object.keys(boxes);
        for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
          assert.ok(!overlaps(boxes[names[i]], boxes[names[j]]), `${label} ${view}: ${names[i]} ${JSON.stringify(boxes[names[i]])} overlaps ${names[j]} ${JSON.stringify(boxes[names[j]])}`);
        }
        for (const [n, b] of Object.entries(boxes)) assert.ok(b.x >= -1 && b.x + b.w <= viewport.width + 1, `${label} ${view}: ${n} runs off the side of the screen (${JSON.stringify(b)})`);
        assert.deepEqual(await unnamedButtons(page), [], `${label} ${view}: every button has an accessible name`);
        assert.deepEqual(await lowContrast(page), [], `${label} ${view}: text contrast is at least 4.5:1`);
      }
      assert.deepEqual(errors, [], 'no console errors or failed requests');
      await context.close();
    });
  }

  test('phone: the tab bar has Sheets, Dashboard and Analyze with 44px touch targets, and the formula bar sits above it', async () => {
    const { context, page } = await openApp(PHONE);
    const tabs = await page.$$eval('#mobile-tabbar [data-tab]', (els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      return { tab: el.dataset.tab, text: el.textContent.trim(), w: r.width, h: r.height };
    }));
    assert.deepEqual(tabs.map((t) => t.tab), SCREENS);
    for (const t of tabs) {
      assert.ok(t.h >= 44 && t.w >= 44, `${t.tab} tab is at least 44x44 (got ${t.w}x${t.h})`);
      assert.ok(t.text.length > 0, `${t.tab} tab has a visible label`);
    }
    const small = await page.$$eval('.app-header button, .app-footer button, #formula-bar button', (els) => els
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width < 44 || r.height < 44; })
      .map((el) => `${el.getAttribute('aria-label') || el.textContent.trim()} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`));
    assert.deepEqual(small, [], 'every visible button on the phone is at least 44x44');
    const formula = await page.$eval('#formula-bar', (el) => el.getBoundingClientRect().toJSON());
    const tabbar = await page.$eval('#mobile-tabbar', (el) => el.getBoundingClientRect().toJSON());
    assert.ok(formula.bottom <= tabbar.top + 1 && formula.top > 844 / 2, `the formula bar is at the bottom, just above the tab bar (formula ${formula.top}-${formula.bottom}, tab bar from ${tabbar.top})`);
    await context.close();
  });

  test('keyboard: tabbing through the toolbar shows a focus ring on every control, and grid cells move with arrows', async () => {
    const { context, page } = await openApp(DESKTOP);
    // reach the toolbar by keyboard (focus rings are :focus-visible, which a mouse click does not trigger)
    await page.locator('#toolbar .toolbar-btn').first().focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const controls = await page.locator('#toolbar button, #toolbar select, #toolbar input').count();
    assert.ok(controls >= 10, 'the toolbar has its controls');
    const noRing = [];
    for (let i = 0; i < controls; i++) {
      const ring = await page.evaluate(() => {
        const el = document.activeElement;
        const cs = getComputedStyle(el);
        const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
        const shadow = cs.boxShadow && cs.boxShadow !== 'none';
        return { ok: outline || shadow, what: el.getAttribute('aria-label') || el.dataset.action || el.tagName, inToolbar: !!el.closest('#toolbar') };
      });
      if (!ring.inToolbar) break;
      if (!ring.ok) noRing.push(ring.what);
      await page.keyboard.press('Tab');
    }
    assert.deepEqual(noRing, [], 'every toolbar control shows a focus ring');
    await page.click('.cell[data-row="0"][data-col="0"]');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    const focused = await page.evaluate(() => { const el = document.activeElement; return `${el.dataset.row},${el.dataset.col}`; });
    assert.equal(focused, '1,1', 'arrow keys move focus from A1 to B2');
    const ring = await page.evaluate(() => { const cs = getComputedStyle(document.activeElement); return (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2) || cs.boxShadow !== 'none'; });
    assert.ok(ring, 'the focused cell shows a focus ring');
    await context.close();
  });

  test('empty states: the dashboard with no tiles and Analyze with no insights each show a hint and a primary action', async () => {
    const { context, page } = await openApp(DESKTOP);
    for (const view of ['dashboard', 'analyze']) {
      await show(page, view, false);
      const empty = await page.evaluate((view) => {
        const root = document.querySelector(view === 'dashboard' ? '#dashboard-container' : '#analyze-view');
        const box = root?.querySelector('.empty-state');
        if (!box || box.closest('[hidden]') || !box.getBoundingClientRect().height) return null;
        const action = box.querySelector('button.primary, .btn-primary, button[data-primary]');
        return { text: box.textContent.trim().replace(/\s+/g, ' '), action: action?.textContent.trim() ?? null };
      }, view);
      assert.ok(empty, `${view}: shows an empty state`);
      assert.ok(empty.text.length > 10, `${view}: the empty state has a hint`);
      assert.ok(empty.action, `${view}: the empty state has a primary action`);
      if (view === 'dashboard') {
        await page.click('#dashboard-container .empty-state button');
        await page.waitForSelector('#add-tile-dialog[open]');
        await page.keyboard.press('Escape');
      }
    }
    await context.close();
  });

  test('one font family and one accent colour across the shell', async () => {
    const { context, page } = await openApp(DESKTOP);
    const fonts = await page.$$eval('.app-header *, .app-footer *, .app-left-rail *, #formula-bar *', (els) => [...new Set(els
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || /^(INPUT|SELECT|BUTTON)$/.test(el.tagName))
      .map((el) => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim()))]);
    assert.equal(fonts.length, 1, `one font family, got ${fonts.join(' | ')}`);
    const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--gs-brand').trim());
    assert.match(accent, /^#?[0-9a-f]{3,8}$/i, 'the accent colour is a token');
    await context.close();
  });
});
