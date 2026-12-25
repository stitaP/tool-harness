import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import {
  PHONE_BREAKPOINT,
  TOUCH_TARGET_MIN,
  FORMULA_BAR_MIN_HEIGHT,
  LONG_PRESS_DURATION_MS,
  SWIPE_THRESHOLD_PX,
  isPhoneViewport,
  measureTouchTarget,
  meetsTouchTarget,
  createPhoneLayout,
  attachTouchHandlers,
  handleVirtualKeyboard,
} from '../../src/ui/layouts/phone.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CSS_PATH = join(ROOT, 'src/ui/layouts/phone.css');
const css = readFileSync(CSS_PATH, 'utf8');

/** Extract the body of a top-level @media block by its condition text. */
function mediaBlock(condition) {
  const marker = `@media ${condition}`;
  const start = css.indexOf(marker);
  assert.ok(start >= 0, `CSS must contain ${marker}`);
  let depth = 0;
  let i = css.indexOf('{', start);
  const open = i;
  for (; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`Unterminated @media ${condition}`);
}

function touchEvent(type, x, y, target) {
  const event = new target.ownerDocument.defaultView.Event(type, { bubbles: true, cancelable: true });
  const touch = { clientX: x, clientY: y, identifier: 0, target };
  event.touches = type === 'touchend' ? [] : [touch];
  event.changedTouches = [touch];
  return event;
}

describe('phone layout CSS', () => {
  test('phone layout activates below 640px and not at 640px', () => {
    assert.equal(PHONE_BREAKPOINT, 640);
    assert.equal(isPhoneViewport(639), true);
    assert.equal(isPhoneViewport(640), false);
    assert.equal(isPhoneViewport(1024), false);

    const phone = mediaBlock('(max-width: 639px)');
    assert.match(phone, /\.gs-phone-layout/, 'phone media block must style .gs-phone-layout');
    assert.match(phone, /\.gs-phone-formula-bar/, 'phone media block must style the formula bar');

    const desktop = mediaBlock('(min-width: 640px)');
    assert.match(desktop, /\.gs-phone-layout\s*\{[^}]*display:\s*none/, 'phone layout must be hidden at >=640px');
  });

  test('interactive elements are at least 48x48px', () => {
    assert.equal(TOUCH_TARGET_MIN, 48);
    assert.match(css, /--gs-touch-target-min:\s*48px/);

    const selectors = [
      '.gs-phone-formula-bar .formula-bar-btn',
      '.gs-phone-function-picker',
      '.gs-phone-function-picker-option',
      '.gs-phone-context-menu-item',
      '.gs-phone-sheet-tabs .sheet-tab',
      '.gs-phone-sheet-tabs .sheet-tab-add',
    ];
    // Find the rule block that declares the selector (selectors may be grouped).
    const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const ruleFor = (selector) => {
      const pattern = /([^{}]+)\{([^{}]*)\}/g;
      let match;
      while ((match = pattern.exec(cssNoComments)) !== null) {
        const prelude = match[1];
        if (prelude.split(',').some((part) => part.trim() === selector)) {
          return match[2];
        }
      }
      return null;
    };

    // Resolve min-width/min-height declarations, following var() references
    // into the :root token block, so the assertion is on real pixel values.
    const rootTokens = {};
    const rootBlock = cssNoComments.match(/:root\s*\{([\s\S]*?)\}/);
    if (rootBlock) {
      for (const m of rootBlock[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        rootTokens[m[1]] = m[2].trim();
      }
    }
    const resolve = (value) => {
      let out = value.trim();
      for (let i = 0; i < 5 && out.includes('var('); i += 1) {
        out = out.replace(/var\((--[\w-]+)(?:\s*,\s*([^)]*))?\)/g, (_, name, fallback) => {
          const token = rootTokens[name];
          return token !== undefined ? token : (fallback || '').trim();
        });
      }
      const px = out.match(/(-?[\d.]+)px/);
      return px ? Number(px[1]) : NaN;
    };

    for (const selector of selectors) {
      const block = ruleFor(selector);
      assert.ok(block !== null, `CSS must define ${selector}`);
      const widthMatch = block.match(/min-width:\s*([^;]+);/);
      const heightMatch = block.match(/min-height:\s*([^;]+);/);
      assert.ok(widthMatch, `${selector} needs a min-width`);
      assert.ok(heightMatch, `${selector} needs a min-height`);
      const width = resolve(widthMatch[1]);
      const height = resolve(heightMatch[1]);
      assert.ok(width >= TOUCH_TARGET_MIN, `${selector} min-width must be >= 48px (got ${width})`);
      assert.ok(height >= TOUCH_TARGET_MIN, `${selector} min-height must be >= 48px (got ${height})`);
    }
  });

  test('formula bar is fixed at the bottom with a 56px minimum height', () => {
    assert.equal(FORMULA_BAR_MIN_HEIGHT, 56);
    assert.match(css, /--gs-formula-bar-min-height:\s*56px/);

    const index = css.indexOf('.gs-phone-formula-bar {');
    assert.ok(index >= 0);
    const block = css.slice(index, css.indexOf('}', index));
    assert.match(block, /position:\s*fixed/);
    assert.match(block, /bottom:\s*0/);
    assert.match(block, /min-height:\s*var\(--gs-formula-bar-min-height\)/);
  });

  test('sheet tabs scroll horizontally with snap points and pan-y touch action', () => {
    const index = css.indexOf('.gs-phone-sheet-tabs .sheet-tabs-scroll,');
    assert.ok(index >= 0, 'CSS must define the sheet tabs scroll container');
    const block = css.slice(index, css.indexOf('}', index));
    assert.match(block, /overflow-x:\s*auto/);
    assert.match(block, /scroll-snap-type:\s*x\s+mandatory/);
    assert.match(block, /touch-action:\s*pan-y/);

    const tabIndex = css.indexOf('.gs-phone-sheet-tabs .sheet-tab {');
    assert.ok(tabIndex >= 0);
    const tabBlock = css.slice(tabIndex, css.indexOf('}', tabIndex));
    assert.match(tabBlock, /scroll-snap-align:\s*start/);
  });
});

describe('phone layout module', () => {
  let dom;
  let doc;

  before(() => {
    dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
    doc = dom.window.document;
  });

  after(() => {
    dom.window.close();
  });

  test('creates grid, formula bar with input/picker/accept/cancel, and sheet tabs', () => {
    const controller = createPhoneLayout({
      document: doc,
      sheets: ['Sheet1', 'Sheet2', 'Sheet3'],
      activeSheet: 0,
    });
    doc.body.appendChild(controller.element);

    assert.ok(controller.element.classList.contains('gs-phone-layout'));
    assert.ok(controller.grid.classList.contains('gs-phone-grid'));
    assert.ok(controller.formulaBar.classList.contains('gs-phone-formula-bar'));
    assert.equal(controller.formulaInput.tagName, 'INPUT');
    assert.ok(controller.functionPicker, 'function picker must exist');
    assert.ok(controller.acceptButton, 'accept button must exist');
    assert.ok(controller.cancelButton, 'cancel button must exist');
    assert.equal(controller.getSheets().length, 3);
    assert.equal(controller.sheetTabsList.querySelectorAll('.sheet-tab').length, 3);
    assert.equal(controller.sheetTabsList.querySelectorAll('.sheet-tab')[0].classList.contains('active'), true);
  });

  test('touch target measurement reports real element sizes', () => {
    const controller = createPhoneLayout({ document: doc });
    const button = controller.acceptButton;
    button.getBoundingClientRect = () => ({ width: 48, height: 48, top: 0, left: 0, right: 48, bottom: 48 });
    assert.deepEqual(measureTouchTarget(button), { width: 48, height: 48 });
    assert.equal(meetsTouchTarget(button), true);

    button.getBoundingClientRect = () => ({ width: 30, height: 20, top: 0, left: 0, right: 30, bottom: 20 });
    assert.equal(meetsTouchTarget(button), false);
  });

  test('formula bar stays visible when the virtual keyboard opens', () => {
    const controller = createPhoneLayout({ document: doc });
    doc.body.appendChild(controller.element);

    let scrolled = false;
    controller.formulaBar.scrollIntoView = () => { scrolled = true; };

    const keyboard = handleVirtualKeyboard({ controller, window: dom.window });
    assert.equal(keyboard.isKeyboardOpen(), false);
    assert.equal(controller.element.classList.contains('gs-keyboard-open'), false);

    keyboard.setKeyboardOpen(true);
    assert.equal(keyboard.isKeyboardOpen(), true);
    assert.equal(controller.element.classList.contains('gs-keyboard-open'), true);
    assert.equal(scrolled, true, 'formula bar must be scrolled into view when keyboard opens');

    // The formula bar is fixed to the bottom of the layout in both states.
    const cssIndex = css.indexOf('.gs-phone-formula-bar {');
    const block = css.slice(cssIndex, css.indexOf('}', cssIndex));
    assert.match(block, /position:\s*fixed/);
    assert.match(block, /bottom:\s*0/);

    keyboard.setKeyboardOpen(false);
    assert.equal(controller.element.classList.contains('gs-keyboard-open'), false);
    keyboard.destroy();
  });

  test('swiping the sheet tabs horizontally changes the active sheet', () => {
    const controller = createPhoneLayout({
      document: doc,
      sheets: ['Sheet1', 'Sheet2', 'Sheet3'],
    });
    doc.body.appendChild(controller.element);

    const swipes = [];
    controller.on('swipe', (payload) => swipes.push(payload));

    const handle = attachTouchHandlers({
      grid: controller.grid,
      sheetTabsScroll: controller.sheetTabsScroll,
      controller,
    });

    const scroll = controller.sheetTabsScroll;
    scroll.dispatchEvent(touchEvent('touchstart', 300, 100, scroll));
    scroll.dispatchEvent(touchEvent('touchend', 200, 105, scroll));

    assert.equal(swipes.length, 1);
    assert.equal(swipes[0].direction, 'next');
    assert.equal(controller.getActiveSheet(), 1);

    scroll.dispatchEvent(touchEvent('touchstart', 100, 100, scroll));
    scroll.dispatchEvent(touchEvent('touchend', 220, 100, scroll));
    assert.equal(swipes[1].direction, 'prev');
    assert.equal(controller.getActiveSheet(), 0);
    handle.destroy();
  });

  test('swipe threshold is respected', () => {
    assert.equal(SWIPE_THRESHOLD_PX, 50);
    const controller = createPhoneLayout({ document: doc, sheets: ['A', 'B'] });
    const swipes = [];
    controller.on('swipe', (p) => swipes.push(p));
    const handle = attachTouchHandlers({
      grid: controller.grid,
      sheetTabsScroll: controller.sheetTabsScroll,
      controller,
    });
    const scroll = controller.sheetTabsScroll;
    scroll.dispatchEvent(touchEvent('touchstart', 300, 100, scroll));
    scroll.dispatchEvent(touchEvent('touchend', 290, 100, scroll));
    assert.equal(swipes.length, 0);
    assert.equal(controller.getActiveSheet(), 0);
    handle.destroy();
  });

  test('long-press on a cell opens the context menu', async () => {
    const controller = createPhoneLayout({ document: doc });
    doc.body.appendChild(controller.element);

    const cell = doc.createElement('div');
    cell.className = 'cell';
    cell.dataset.row = '2';
    cell.dataset.col = '3';
    controller.grid.appendChild(cell);

    const longPresses = [];
    controller.on('long-press', (payload) => longPresses.push(payload));

    const handle = attachTouchHandlers({
      grid: controller.grid,
      sheetTabsScroll: controller.sheetTabsScroll,
      controller,
      longPressDuration: 20,
    });

    cell.dispatchEvent(touchEvent('touchstart', 120, 240, cell));
    await new Promise((resolve) => setTimeout(resolve, 60));
    cell.dispatchEvent(touchEvent('touchend', 120, 240, cell));

    assert.equal(longPresses.length, 1);
    assert.equal(longPresses[0].cell, cell);
    assert.equal(controller.contextMenu.hidden, false, 'context menu must be visible after long-press');
    assert.equal(controller.contextMenu.querySelectorAll('.gs-phone-context-menu-item').length > 0, true);

    handle.destroy();
  });

  test('tap selects a cell and drag-fill emits events', () => {
    const controller = createPhoneLayout({ document: doc });
    doc.body.appendChild(controller.element);

    const cellA = doc.createElement('div');
    cellA.className = 'cell';
    cellA.dataset.row = '0';
    cellA.dataset.col = '0';
    const cellB = doc.createElement('div');
    cellB.className = 'cell';
    cellB.dataset.row = '1';
    cellB.dataset.col = '0';
    controller.grid.appendChild(cellA);
    controller.grid.appendChild(cellB);

    const selections = [];
    const fills = [];
    controller.on('cell-select', (p) => selections.push(p));
    controller.on('drag-fill', (p) => fills.push(p));

    const handle = attachTouchHandlers({
      grid: controller.grid,
      sheetTabsScroll: controller.sheetTabsScroll,
      controller,
      longPressDuration: 500,
    });

    cellA.dispatchEvent(touchEvent('touchstart', 10, 10, cellA));
    cellA.dispatchEvent(touchEvent('touchend', 10, 10, cellA));
    assert.equal(selections.length, 1);
    assert.equal(selections[0].row, 0);
    assert.equal(selections[0].col, 0);

    const fillHandle = doc.createElement('div');
    fillHandle.className = 'gs-phone-fill-handle';
    fillHandle.dataset.cell = 'A1';
    controller.grid.appendChild(fillHandle);

    fillHandle.dispatchEvent(touchEvent('touchstart', 10, 10, fillHandle));
    cellB.dispatchEvent(touchEvent('touchmove', 10, 60, cellB));
    assert.equal(fills.length, 1);
    assert.equal(fills[0].to, cellB);

    handle.destroy();
  });

  test('function picker opens and inserts a function into the input', () => {
    const controller = createPhoneLayout({ document: doc });
    doc.body.appendChild(controller.element);

    assert.equal(controller.functionMenu.hidden, true);
    controller.functionPicker.dispatchEvent(new dom.window.Event('click', { bubbles: true }));
    assert.equal(controller.functionMenu.hidden, false);

    const option = controller.functionMenu.querySelector('[data-function="SUM"]');
    option.dispatchEvent(new dom.window.Event('click', { bubbles: true }));
    assert.equal(controller.formulaInput.value, 'SUM(');
    assert.equal(controller.functionMenu.hidden, true);
  });

  test('accept and cancel emit formula events', () => {
    const controller = createPhoneLayout({ document: doc });
    const accepted = [];
    const cancelled = [];
    controller.on('formula-accept', (v) => accepted.push(v));
    controller.on('formula-cancel', (v) => cancelled.push(v));

    controller.formulaInput.value = '=SUM(A1:A3)';
    controller.acceptButton.dispatchEvent(new dom.window.Event('click', { bubbles: true }));
    controller.cancelButton.dispatchEvent(new dom.window.Event('click', { bubbles: true }));

    assert.deepEqual(accepted, ['=SUM(A1:A3)']);
    assert.deepEqual(cancelled, ['=SUM(A1:A3)']);
  });

  test('long press duration constant is a real delay', () => {
    assert.equal(typeof LONG_PRESS_DURATION_MS, 'number');
    assert.ok(LONG_PRESS_DURATION_MS >= 300, 'long press must be at least 300ms');
  });
});
