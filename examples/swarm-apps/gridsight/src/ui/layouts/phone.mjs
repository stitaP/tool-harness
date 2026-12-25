// GridSight phone layout (US00811)
// Touch-first responsive layout for phones (< 640px): full-screen grid,
// bottom-fixed formula bar, swipeable sheet tabs, long-press context menu.
//
// Plain ES module, no build step. Works in the browser and in jsdom.

/** Viewport width (px) at and above which the phone layout is NOT active. */
export const PHONE_BREAKPOINT = 640;

/** Minimum interactive element size in CSS pixels (WCAG touch target). */
export const TOUCH_TARGET_MIN = 48;

/** Minimum height of the bottom formula bar in CSS pixels. */
export const FORMULA_BAR_MIN_HEIGHT = 56;

/** Milliseconds a touch must be held to trigger the context menu. */
export const LONG_PRESS_DURATION_MS = 500;

/** Minimum horizontal travel (px) for a touch to count as a swipe. */
export const SWIPE_THRESHOLD_PX = 50;

/** Functions offered by the phone formula bar function picker. */
export const PHONE_FUNCTIONS = ['SUM', 'AVERAGE', 'COUNT', 'MIN', 'MAX', 'IF'];

/** Default context-menu entries shown on long-press. */
export const CONTEXT_MENU_ITEMS = ['Cut', 'Copy', 'Paste', 'Insert row', 'Delete row'];

/**
 * True when the given viewport width should use the phone layout.
 * @param {number} width - viewport width in CSS pixels
 * @returns {boolean}
 */
export function isPhoneViewport(width) {
  return Number(width) < PHONE_BREAKPOINT;
}

/**
 * Measure an element's rendered size.
 * @param {Element} element
 * @returns {{width: number, height: number}}
 */
export function measureTouchTarget(element) {
  if (!element) return { width: 0, height: 0 };
  const rect = typeof element.getBoundingClientRect === 'function'
    ? element.getBoundingClientRect()
    : null;
  const width = rect && rect.width ? rect.width : (element.offsetWidth || 0);
  const height = rect && rect.height ? rect.height : (element.offsetHeight || 0);
  return { width, height };
}

/**
 * True when the element meets the minimum touch target size.
 * @param {Element} element
 * @returns {boolean}
 */
export function meetsTouchTarget(element) {
  const { width, height } = measureTouchTarget(element);
  return width >= TOUCH_TARGET_MIN && height >= TOUCH_TARGET_MIN;
}

/**
 * Create the phone layout DOM.
 *
 * Structure:
 *   .gs-phone-layout
 *     .gs-phone-grid            (grid area)
 *     .gs-phone-sheet-tabs      (.sheet-tabs-scroll > .sheet-tabs-list > .sheet-tab)
 *     .gs-phone-formula-bar     (input, function picker, accept, cancel)
 *     .gs-phone-context-menu    (long-press menu)
 *
 * @param {Object} [options]
 * @param {Document} [options.document] - document to build in (JSDOM friendly)
 * @param {string[]} [options.sheets] - sheet names
 * @param {number} [options.activeSheet] - index of the active sheet
 * @param {string[]} [options.functions] - function picker entries
 * @param {string[]} [options.contextMenuItems] - context menu entries
 * @returns {Object} controller
 */
export function createPhoneLayout(options = {}) {
  const {
    document: doc = globalThis.document,
    sheets = ['Sheet1'],
    activeSheet = 0,
    functions = PHONE_FUNCTIONS,
    contextMenuItems = CONTEXT_MENU_ITEMS,
  } = options;

  if (!doc) throw new Error('createPhoneLayout requires a document');

  const root = doc.createElement('div');
  root.className = 'gs-phone-layout';

  const grid = doc.createElement('div');
  grid.className = 'gs-phone-grid';
  grid.id = 'gs-phone-grid';

  const tabs = doc.createElement('div');
  tabs.className = 'gs-phone-sheet-tabs';
  tabs.id = 'gs-phone-sheet-tabs';

  const tabsScroll = doc.createElement('div');
  tabsScroll.className = 'sheet-tabs-scroll gs-phone-sheet-tabs-scroll';
  tabsScroll.id = 'gs-phone-sheet-tabs-scroll';

  const tabsList = doc.createElement('div');
  tabsList.className = 'sheet-tabs-list';
  tabsList.id = 'gs-phone-sheet-tabs-list';
  tabsScroll.appendChild(tabsList);

  const addBtn = doc.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'sheet-tab-add';
  addBtn.id = 'gs-phone-add-sheet';
  addBtn.textContent = '+';

  tabs.appendChild(tabsScroll);
  tabs.appendChild(addBtn);

  const formulaBar = doc.createElement('div');
  formulaBar.className = 'gs-phone-formula-bar';
  formulaBar.id = 'gs-phone-formula-bar';
  formulaBar.setAttribute('role', 'toolbar');
  formulaBar.setAttribute('aria-label', 'Formula bar');

  const cellRef = doc.createElement('div');
  cellRef.className = 'formula-bar-cell-ref';
  cellRef.id = 'gs-phone-cell-ref';
  cellRef.textContent = 'A1';

  const input = doc.createElement('input');
  input.type = 'text';
  input.className = 'formula-bar-input';
  input.id = 'gs-phone-formula-input';
  input.setAttribute('aria-label', 'Cell formula or value');
  input.autocomplete = 'off';

  const functionPicker = doc.createElement('button');
  functionPicker.type = 'button';
  functionPicker.className = 'gs-phone-function-picker';
  functionPicker.id = 'gs-phone-function-picker';
  functionPicker.textContent = 'fx';
  functionPicker.setAttribute('aria-haspopup', 'listbox');
  functionPicker.setAttribute('aria-expanded', 'false');

  const functionMenu = doc.createElement('div');
  functionMenu.className = 'gs-phone-function-picker-menu';
  functionMenu.id = 'gs-phone-function-menu';
  functionMenu.setAttribute('role', 'listbox');
  functionMenu.hidden = true;
  for (const fn of functions) {
    const option = doc.createElement('button');
    option.type = 'button';
    option.className = 'gs-phone-function-picker-option';
    option.setAttribute('role', 'option');
    option.dataset.function = fn;
    option.textContent = fn;
    functionMenu.appendChild(option);
  }

  const acceptBtn = doc.createElement('button');
  acceptBtn.type = 'button';
  acceptBtn.className = 'formula-bar-btn gs-phone-formula-accept';
  acceptBtn.id = 'gs-phone-formula-accept';
  acceptBtn.textContent = '✓';
  acceptBtn.setAttribute('aria-label', 'Accept edit');

  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'formula-bar-btn gs-phone-formula-cancel';
  cancelBtn.id = 'gs-phone-formula-cancel';
  cancelBtn.textContent = '✕';
  cancelBtn.setAttribute('aria-label', 'Cancel edit');

  formulaBar.appendChild(cellRef);
  formulaBar.appendChild(input);
  formulaBar.appendChild(functionPicker);
  formulaBar.appendChild(acceptBtn);
  formulaBar.appendChild(cancelBtn);
  formulaBar.appendChild(functionMenu);

  const contextMenu = doc.createElement('div');
  contextMenu.className = 'gs-phone-context-menu';
  contextMenu.id = 'gs-phone-context-menu';
  contextMenu.setAttribute('role', 'menu');
  contextMenu.hidden = true;
  for (const item of contextMenuItems) {
    const menuItem = doc.createElement('button');
    menuItem.type = 'button';
    menuItem.className = 'gs-phone-context-menu-item';
    menuItem.setAttribute('role', 'menuitem');
    menuItem.dataset.action = item;
    menuItem.textContent = item;
    contextMenu.appendChild(menuItem);
  }

  root.appendChild(grid);
  root.appendChild(tabs);
  root.appendChild(formulaBar);
  root.appendChild(contextMenu);

  const state = {
    sheets: [...sheets],
    activeSheet: Math.max(0, Math.min(activeSheet, sheets.length - 1)),
  };

  function renderTabs() {
    tabsList.innerHTML = '';
    state.sheets.forEach((name, index) => {
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.className = index === state.activeSheet ? 'sheet-tab active' : 'sheet-tab';
      tab.dataset.index = String(index);
      tab.dataset.sheet = name;
      tab.textContent = name;
      tabsList.appendChild(tab);
    });
  }

  renderTabs();

  const listeners = new Map();

  const controller = {
    element: root,
    grid,
    sheetTabs: tabs,
    sheetTabsScroll: tabsScroll,
    sheetTabsList: tabsList,
    formulaBar,
    formulaInput: input,
    cellRef,
    functionPicker,
    functionMenu,
    acceptButton: acceptBtn,
    cancelButton: cancelBtn,
    contextMenu,
    addButton: addBtn,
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
      renderTabs();
      controller.emit('sheet-change', index);
      return true;
    },

    /** Replace the sheet list. */
    setSheets(nextSheets) {
      state.sheets = [...nextSheets];
      if (state.activeSheet >= state.sheets.length) {
        state.activeSheet = Math.max(0, state.sheets.length - 1);
      }
      renderTabs();
    },

    /** Show the long-press context menu at viewport coordinates. */
    showContextMenu(x = 0, y = 0, cell = null) {
      contextMenu.hidden = false;
      contextMenu.style.left = `${x}px`;
      contextMenu.style.top = `${y}px`;
      controller.emit('context-menu', { x, y, cell });
      return contextMenu;
    },

    /** Hide the context menu. */
    hideContextMenu() {
      contextMenu.hidden = true;
    },

    /** Open/close the function picker menu. */
    toggleFunctionPicker(force) {
      const open = force === undefined ? functionMenu.hidden : Boolean(force);
      functionMenu.hidden = !open;
      functionPicker.setAttribute('aria-expanded', String(open));
      return open;
    },

    /** Scroll the formula bar into view (used when the keyboard opens). */
    scrollFormulaBarIntoView() {
      if (typeof formulaBar.scrollIntoView === 'function') {
        formulaBar.scrollIntoView({ block: 'end', behavior: 'smooth' });
      }
      return formulaBar;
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

    /** Remove listeners and detach from the DOM. */
    destroy() {
      listeners.clear();
      root.remove();
    },
  };

  // Function picker behaviour
  functionPicker.addEventListener('click', () => controller.toggleFunctionPicker());
  functionMenu.addEventListener('click', (event) => {
    const option = event.target.closest('[data-function]');
    if (!option) return;
    input.value = `${option.dataset.function}(`;
    controller.toggleFunctionPicker(false);
    controller.emit('function-pick', option.dataset.function);
  });

  // Accept / cancel
  acceptBtn.addEventListener('click', () => controller.emit('formula-accept', input.value));
  cancelBtn.addEventListener('click', () => controller.emit('formula-cancel', input.value));

  // Sheet tab taps
  tabsList.addEventListener('click', (event) => {
    const tab = event.target.closest('.sheet-tab');
    if (!tab) return;
    controller.setActiveSheet(Number(tab.dataset.index));
  });

  // Context menu dismissal
  contextMenu.addEventListener('click', (event) => {
    const item = event.target.closest('[data-action]');
    if (!item) return;
    controller.hideContextMenu();
    controller.emit('context-action', item.dataset.action);
  });

  return controller;
}

/**
 * Attach touch handlers for cell selection, drag-fill, long-press and
 * horizontal sheet swiping.
 *
 * @param {Object} options
 * @param {Element} options.grid - grid element containing `.cell` elements
 * @param {Element} [options.sheetTabsScroll] - horizontally scrollable sheet tabs
 * @param {Object} options.controller - controller returned by createPhoneLayout
 * @param {number} [options.longPressDuration] - ms before long-press fires
 * @param {number} [options.swipeThreshold] - px of travel needed for a swipe
 * @returns {Object} handle with a `destroy()` method
 */
export function attachTouchHandlers(options = {}) {
  const {
    grid,
    sheetTabsScroll,
    controller,
    longPressDuration = LONG_PRESS_DURATION_MS,
    swipeThreshold = SWIPE_THRESHOLD_PX,
  } = options;

  if (!grid) throw new Error('attachTouchHandlers requires a grid element');

  let longPressTimer = null;
  let touchStart = null;
  let longPressFired = false;
  let dragFill = null;

  function clearLongPress() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function cellFromTarget(target) {
    if (!target || typeof target.closest !== 'function') return null;
    return target.closest('.cell');
  }

  function onTouchStart(event) {
    const touch = event.touches && event.touches[0];
    if (!touch) return;
    touchStart = { x: touch.clientX, y: touch.clientY, time: Date.now() };
    longPressFired = false;

    const handle = typeof event.target.closest === 'function'
      ? event.target.closest('.gs-phone-fill-handle')
      : null;
    if (handle) {
      dragFill = { from: handle.dataset.cell || null };
      return;
    }

    const cell = cellFromTarget(event.target);
    if (!cell) return;

    clearLongPress();
    longPressTimer = setTimeout(() => {
      longPressFired = true;
      const menu = controller?.showContextMenu?.(touchStart.x, touchStart.y, cell);
      controller?.emit?.('long-press', { cell, x: touchStart.x, y: touchStart.y, menu });
    }, longPressDuration);
  }

  function onTouchMove(event) {
    if (!touchStart) return;
    const touch = event.touches && event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStart.x;
    const dy = touch.clientY - touchStart.y;

    if (dragFill) {
      const cell = cellFromTarget(event.target);
      if (cell) {
        dragFill.to = cell;
        controller?.emit?.('drag-fill', { from: dragFill.from, to: cell });
      }
      return;
    }

    // Movement beyond a small threshold cancels the long-press timer.
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearLongPress();
  }

  function onTouchEnd(event) {
    clearLongPress();
    if (!touchStart) return;
    const touch = (event.changedTouches && event.changedTouches[0])
      || (event.touches && event.touches[0]);
    const dx = touch ? touch.clientX - touchStart.x : 0;
    const dy = touch ? touch.clientY - touchStart.y : 0;

    if (dragFill) {
      controller?.emit?.('drag-fill-end', { from: dragFill.from, to: dragFill.to || null });
      dragFill = null;
      touchStart = null;
      return;
    }

    if (!longPressFired && Math.abs(dx) >= swipeThreshold && Math.abs(dx) > Math.abs(dy)) {
      const direction = dx < 0 ? 'next' : 'prev';
      controller?.emit?.('swipe', { direction, deltaX: dx });
      const current = controller?.getActiveSheet?.() ?? 0;
      const total = controller?.getSheets?.().length ?? 0;
      if (total > 0) {
        const target = direction === 'next'
          ? Math.min(current + 1, total - 1)
          : Math.max(current - 1, 0);
        if (target !== current) controller?.setActiveSheet?.(target);
      }
    } else if (!longPressFired) {
      const cell = cellFromTarget(event.target);
      if (cell) {
        controller?.emit?.('cell-select', {
          cell,
          row: Number(cell.dataset.row),
          col: Number(cell.dataset.col),
        });
      }
    }

    touchStart = null;
  }

  function onContextMenu(event) {
    // Suppress the native menu and use our own long-press menu instead.
    event.preventDefault();
    const cell = cellFromTarget(event.target);
    controller?.showContextMenu?.(event.clientX || 0, event.clientY || 0, cell);
  }

  grid.addEventListener('touchstart', onTouchStart, { passive: true });
  grid.addEventListener('touchmove', onTouchMove, { passive: true });
  grid.addEventListener('touchend', onTouchEnd);
  grid.addEventListener('touchcancel', onTouchEnd);
  grid.addEventListener('contextmenu', onContextMenu);

  let tabsHandler = null;
  if (sheetTabsScroll) {
    let tabsStart = null;
    tabsHandler = {
      touchstart(event) {
        const touch = event.touches && event.touches[0];
        if (!touch) return;
        tabsStart = { x: touch.clientX, y: touch.clientY };
      },
      touchend(event) {
        if (!tabsStart) return;
        const touch = (event.changedTouches && event.changedTouches[0])
          || (event.touches && event.touches[0]);
        const dx = touch ? touch.clientX - tabsStart.x : 0;
        const dy = touch ? touch.clientY - tabsStart.y : 0;
        tabsStart = null;
        if (Math.abs(dx) >= swipeThreshold && Math.abs(dx) > Math.abs(dy)) {
          const direction = dx < 0 ? 'next' : 'prev';
          controller?.emit?.('swipe', { direction, deltaX: dx, source: 'sheet-tabs' });
          const current = controller?.getActiveSheet?.() ?? 0;
          const total = controller?.getSheets?.().length ?? 0;
          if (total > 0) {
            const target = direction === 'next'
              ? Math.min(current + 1, total - 1)
              : Math.max(current - 1, 0);
            if (target !== current) controller?.setActiveSheet?.(target);
          }
        }
      },
    };
    sheetTabsScroll.addEventListener('touchstart', tabsHandler.touchstart, { passive: true });
    sheetTabsScroll.addEventListener('touchend', tabsHandler.touchend);
  }

  return {
    destroy() {
      clearLongPress();
      grid.removeEventListener('touchstart', onTouchStart);
      grid.removeEventListener('touchmove', onTouchMove);
      grid.removeEventListener('touchend', onTouchEnd);
      grid.removeEventListener('touchcancel', onTouchEnd);
      grid.removeEventListener('contextmenu', onContextMenu);
      if (sheetTabsScroll && tabsHandler) {
        sheetTabsScroll.removeEventListener('touchstart', tabsHandler.touchstart);
        sheetTabsScroll.removeEventListener('touchend', tabsHandler.touchend);
      }
    },
  };
}

/**
 * Handle the virtual keyboard: when the visual viewport shrinks, mark the
 * layout as keyboard-open and keep the formula bar scrolled into view.
 *
 * @param {Object} options
 * @param {Object} options.controller - controller returned by createPhoneLayout
 * @param {Window} [options.window] - window holding visualViewport
 * @param {number} [options.keyboardThreshold] - px of shrink treated as keyboard
 * @returns {Object} handle with `destroy()` and `isKeyboardOpen()`
 */
export function handleVirtualKeyboard(options = {}) {
  const {
    controller,
    window: win = globalThis.window,
    keyboardThreshold = 120,
  } = options;

  if (!controller) throw new Error('handleVirtualKeyboard requires a controller');

  const layout = controller.element;
  const viewport = win?.visualViewport;
  let keyboardOpen = false;

  function apply(open) {
    if (keyboardOpen === open) return keyboardOpen;
    keyboardOpen = open;
    layout.classList.toggle('gs-keyboard-open', open);
    if (open) {
      controller.scrollFormulaBarIntoView?.();
    }
    controller.emit?.('keyboard', { open });
    return keyboardOpen;
  }

  function onResize() {
    if (!viewport) return keyboardOpen;
    const windowHeight = win.innerHeight || viewport.height;
    const shrink = windowHeight - viewport.height;
    return apply(shrink >= keyboardThreshold);
  }

  if (viewport && typeof viewport.addEventListener === 'function') {
    viewport.addEventListener('resize', onResize);
  }
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('resize', onResize);
  }

  return {
    isKeyboardOpen() {
      return keyboardOpen;
    },
    /** Force the keyboard-open state (used by tests and by focus handlers). */
    setKeyboardOpen(open) {
      return apply(Boolean(open));
    },
    destroy() {
      if (viewport && typeof viewport.removeEventListener === 'function') {
        viewport.removeEventListener('resize', onResize);
      }
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('resize', onResize);
      }
    },
  };
}

export default {
  PHONE_BREAKPOINT,
  TOUCH_TARGET_MIN,
  FORMULA_BAR_MIN_HEIGHT,
  LONG_PRESS_DURATION_MS,
  SWIPE_THRESHOLD_PX,
  PHONE_FUNCTIONS,
  CONTEXT_MENU_ITEMS,
  isPhoneViewport,
  measureTouchTarget,
  meetsTouchTarget,
  createPhoneLayout,
  attachTouchHandlers,
  handleVirtualKeyboard,
};
