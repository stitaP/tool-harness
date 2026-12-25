/**
 * Presenter view browser UI (US0415).
 *
 * Wires the PresenterView core (src/slides/presenter-view.mjs) to the DOM:
 * builds the presenter panel (timer, notes, next-slide thumbnail), keeps the
 * timer ticking and reacts to navigation.
 *
 * Reuse:
 *   - `src/slides/phone-layout.mjs` is the vendored GridSight phone layout
 *     (module:gridsight/src/ui/layouts/phone.mjs, US00811) and provides the
 *     responsive helpers used to switch to the compact presenter layout.
 */

import {
  PresenterView,
  PRESENTER_ELEMENT_IDS,
  PRESENTER_MESSAGE_TYPES,
  TIMER_STATUS_CLASSES,
  formatDuration,
} from '../../src/slides/presenter-view.mjs';
import { isPhoneViewport, TOUCH_TARGET_MIN } from '../../src/slides/phone-layout.mjs';

export {
  PresenterView,
  PRESENTER_ELEMENT_IDS,
  PRESENTER_MESSAGE_TYPES,
  TIMER_STATUS_CLASSES,
  formatDuration,
};

/** Stylesheet that must be loaded for the presenter panel. */
export const PRESENTER_CSS_HREF = '/css/presenter-view.css';

/** Interval (ms) between timer refreshes. */
export const TIMER_TICK_MS = 1000;

/**
 * Build the presenter panel markup.
 * @returns {string} HTML string
 */
export function presenterPanelHtml() {
  return [
    '<section id="' + PRESENTER_ELEMENT_IDS.root + '" class="presenter-view">',
    '  <header class="presenter-header">',
    '    <span id="' + PRESENTER_ELEMENT_IDS.slideNumber + '" class="presenter-slide-number">1 / 1</span>',
    '    <span id="' + PRESENTER_ELEMENT_IDS.timer + '" class="presenter-timer timer-normal">00:00</span>',
    '    <input id="' + PRESENTER_ELEMENT_IDS.timerTarget + '" class="presenter-timer-target"',
    '           type="number" min="0" step="60" placeholder="Target (s)" aria-label="Timer target in seconds">',
    '  </header>',
    '  <div id="' + PRESENTER_ELEMENT_IDS.notes + '" class="presenter-notes"></div>',
    '  <div id="' + PRESENTER_ELEMENT_IDS.next + '" class="presenter-next"></div>',
    '</section>',
  ].join('\n');
}

/**
 * Create the presenter panel in a document and return its root element.
 * @param {Document} doc
 * @returns {Element|null}
 */
export function createPresenterPanel(doc) {
  if (!doc || typeof doc.getElementById !== 'function') return null;
  let root = doc.getElementById(PRESENTER_ELEMENT_IDS.root);
  if (root) return root;
  if (typeof doc.createElement !== 'function') return null;

  const container = doc.createElement('div');
  container.innerHTML = presenterPanelHtml();
  const created = container.firstElementChild || container.firstChild;
  if (doc.body && typeof doc.body.appendChild === 'function') {
    doc.body.appendChild(created);
  }
  return created;
}

/**
 * Create and wire a presenter view for a deck.
 *
 * @param {object} deck - deck with a `slides` array
 * @param {Object} [options]
 * @param {Window} [options.window]
 * @param {Document} [options.document]
 * @param {Function} [options.onNavigate]
 * @returns {PresenterView}
 */
export function createPresenterView(deck, options = {}) {
  const win = options.window || (typeof globalThis !== 'undefined' ? globalThis.window : undefined);
  const doc = options.document || (win ? win.document : undefined);

  const view = new PresenterView({ ...options, window: win, document: doc });

  if (doc) {
    createPresenterPanel(doc);
    const targetInput = doc.getElementById(PRESENTER_ELEMENT_IDS.timerTarget);
    if (targetInput && typeof targetInput.addEventListener === 'function') {
      targetInput.addEventListener('change', () => {
        view.setTimerTarget(targetInput.value);
        view.sync();
      });
    }
  }

  view.open(deck);

  // Keep the timer ticking.
  if (typeof setInterval === 'function') {
    view.timerInterval = setInterval(() => {
      const state = view.getState();
      if (doc) {
        const timer = doc.getElementById(PRESENTER_ELEMENT_IDS.timer);
        if (timer) {
          timer.textContent = state.timerDisplay;
          timer.className = 'presenter-timer ' + state.timerStatusClass;
        }
      }
    }, TIMER_TICK_MS);
    if (view.timerInterval && typeof view.timerInterval.unref === 'function') {
      view.timerInterval.unref();
    }
  }

  return view;
}

/**
 * Initialise the presenter view from the page (data-deck attribute or a
 * global `window.quillDeckDeck`).
 *
 * @param {Object} [options]
 * @returns {PresenterView|null}
 */
export function initPresenterView(options = {}) {
  const win = options.window || (typeof globalThis !== 'undefined' ? globalThis.window : undefined);
  const doc = options.document || (win ? win.document : undefined);
  if (!doc) return null;

  let deck = options.deck || (win && win.quillDeckDeck) || null;
  if (!deck) {
    const holder = doc.querySelector ? doc.querySelector('[data-deck]') : null;
    if (holder) {
      try {
        deck = JSON.parse(holder.getAttribute('data-deck'));
      } catch {
        deck = null;
      }
    }
  }
  if (!deck) return null;

  return createPresenterView(deck, { ...options, window: win, document: doc });
}

/**
 * True when the presenter panel should use the compact (phone) layout.
 * @param {number} width
 * @returns {boolean}
 */
export function isCompactPresenterLayout(width) {
  return isPhoneViewport(width);
}

export { TOUCH_TARGET_MIN };
