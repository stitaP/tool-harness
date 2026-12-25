// GridSight Keyboard Shortcuts Registry (US00812)
// Configurable key combos for common actions.
// Plain ES module, no build step. Works in the browser and in jsdom.

/**
 * Default keyboard shortcuts configuration.
 * Keys are normalized to lowercase with modifiers as prefix.
 */
export const DEFAULT_SHORTCUTS = {
  // Copy/Paste/Cut
  'ctrl+c': 'copy',
  'ctrl+v': 'paste',
  'ctrl+x': 'cut',

  // Undo/Redo
  'ctrl+z': 'undo',
  'ctrl+y': 'redo',
  'ctrl+shift+z': 'redo',

  // Find
  'ctrl+f': 'find',

  // Edit
  'f2': 'edit',
  'enter': 'enter',
  'escape': 'cancel',

  // Navigation
  'arrowup': 'navigate-up',
  'arrowdown': 'navigate-down',
  'arrowleft': 'navigate-left',
  'arrowright': 'navigate-right',
  'tab': 'tab-next',
  'shift+tab': 'tab-prev',
};

/**
 * Modifier key names for event comparison.
 */
const MODIFIER_KEYS = new Set(['Control', 'Meta', 'Shift', 'Alt', 'AltGraph']);

/**
 * Normalize a keyboard event to a shortcut key string.
 * @param {KeyboardEvent} event
 * @returns {string} normalized key (e.g., 'ctrl+c', 'escape')
 */
export function normalizeShortcut(event) {
  const parts = [];

  if (event.ctrlKey) parts.push('ctrl');
  if (event.metaKey) parts.push('meta');
  if (event.shiftKey) parts.push('shift');
  if (event.altKey) parts.push('alt');

  let key = event.key.toLowerCase();

  // Normalize special keys
  if (key === 'enter') key = 'enter';
  else if (key === 'escape') key = 'escape';
  else if (key === 'tab') key = 'tab';
  else if (key === ' ') key = 'space';
  else if (key === 'arrowup') key = 'arrowup';
  else if (key === 'arrowdown') key = 'arrowdown';
  else if (key === 'arrowleft') key = 'arrowleft';
  else if (key === 'arrowright') key = 'arrowright';
  else if (key === 'delete') key = 'delete';
  else if (key === 'f2') key = 'f2';

  // Ignore function keys F1-F12 for now (could be added later)
  if (/^f\d+$/i.test(key) && !['f2'].includes(key.toLowerCase())) {
    return null;
  }

  // Single character keys without modifiers should not trigger shortcuts
  // (let them pass through for input fields)
  if (parts.length === 0 && key.length === 1) {
    return null;
  }

  if (parts.length > 0) {
    parts.push(key);
    return parts.join('+');
  }

  return key;
}

/**
 * Create a shortcut registry.
 *
 * @param {Object} [options]
 * @param {Document} [options.document] - document to bind to (JSDOM friendly)
 * @param {Object} [options.shortcuts] - initial shortcuts mapping
 * @returns {Object} registry controller
 */
export function createShortcutRegistry(options = {}) {
  const {
    document: doc = globalThis.document,
    shortcuts = { ...DEFAULT_SHORTCUTS },
  } = options;

  const registry = new Map();
  const listeners = new Map();
  let active = false;

  // Initialize with default shortcuts
  for (const [key, action] of Object.entries(shortcuts)) {
    registry.set(key, action);
  }

  /**
   * Check if a shortcut is registered.
   * @param {string} key - normalized shortcut key
   * @returns {boolean}
   */
  function has(key) {
    return registry.has(key);
  }

  /**
   * Get the action for a shortcut.
   * @param {string} key - normalized shortcut key
   * @returns {string|undefined}
   */
  function get(key) {
    return registry.get(key);
  }

  /**
   * Register a new shortcut.
   * @param {string} key - normalized shortcut key (e.g., 'ctrl+c')
   * @param {string} action - action name
   */
  function register(key, action) {
    registry.set(key.toLowerCase(), action);
  }

  /**
   * Unregister a shortcut.
   * @param {string} key - normalized shortcut key
   */
  function unregister(key) {
    registry.delete(key.toLowerCase());
  }

  /**
   * Clear all shortcuts.
   */
  function clear() {
    registry.clear();
  }

  /**
   * Handle a keyboard event.
   * @param {KeyboardEvent} event
   */
  function handleEvent(event) {
    if (!active) return;

    const key = normalizeShortcut(event);
    if (!key) return;

    const action = registry.get(key);
    if (!action) return;

    // Check if there's a listener for this action
    const callbacks = listeners.get(action);
    if (callbacks && callbacks.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      callbacks.forEach((cb) => cb(event));
    }
  }

  /**
   * Start listening for keyboard events.
   */
  function start() {
    if (active) return;
    active = true;
    doc.addEventListener('keydown', handleEvent, true);
  }

  /**
   * Stop listening for keyboard events.
   */
  function stop() {
    if (!active) return;
    active = false;
    doc.removeEventListener('keydown', handleEvent, true);
  }

  /**
   * Check if the registry is active.
   * @returns {boolean}
   */
  function isActive() {
    return active;
  }

  /**
   * Register a listener for an action.
   * @param {string} action - action name
   * @param {Function} callback - callback function
   */
  function on(action, callback) {
    if (!listeners.has(action)) listeners.set(action, []);
    listeners.get(action).push(callback);
  }

  /**
   * Unregister a listener for an action.
   * @param {string} action - action name
   * @param {Function} callback - callback function
   */
  function off(action, callback) {
    const callbacks = listeners.get(action);
    if (!callbacks) return;
    const index = callbacks.indexOf(callback);
    if (index > -1) callbacks.splice(index, 1);
  }

  return {
    has,
    get,
    register,
    unregister,
    clear,
    start,
    stop,
    isActive,
    on,
    off,
    handleEvent,
    /** For testing: get all registered shortcuts */
    _getAllShortcuts() {
      return new Map(registry);
    },
  };
}

/**
 * Default shortcut registry instance.
 */
let defaultRegistry = null;

/**
 * Get the default shortcut registry (singleton).
 * @param {Document} [document] - document to bind to
 * @returns {Object} registry controller
 */
export function getDefaultRegistry(document) {
  if (!defaultRegistry) {
    defaultRegistry = createShortcutRegistry({ document });
  }
  return defaultRegistry;
}

/**
 * Reset the default registry (useful for testing).
 */
export function resetDefaultRegistry() {
  if (defaultRegistry) {
    defaultRegistry.stop();
  }
  defaultRegistry = null;
}