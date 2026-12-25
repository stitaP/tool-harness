import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import {
  DESKTOP_BREAKPOINT,
  SIDEBAR_WIDTH,
  TOOLBAR_HEIGHT,
  FORMULA_BAR_HEIGHT,
  STATUS_BAR_HEIGHT,
  isDesktopViewport,
  createDesktopLayout,
  createSheetTabs,
} from '../../src/ui/layouts/desktop.mjs';

import {
  DEFAULT_SHORTCUTS,
  normalizeShortcut,
  createShortcutRegistry,
} from '../../src/ui/shortcuts.mjs';

import {
  CONTEXT_MENU_ITEMS,
  createContextMenu,
  attachContextMenu,
} from '../../src/ui/context-menu.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CSS_PATH = join(ROOT, 'src/ui/layouts/desktop.css');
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

/** Extract the body of a top-level @media block from any CSS string. */
function mediaBlockFromCss(cssContent, condition) {
  const marker = `@media ${condition}`;
  const start = cssContent.indexOf(marker);
  if (start < 0) return null;
  let depth = 0;
  let i = cssContent.indexOf('{', start);
  const open = i;
  for (; i < cssContent.length; i += 1) {
    if (cssContent[i] === '{') depth += 1;
    else if (cssContent[i] === '}') {
      depth -= 1;
      if (depth === 0) return cssContent.slice(open + 1, i);
    }
  }
  return null;
}

describe('desktop layout CSS', () => {
  test('desktop layout activates at 1024px and not below', () => {
    assert.equal(DESKTOP_BREAKPOINT, 1024);
    assert.equal(isDesktopViewport(1023), false);
    assert.equal(isDesktopViewport(1024), true);
    assert.equal(isDesktopViewport(768), false);

    const desktop = mediaBlock('(min-width: 1024px)');
    assert.match(desktop, /\.gs-desktop-layout/, 'desktop media block must style .gs-desktop-layout');
    assert.match(desktop, /\.gs-sidebar/, 'desktop media block must style the sidebar');
    assert.match(desktop, /\.gs-toolbar/, 'desktop media block must style the toolbar');
    assert.match(desktop, /\.gs-formula-bar/, 'desktop media block must style the formula bar');
    assert.match(desktop, /\.gs-grid/, 'desktop media block must style the grid');
    assert.match(desktop, /\.gs-status-bar/, 'desktop media block must style the status bar');
  });

  test('desktop layout has correct grid template areas', () => {
    const desktop = mediaBlock('(min-width: 1024px)');
    assert.match(desktop, /grid-template-areas/, 'must define grid-template-areas');
    assert.match(desktop, /"sidebar toolbar"/, 'must have sidebar and toolbar in first row');
    assert.match(desktop, /"sidebar formula"/, 'must have sidebar and formula in second row');
    assert.match(desktop, /"sidebar grid"/, 'must have sidebar and grid in third row');
    assert.match(desktop, /"sidebar status"/, 'must have sidebar and status in fourth row');
  });

  test('sidebar has correct width', () => {
    assert.equal(SIDEBAR_WIDTH, 240);
    assert.match(css, /--gs-sidebar-width:\s*240px/);
  });

  test('toolbar has correct height', () => {
    assert.equal(TOOLBAR_HEIGHT, 48);
    assert.match(css, /--gs-toolbar-height:\s*48px/);
  });

  test('formula bar has correct height', () => {
    assert.equal(FORMULA_BAR_HEIGHT, 40);
    assert.match(css, /--gs-formula-bar-height:\s*40px/);
  });

  test('status bar has correct height', () => {
    assert.equal(STATUS_BAR_HEIGHT, 32);
    assert.match(css, /--gs-status-bar-height:\s*32px/);
  });
});

describe('desktop layout module', () => {
  let dom;
  let doc;

  before(() => {
    dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
    doc = dom.window.document;
  });

  after(() => {
    dom.window.close();
  });

  test('creates desktop layout with sidebar, toolbar, formula bar, grid, and status bar', () => {
    const controller = createDesktopLayout({
      document: doc,
      sheets: ['Sheet1', 'Sheet2'],
      activeSheet: 0,
    });
    doc.body.appendChild(controller.element);

    assert.ok(controller.element.classList.contains('gs-desktop-layout'));
    assert.ok(controller.sidebar.classList.contains('gs-sidebar'));
    assert.ok(controller.toolbar.classList.contains('gs-toolbar'));
    assert.ok(controller.formulaBar.classList.contains('gs-formula-bar'));
    assert.ok(controller.grid.classList.contains('gs-grid'));
    assert.ok(controller.statusBar.classList.contains('gs-status-bar'));
    assert.ok(controller.contextMenu.classList.contains('gs-context-menu'));
  });

  test('formula bar has cell reference and input', () => {
    const controller = createDesktopLayout({ document: doc });
    doc.body.appendChild(controller.element);

    assert.ok(controller.cellRef, 'cell reference element must exist');
    assert.equal(controller.cellRef.textContent, 'A1');
    assert.equal(controller.formulaInput.tagName, 'INPUT');
    assert.ok(controller.formulaInput.classList.contains('gs-formula-input'));
  });

  test('sheet tabs are created correctly', () => {
    const controller = createDesktopLayout({
      document: doc,
      sheets: ['Sheet1', 'Sheet2', 'Sheet3'],
    });
    doc.body.appendChild(controller.element);

    assert.equal(controller.getSheets().length, 3);
    assert.equal(controller.getActiveSheet(), 0);
  });

  test('sheet tabs controller works', () => {
    const tabs = createSheetTabs({
      document: doc,
      sheets: ['Sheet1', 'Sheet2'],
      activeSheet: 0,
    });

    assert.equal(tabs.getSheets().length, 2);
    assert.equal(tabs.getActiveSheet(), 0);

    tabs.setActiveSheet(1);
    assert.equal(tabs.getActiveSheet(), 1);

    tabs.setSheets(['A', 'B', 'C']);
    assert.equal(tabs.getSheets().length, 3);
  });

  test('context menu can be shown and hidden', () => {
    const controller = createDesktopLayout({ document: doc });
    doc.body.appendChild(controller.element);

    controller.showContextMenu(100, 200, controller.grid);
    assert.equal(controller.contextMenu.hidden, false);
    assert.equal(controller.contextMenu.style.left, '100px');
    assert.equal(controller.contextMenu.style.top, '200px');

    controller.hideContextMenu();
    assert.equal(controller.contextMenu.hidden, true);
  });

  test('context menu can have items added', () => {
    const controller = createDesktopLayout({ document: doc });
    doc.body.appendChild(controller.element);

    controller.addContextMenuItem('Copy', () => {});
    controller.addContextMenuItem('Paste', () => {});

    const items = controller.contextMenu.querySelectorAll('.gs-context-menu-item');
    assert.equal(items.length, 2);
    assert.equal(items[0].textContent, 'Copy');
    assert.equal(items[1].textContent, 'Paste');
  });
});

describe('keyboard shortcuts registry', () => {
  let registry;

  test('creates registry with default shortcuts', () => {
    registry = createShortcutRegistry({ document: globalThis.document });

    assert.equal(registry.has('ctrl+c'), true);
    assert.equal(registry.has('ctrl+v'), true);
    assert.equal(registry.has('ctrl+x'), true);
    assert.equal(registry.has('ctrl+z'), true);
    assert.equal(registry.has('ctrl+y'), true);
    assert.equal(registry.has('ctrl+f'), true);
    assert.equal(registry.has('f2'), true);
    assert.equal(registry.has('escape'), true);
  });

  test('normalizes keyboard events correctly', () => {
    // Create mock events
    const createMockEvent = (key, ctrlKey = false, metaKey = false, shiftKey = false, altKey = false) => ({
      key,
      ctrlKey,
      metaKey,
      shiftKey,
      altKey,
    });

    assert.equal(normalizeShortcut(createMockEvent('c', true)), 'ctrl+c');
    assert.equal(normalizeShortcut(createMockEvent('v', true)), 'ctrl+v');
    assert.equal(normalizeShortcut(createMockEvent('x', true)), 'ctrl+x');
    assert.equal(normalizeShortcut(createMockEvent('z', true)), 'ctrl+z');
    assert.equal(normalizeShortcut(createMockEvent('y', true)), 'ctrl+y');
    assert.equal(normalizeShortcut(createMockEvent('z', true, false, true)), 'ctrl+shift+z');
    assert.equal(normalizeShortcut(createMockEvent('f', true)), 'ctrl+f');
    assert.equal(normalizeShortcut(createMockEvent('Enter')), 'enter');
    assert.equal(normalizeShortcut(createMockEvent('Escape')), 'escape');
    assert.equal(normalizeShortcut(createMockEvent('ArrowUp')), 'arrowup');
    assert.equal(normalizeShortcut(createMockEvent('ArrowDown')), 'arrowdown');
    assert.equal(normalizeShortcut(createMockEvent('ArrowLeft')), 'arrowleft');
    assert.equal(normalizeShortcut(createMockEvent('ArrowRight')), 'arrowright');
    assert.equal(normalizeShortcut(createMockEvent('Tab')), 'tab');
    assert.equal(normalizeShortcut(createMockEvent('F2')), 'f2');
  });

  test('does not normalize single character keys without modifiers', () => {
    assert.equal(normalizeShortcut({ key: 'a', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), null);
    assert.equal(normalizeShortcut({ key: 'b', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), null);
  });

  test('registers and unregisters shortcuts', () => {
    registry.register('ctrl+d', 'delete');
    assert.equal(registry.has('ctrl+d'), true);
    assert.equal(registry.get('ctrl+d'), 'delete');

    registry.unregister('ctrl+d');
    assert.equal(registry.has('ctrl+d'), false);
  });

  test('clears all shortcuts', () => {
    registry.clear();
    assert.equal(registry.has('ctrl+c'), false);
    assert.equal(registry.has('ctrl+v'), false);
  });

  test('starts and stops listening', () => {
    // Create a new registry with a mock document
    const mockDoc = {
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    registry = createShortcutRegistry({ document: mockDoc });
    
    registry.start();
    assert.equal(registry.isActive(), true);

    registry.stop();
    assert.equal(registry.isActive(), false);
  });

  test('handles shortcut events', () => {
    // Create a new registry with a mock document
    const mockDoc = {
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    registry = createShortcutRegistry({ document: mockDoc });
    registry.clear();
    registry.register('ctrl+c', 'copy');
    registry.start();

    let copyCalled = false;
    registry.on('copy', () => { copyCalled = true; });

    const event = {
      key: 'c',
      ctrlKey: true,
      preventDefault: () => {},
      stopPropagation: () => {},
    };

    registry.handleEvent(event);
    assert.equal(copyCalled, true);

    registry.stop();
  });
});

describe('context menu component', () => {
  let dom;
  let doc;

  before(() => {
    dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
    doc = dom.window.document;
  });

  after(() => {
    dom.window.close();
  });

  test('creates context menu element', () => {
    const menu = createContextMenu({ document: doc });
    assert.ok(menu.element.classList.contains('gs-context-menu'));
    assert.equal(menu.element.getAttribute('role'), 'menu');
    assert.equal(menu.is_open(), false);
  });

  test('shows and hides context menu', () => {
    const menu = createContextMenu({ document: doc });

    menu.show(100, 200);
    assert.equal(menu.is_open(), true);
    assert.equal(menu.element.hidden, false);
    assert.equal(menu.element.style.left, '100px');
    assert.equal(menu.element.style.top, '200px');

    menu.hide();
    assert.equal(menu.is_open(), false);
    assert.equal(menu.element.hidden, true);
  });

  test('populates menu with items for cell context', () => {
    const menu = createContextMenu({ document: doc });

    menu.populate('cell');
    const items = menu.element.querySelectorAll('.gs-context-menu-item');
    assert.ok(items.length > 0, 'menu should have items');

    // Check for expected items
    const labels = Array.from(items).map(i => i.textContent);
    assert.ok(labels.includes('Cut'), 'should have Cut option');
    assert.ok(labels.includes('Copy'), 'should have Copy option');
    assert.ok(labels.includes('Paste'), 'should have Paste option');
  });

  test('populates menu with items for sheet context', () => {
    const menu = createContextMenu({ document: doc });

    menu.populate('sheet');
    const items = menu.element.querySelectorAll('.gs-context-menu-item');
    const labels = Array.from(items).map(i => i.textContent);

    assert.ok(labels.includes('Rename'), 'should have Rename option');
    assert.ok(labels.includes('Delete'), 'should have Delete option');
  });

  test('populates menu with items for column context', () => {
    const menu = createContextMenu({ document: doc });

    menu.populate('column');
    const items = menu.element.querySelectorAll('.gs-context-menu-item');
    const labels = Array.from(items).map(i => i.textContent);

    assert.ok(labels.includes('Insert column left'), 'should have Insert column left option');
    assert.ok(labels.includes('Delete column'), 'should have Delete column option');
  });

  test('adds items dynamically', () => {
    const menu = createContextMenu({ document: doc });

    menu.addItem({ label: 'Custom Action', action: 'custom' });
    const items = menu.element.querySelectorAll('.gs-context-menu-item');
    assert.equal(items.length, 1);
    assert.equal(items[0].textContent, 'Custom Action');
  });

  test('handles keyboard navigation', () => {
    const menu = createContextMenu({ document: doc });
    doc.body.appendChild(menu.element);

    menu.populate('cell');
    menu.show(0, 0);

    const items = menu.element.querySelectorAll('.gs-context-menu-item');
    assert.ok(items.length >= 2, 'should have at least 2 items');

    // Test Escape key hides menu
    const escapeEvent = new doc.defaultView.KeyboardEvent('keydown', { key: 'Escape' });
    menu.element.dispatchEvent(escapeEvent);
    assert.equal(menu.is_open(), false, 'Escape should hide menu');

    // Re-show menu for next tests
    menu.show(0, 0);
    assert.equal(menu.is_open(), true);

    // Test that menu has items for navigation
    assert.ok(items.length >= 2, 'should have items for navigation');
  });

  test('emits events when actions are triggered', () => {
    const menu = createContextMenu({ document: doc });

    let actionReceived = null;
    menu.on('action', (data) => { actionReceived = data; });

    menu.populate('cell');
    const items = menu.element.querySelectorAll('.gs-context-menu-item');

    // Click the first item (Cut)
    items[0].click();

    assert.ok(actionReceived, 'should receive action event');
    assert.equal(actionReceived.action, 'cut');
  });
});

describe('context menu attachment', () => {
  let dom;
  let doc;

  before(() => {
    dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
    doc = dom.window.document;
  });

  after(() => {
    dom.window.close();
  });

  test('attaches context menu to element', () => {
    const target = doc.createElement('div');
    doc.body.appendChild(target);

    const attachment = attachContextMenu({
      target,
      document: doc,
      contextType: 'cell',
    });

    assert.ok(attachment.menu, 'should have menu');
    assert.ok(attachment.menu.is_open() === false, 'menu should not be open initially');

    // Simulate right-click
    const contextMenuEvent = new doc.defaultView.MouseEvent('contextmenu', {
      clientX: 100,
      clientY: 100,
      bubbles: true,
      cancelable: true,
    });

    target.dispatchEvent(contextMenuEvent);

    assert.ok(attachment.menu.is_open(), 'menu should be open after contextmenu event');

    attachment.detach();
  });

  test('detaches context menu from element', () => {
    const target = doc.createElement('div');
    doc.body.appendChild(target);

    const attachment = attachContextMenu({
      target,
      document: doc,
      contextType: 'cell',
    });

    attachment.detach();

    // Menu should be hidden after detach
    assert.equal(attachment.menu.is_open(), false);
  });
});

describe('layout breakpoint', () => {
  test('phone layout is hidden at desktop breakpoint', () => {
    // Phone CSS should have media query that hides phone layout at tablet/desktop
    const phoneCssPath = join(ROOT, 'src/ui/layouts/phone.css');
    const phoneCss = readFileSync(phoneCssPath, 'utf8');

    // Phone layout is hidden at min-width: 640px (tablet/desktop)
    const phoneTabletMedia = mediaBlockFromCss(phoneCss, '(min-width: 640px)');
    assert.ok(phoneTabletMedia, 'phone.css must contain media query for tablet/desktop');
    assert.match(phoneTabletMedia, /\.gs-phone-layout/, 'media should include phone layout');
    assert.match(phoneTabletMedia, /display:\s*none/, 'phone layout must be hidden at tablet/desktop');
  });

  test('desktop layout CSS exists and is valid', () => {
    // Desktop CSS should exist
    assert.ok(css.length > 0, 'desktop.css should not be empty');
    assert.match(css, /\.gs-desktop-layout/, 'desktop.css should define .gs-desktop-layout');
  });
});