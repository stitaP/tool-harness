// GridSight desktop layout (US00812)
// Multi-pane layout for desktop (>= 1024px): sidebar, toolbar, formula bar, grid, status bar.
// Plain ES module, no build step. Works in the browser and in jsdom.

/** Viewport width (px) at which the desktop layout becomes active. */
export const DESKTOP_BREAKPOINT = 1024;

/** Width of the sidebar in CSS pixels. */
export const SIDEBAR_WIDTH = 240;

/** Height of the toolbar in CSS pixels. */
export const TOOLBAR_HEIGHT = 48;

/** Height of the formula bar in CSS pixels. */
export const FORMULA_BAR_HEIGHT = 40;

/** Height of the status bar in CSS pixels. */
export const STATUS_BAR_HEIGHT = 32;

/**
 * True when the given viewport width should use the desktop layout.
 * @param {number} width - viewport width in CSS pixels
 * @returns {boolean}
 */
export function isDesktopViewport(width) {
  return Number(width) >= DESKTOP_BREAKPOINT;
}

/**
 * Create the desktop layout DOM.
 *
 * Structure:
 *   .gs-desktop-layout
 *     .gs-sidebar
 *       .gs-sidebar-header
 *       .gs-sidebar-nav
 *     .gs-toolbar
 *     .gs-formula-bar
 *     .gs-grid
 *     .gs-status-bar
 *     .gs-context-menu
 *
 * @param {Object} [options]
 * @param {Document} [options.document] - document to build in (JSDOM friendly)
 * @param {string[]} [options.sheets] - sheet names
 * @param {number} [options.activeSheet] - index of the active sheet
 * @returns {Object} controller
 */
export function createDesktopLayout(options = {}) {
  const {
    document: doc = globalThis.document,
    sheets = ['Sheet1'],
    activeSheet = 0,
  } = options;

  if (!doc) throw new Error('createDesktopLayout requires a document');

  const root = doc.createElement('div');
  root.className = 'gs-desktop-layout';
  root.id = 'gs-desktop-layout';

  // Sidebar
  const sidebar = doc.createElement('div');
  sidebar.className = 'gs-sidebar';
  sidebar.id = 'gs-sidebar';

  const sidebarHeader = doc.createElement('div');
  sidebarHeader.className = 'gs-sidebar-header';

  const sidebarNav = doc.createElement('div');
  sidebarNav.className = 'gs-sidebar-nav';

  const navButtons = ['New', 'Open', 'Save', 'Export'];
  for (const label of navButtons) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    sidebarNav.appendChild(btn);
  }

  sidebar.appendChild(sidebarHeader);
  sidebar.appendChild(sidebarNav);

  // Toolbar
  const toolbar = doc.createElement('div');
  toolbar.className = 'gs-toolbar';
  toolbar.id = 'gs-toolbar';

  // Formula Bar
  const formulaBar = doc.createElement('div');
  formulaBar.className = 'gs-formula-bar';
  formulaBar.id = 'gs-formula-bar';
  formulaBar.setAttribute('role', 'toolbar');
  formulaBar.setAttribute('aria-label', 'Formula bar');

  const cellRef = doc.createElement('span');
  cellRef.className = 'gs-cell-ref';
  cellRef.id = 'gs-cell-ref';
  cellRef.textContent = 'A1';

  const formulaInput = doc.createElement('input');
  formulaInput.type = 'text';
  formulaInput.className = 'gs-formula-input';
  formulaInput.id = 'gs-formula-input';
  formulaInput.setAttribute('aria-label', 'Cell formula or value');
  formulaInput.autocomplete = 'off';

  formulaBar.appendChild(cellRef);
  formulaBar.appendChild(formulaInput);

  // Grid
  const grid = doc.createElement('div');
  grid.className = 'gs-grid';
  grid.id = 'gs-grid';

  const table = doc.createElement('table');
  table.className = 'gs-grid-table';

  grid.appendChild(table);

  // Status Bar
  const statusBar = doc.createElement('div');
  statusBar.className = 'gs-status-bar';
  statusBar.id = 'gs-status-bar';

  const statusLeft = doc.createElement('div');
  statusLeft.id = 'gs-status-left';

  const statusRight = doc.createElement('div');
  statusRight.id = 'gs-status-right';

  statusBar.appendChild(statusLeft);
  statusBar.appendChild(statusRight);

  // Context Menu
  const contextMenu = doc.createElement('div');
  contextMenu.className = 'gs-context-menu';
  contextMenu.id = 'gs-context-menu';
  contextMenu.setAttribute('role', 'menu');
  contextMenu.hidden = true;

  // Sheet tabs container (for context menu)
  const sheetTabsContainer = doc.createElement('div');
  sheetTabsContainer.className = 'gs-sheet-tabs';
  sheetTabsContainer.id = 'gs-sheet-tabs';

  root.appendChild(sidebar);
  root.appendChild(toolbar);
  root.appendChild(formulaBar);
  root.appendChild(grid);
  root.appendChild(statusBar);
  root.appendChild(contextMenu);
  root.appendChild(sheetTabsContainer);

  const state = {
    sheets: [...sheets],
    activeSheet: Math.max(0, Math.min(activeSheet, sheets.length - 1)),
  };

  const listeners = new Map();

  const controller = {
    element: root,
    sidebar,
    toolbar,
    formulaBar,
    formulaInput,
    cellRef,
    grid,
    table,
    statusBar,
    contextMenu,
    sheetTabsContainer,
    state,

    /** Current sheet names. */
    getSheets() {
      return [...state.sheets];
    },

    /** Index of the active sheet. */
    getActiveSheet() {
      return state.activeSheet;
    },

    /** Activate a sheet by index and notify listeners. */
    setActiveSheet(index) {
      if (index < 0 || index >= state.sheets.length) return false;
      state.activeSheet = index;
      controller.emit('sheet-change', index);
      return true;
    },

    /** Replace the sheet list. */
    setSheets(nextSheets) {
      state.sheets = [...nextSheets];
      if (state.activeSheet >= state.sheets.length) {
        state.activeSheet = Math.max(0, state.sheets.length - 1);
      }
      controller.emit('sheet-change', state.activeSheet);
    },

    /** Get the currently selected cell reference. */
    getSelectedCell() {
      return cellRef.textContent;
    },

    /** Set the currently selected cell reference. */
    setSelectedCell(ref) {
      cellRef.textContent = ref;
    },

    /** Show the context menu at viewport coordinates. */
    showContextMenu(x = 0, y = 0, target = null) {
      contextMenu.hidden = false;
      contextMenu.style.left = `${x}px`;
      contextMenu.style.top = `${y}px`;
      controller.emit('context-menu', { x, y, target });
      return contextMenu;
    },

    /** Hide the context menu. */
    hideContextMenu() {
      contextMenu.hidden = true;
    },

    /** Add an item to the context menu. */
    addContextMenuItem(label, action) {
      const item = doc.createElement('button');
      item.type = 'button';
      item.className = 'gs-context-menu-item';
      item.setAttribute('role', 'menuitem');
      item.textContent = label;
      item.addEventListener('click', action);
      contextMenu.appendChild(item);
      return item;
    },

    /** Clear all context menu items. */
    clearContextMenu() {
      contextMenu.innerHTML = '';
    },

    /** Focus the grid (for accessibility). */
    focusGrid() {
      grid.setAttribute('tabindex', '0');
      grid.focus();
    },

    /** Blur the grid. */
    blurGrid() {
      grid.blur();
    },

    on(event, callback) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(callback);
    },

    off(event, callback) {
      const callbacks = listeners.get(event);
      if (!callbacks) return;
      const index = callbacks.indexOf(callback);
      if (index > -1) callbacks.splice(index, 1);
    },

    emit(event, data) {
      const callbacks = listeners.get(event);
      if (callbacks) callbacks.forEach((cb) => cb(data));
    },
  };

  return controller;
}

/**
 * Create sheet tabs for desktop layout.
 *
 * Structure:
 *   .gs-sheet-tabs
 *     .gs-sheet-tab (repeated)
 *
 * @param {Object} options
 * @param {Document} [options.document]
 * @param {string[]} [options.sheets]
 * @param {number} [options.activeSheet]
 * @returns {Object} controller
 */
export function createSheetTabs(options = {}) {
  const {
    document: doc = globalThis.document,
    sheets = ['Sheet1'],
    activeSheet = 0,
  } = options;

  const container = doc.createElement('div');
  container.className = 'gs-sheet-tabs';
  container.id = 'gs-sheet-tabs';

  const tabsList = doc.createElement('div');
  tabsList.className = 'gs-sheet-tabs-list';

  const state = {
    sheets: [...sheets],
    activeSheet: Math.max(0, Math.min(activeSheet, sheets.length - 1)),
  };

  const listeners = new Map();

  function renderTabs() {
    tabsList.innerHTML = '';
    state.sheets.forEach((name, index) => {
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.className = index === state.activeSheet ? 'gs-sheet-tab active' : 'gs-sheet-tab';
      tab.dataset.index = String(index);
      tab.dataset.sheet = name;
      tab.textContent = name;
      tab.addEventListener('click', () => {
        controller.setActiveSheet(index);
      });
      tabsList.appendChild(tab);
    });
  }

  renderTabs();
  container.appendChild(tabsList);

  const controller = {
    element: container,
    tabsList,
    state,

    getSheets() {
      return [...state.sheets];
    },

    getActiveSheet() {
      return state.activeSheet;
    },

    setActiveSheet(index) {
      if (index < 0 || index >= state.sheets.length) return false;
      state.activeSheet = index;
      renderTabs();
      controller.emit('sheet-change', index);
      return true;
    },

    setSheets(nextSheets) {
      state.sheets = [...nextSheets];
      if (state.activeSheet >= state.sheets.length) {
        state.activeSheet = Math.max(0, state.sheets.length - 1);
      }
      renderTabs();
    },

    on(event, callback) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(callback);
    },

    off(event, callback) {
      const callbacks = listeners.get(event);
      if (!callbacks) return;
      const index = callbacks.indexOf(callback);
      if (index > -1) callbacks.splice(index, 1);
    },

    emit(event, data) {
      const callbacks = listeners.get(event);
      if (callbacks) callbacks.forEach((cb) => cb(data));
    },
  };

  return controller;
}