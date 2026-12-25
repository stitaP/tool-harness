// GridSight Context Menu Component (US00812)
// Right-click context menus for cells, sheets, columns, rows.
// Plain ES module, no build step. Works in the browser and in jsdom.

/**
 * Default context menu item definitions.
 */
export const CONTEXT_MENU_ITEMS = {
  cell: [
    { label: 'Cut', action: 'cut', shortcut: 'Ctrl+X' },
    { label: 'Copy', action: 'copy', shortcut: 'Ctrl+C' },
    { label: 'Paste', action: 'paste', shortcut: 'Ctrl+V' },
    { separator: true },
    { label: 'Insert row above', action: 'insert-row-above' },
    { label: 'Insert row below', action: 'insert-row-below' },
    { label: 'Delete row', action: 'delete-row' },
    { separator: true },
    { label: 'Edit', action: 'edit', shortcut: 'F2' },
    { label: 'Format cells...', action: 'format-cells' },
  ],
  sheet: [
    { label: 'Rename', action: 'rename-sheet' },
    { label: 'Delete', action: 'delete-sheet' },
    { separator: true },
    { label: 'Hide sheet', action: 'hide-sheet' },
    { label: 'Protect sheet', action: 'protect-sheet' },
  ],
  column: [
    { label: 'Insert column left', action: 'insert-column-left' },
    { label: 'Insert column right', action: 'insert-column-right' },
    { label: 'Delete column', action: 'delete-column' },
    { separator: true },
    { label: 'Hide column', action: 'hide-column' },
    { label: 'Unhide column', action: 'unhide-column' },
    { label: 'Sort ascending', action: 'sort-ascending' },
    { label: 'Sort descending', action: 'sort-descending' },
  ],
  row: [
    { label: 'Insert row above', action: 'insert-row-above' },
    { label: 'Insert row below', action: 'insert-row-below' },
    { label: 'Delete row', action: 'delete-row' },
    { separator: true },
    { label: 'Hide row', action: 'hide-row' },
    { label: 'Unhide row', action: 'unhide-row' },
    { label: 'Sort ascending', action: 'sort-ascending' },
    { label: 'Sort descending', action: 'sort-descending' },
  ],
};

/**
 * Create a context menu component.
 *
 * Structure:
 *   .gs-context-menu
 *     .gs-context-menu-item (repeated)
 *     .gs-context-menu-separator (optional)
 *
 * @param {Object} [options]
 * @param {Document} [options.document] - document to build in (JSDOM friendly)
 * @param {string} [options.id='gs-context-menu'] - element ID
 * @returns {Object} controller
 */
export function createContextMenu(options = {}) {
  const {
    document: doc = globalThis.document,
    id = 'gs-context-menu',
  } = options;

  const menu = doc.createElement('div');
  menu.className = 'gs-context-menu';
  menu.id = id;
  menu.setAttribute('role', 'menu');
  menu.hidden = true;

  const listeners = new Map();
  let isOpen = false;
  let currentTarget = null;

  /**
   * Emit an event to listeners.
   * @param {string} event - event name
   * @param {*} data - event data
   */
  function emit(event, data) {
    const callbacks = listeners.get(event);
    if (callbacks) callbacks.forEach((cb) => cb(data));
  }

  /**
   * Register a listener for an event.
   * @param {string} event - event name
   * @param {Function} callback - callback function
   */
  function on(event, callback) {
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(callback);
  }

  /**
   * Unregister a listener for an event.
   * @param {string} event - event name
   * @param {Function} callback - callback function
   */
  function off(event, callback) {
    const callbacks = listeners.get(event);
    if (!callbacks) return;
    const index = callbacks.indexOf(callback);
    if (index > -1) callbacks.splice(index, 1);
  }

  /**
   * Show the menu at the given coordinates.
   * @param {number} x - x coordinate in viewport pixels
   * @param {number} y - y coordinate in viewport pixels
   * @param {Element} [target] - element that triggered the menu
   */
  function show(x, y, target) {
    menu.hidden = false;
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    currentTarget = target;
    isOpen = true;
    emit('open', { x, y, target });
    return menu;
  }

  /**
   * Hide the menu.
   */
  function hide() {
    menu.hidden = true;
    currentTarget = null;
    isOpen = false;
    emit('close');
  }

  /**
   * Toggle the menu.
   */
  function toggle() {
    if (isOpen) {
      hide();
    } else {
      show(0, 0, currentTarget);
    }
  }

  /**
   * Check if the menu is open.
   * @returns {boolean}
   */
  function is_open() {
    return isOpen;
  }

  /**
   * Add an item to the menu.
   * @param {Object} item - item configuration
   * @param {string} item.label - item label
   * @param {string} item.action - action name
   * @param {string} [item.shortcut] - shortcut hint
   * @returns {HTMLButtonElement}
   */
  function addItem(item) {
    if (item.separator) {
      const sep = doc.createElement('div');
      sep.className = 'gs-context-menu-separator';
      menu.appendChild(sep);
      return sep;
    }

    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'gs-context-menu-item';
    button.setAttribute('role', 'menuitem');
    button.textContent = item.label;
    if (item.shortcut) {
      button.dataset.shortcut = item.shortcut;
    }
    button.dataset.action = item.action;

    button.addEventListener('click', (e) => {
      e.preventDefault();
      emit('action', { action: item.action, item });
      hide();
    });

    menu.appendChild(button);
    return button;
  }

  /**
   * Clear all items from the menu.
   */
  function clear() {
    menu.innerHTML = '';
  }

  /**
   * Populate the menu with items for a context type.
   * @param {string} contextType - 'cell', 'sheet', 'column', or 'row'
   * @param {Object} [options] - additional options
   */
  function populate(contextType, options = {}) {
    clear();

    const items = CONTEXT_MENU_ITEMS[contextType] || [];

    for (const item of items) {
      if (item.separator) {
        addItem({ separator: true });
      } else {
        addItem({
          label: item.label,
          action: item.action,
          shortcut: item.shortcut,
        });
      }
    }

    emit('populate', { contextType, options });
  }

  /**
   * Focus the first item in the menu.
   */
  function focusFirst() {
    if (!isOpen) return;
    const firstItem = menu.querySelector('.gs-context-menu-item');
    if (firstItem) {
      firstItem.focus();
    }
  }

  /**
   * Handle keyboard navigation within the menu.
   * @param {KeyboardEvent} event
   */
  function handleKeyDown(event) {
    if (!isOpen) return;

    const items = Array.from(menu.querySelectorAll('.gs-context-menu-item'));
    if (items.length === 0) return;

    const activeEl = doc.activeElement;
    const currentIndex = items.indexOf(activeEl);

    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        hide();
        break;
      case 'ArrowDown':
        event.preventDefault();
        const next = items[(currentIndex + 1) % items.length];
        next.focus();
        break;
      case 'ArrowUp':
        event.preventDefault();
        const prev = items[(currentIndex - 1 + items.length) % items.length];
        prev.focus();
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (activeEl && activeEl.matches('.gs-context-menu-item')) {
          activeEl.click();
        }
        break;
    }
  }

  // Keyboard navigation
  menu.addEventListener('keydown', handleKeyDown);

  // Return controller
  return {
    element: menu,
    show,
    hide,
    toggle,
    is_open,
    addItem,
    clear,
    populate,
    focusFirst,
    getTarget() {
      return currentTarget;
    },
    on,
    off,
    emit,
  };
}

/**
 * Attach context menu to an element with right-click support.
 * @param {Object} options
 * @param {Element} options.target - element to attach to
 * @param {Document} [options.document] - document (JSDOM friendly)
 * @param {string} [options.contextType='cell'] - context type for menu items
 * @returns {Object} controller with detach method
 */
export function attachContextMenu(options = {}) {
  const {
    target,
    document: doc = globalThis.document,
    contextType = 'cell',
  } = options;

  if (!target) {
    throw new Error('attachContextMenu requires a target element');
  }

  const menu = createContextMenu({ document: doc });
  const listeners = new Map();
  let isAttached = false;

  function emit(event, data) {
    const callbacks = listeners.get(event);
    if (callbacks) callbacks.forEach((cb) => cb(data));
  }

  function handleContextMenu(event) {
    event.preventDefault();
    const x = event.clientX;
    const y = event.clientY;

    menu.populate(contextType, { target });
    menu.show(x, y, target);
    menu.focusFirst();

    emit('contextmenu', { x, y, target });
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape' && menu.is_open()) {
      menu.hide();
      target.focus();
    }
  }

  function attach() {
    if (isAttached) return;
    isAttached = true;

    target.addEventListener('contextmenu', handleContextMenu);
    target.addEventListener('keydown', handleKeyDown);
    doc.addEventListener('keydown', handleKeyDown, true);
  }

  function detach() {
    if (!isAttached) return;
    isAttached = false;

    target.removeEventListener('contextmenu', handleContextMenu);
    target.removeEventListener('keydown', handleKeyDown);
    doc.removeEventListener('keydown', handleKeyDown, true);
    menu.hide();
  }

  function on(event, callback) {
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(callback);
  }

  function off(event, callback) {
    const callbacks = listeners.get(event);
    if (!callbacks) return;
    const index = callbacks.indexOf(callback);
    if (index > -1) callbacks.splice(index, 1);
  }

  // Auto-attach
  attach();

  return {
    menu,
    attach,
    detach,
    on,
    off,
    emit,
  };
}

/**
 * Create a context menu manager for managing multiple context menus.
 */
export function createContextMenuManager(options = {}) {
  const {
    document: doc = globalThis.document,
  } = options;

  const menus = new Map();
  const listeners = new Map();

  /**
   * Register a context menu.
   * @param {string} name - menu name
   * @param {Object} config - menu configuration
   */
  function register(name, config) {
    const menu = createContextMenu({ document: doc, id: `gs-context-menu-${name}` });
    menus.set(name, menu);
    return menu;
  }

  /**
   * Get a registered menu.
   * @param {string} name - menu name
   * @returns {Object|undefined}
   */
  function get(name) {
    return menus.get(name);
  }

  /**
   * Unregister a menu.
   * @param {string} name - menu name
   */
  function unregister(name) {
    const menu = menus.get(name);
    if (menu) {
      menu.hide();
    }
    menus.delete(name);
  }

  /**
   * Show a registered menu.
   * @param {string} name - menu name
   * @param {number} x - x coordinate
   * @param {number} y - y coordinate
   */
  function show(name, x, y, target) {
    const menu = menus.get(name);
    if (menu) {
      menu.show(x, y, target);
    }
  }

  return {
    register,
    get,
    unregister,
    show,
  };
}