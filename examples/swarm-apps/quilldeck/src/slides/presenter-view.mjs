/**
 * Presenter view core (US0415).
 *
 * Manages the dual-window presenter setup:
 *   - audience window: full-screen slide rendering
 *   - presenter window: speaker notes, timer and next-slide thumbnail
 *
 * When the browser blocks the popup, the view falls back to a same-window
 * mode (the presenter panel is rendered into the current document).
 *
 * Reuse:
 *   - timer semantics adapted from `module:dineflow/src/apps/kitchen/bump-alert.ts`
 *     (US04211) via `src/slides/prep-timer.mjs`
 *   - responsive helpers from `module:gridsight/src/ui/layouts/phone.mjs`
 *     (US00811), vendored as `src/slides/phone-layout.mjs`
 */

import {
  TIMER_WARNING_SECONDS,
  TIMER_CRITICAL_SECONDS,
  formatDuration,
  startPrepTimer,
  prepTimerFor,
} from './prep-timer.mjs';
import { isPhoneViewport, TOUCH_TARGET_MIN } from './phone-layout.mjs';

export { TIMER_WARNING_SECONDS, TIMER_CRITICAL_SECONDS, formatDuration };

/**
 * True when the presenter panel should use the compact layout.
 * Reuses the GridSight phone breakpoint (US00811).
 * @param {number} width
 * @returns {boolean}
 */
export function isCompactPresenterLayout(width) {
  return isPhoneViewport(width);
}

export { TOUCH_TARGET_MIN };

/** Element ids used by the presenter panel (DOM + tests). */
export const PRESENTER_ELEMENT_IDS = {
  root: 'presenter-view',
  timer: 'presenter-timer',
  timerTarget: 'presenter-timer-target',
  notes: 'presenter-notes',
  next: 'presenter-next',
  slideNumber: 'presenter-slide-number',
};

/** CSS classes applied to the timer element depending on the remaining time. */
export const TIMER_STATUS_CLASSES = {
  normal: 'timer-normal',
  warning: 'timer-warning',
  critical: 'timer-critical',
};

/** Window names used for the two windows. */
export const AUDIENCE_WINDOW_NAME = 'quilldeck-audience';
export const PRESENTER_WINDOW_NAME = 'quilldeck-presenter';

/** Message types exchanged between the windows. */
export const PRESENTER_MESSAGE_TYPES = {
  slide: 'presenter:slide',
  state: 'presenter:state',
};

const ALLOWED_NOTE_TAGS = ['strong', 'em', 'b', 'i', 'br'];

const AMP = String.fromCharCode(38);
const LT = String.fromCharCode(60);
const GT = String.fromCharCode(62);
const QUOT = String.fromCharCode(34);
const APOS = String.fromCharCode(39);

/**
 * Escape HTML text.
 * @param {string} text
 * @returns {string}
 */
export function escapeHtml(text) {
  return String(text ?? '')
    .split(AMP).join(AMP + 'amp;')
    .split(LT).join(AMP + 'lt;')
    .split(GT).join(AMP + 'gt;')
    .split(QUOT).join(AMP + 'quot;')
    .split(APOS).join(AMP + '#39;');
}

/**
 * Render speaker notes to HTML.
 *
 * Supports `**bold**`, `*italic*` and line breaks. Existing simple markup
 * (`<strong>`, `<em>`, `<br>`) is preserved rather than escaped.
 *
 * @param {string} notes
 * @returns {string} HTML string
 */
export function renderNotesHtml(notes) {
  const source = String(notes ?? '');
  if (!source) return '';

  // Protect allowed tags, escape everything else.
  const protectedTags = [];
  let working = source.replace(/<\/?([a-zA-Z]+)\s*\/?>/g, (match, tag) => {
    const name = tag.toLowerCase();
    if (!ALLOWED_NOTE_TAGS.includes(name)) return match;
    protectedTags.push(match);
    return `@@NOTE_TAG_${protectedTags.length - 1}@@`;
  });

  working = escapeHtml(working);

  // Markdown-ish inline formatting.
  working = working.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  working = working.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

  // Line breaks.
  working = working.replace(/\r\n|\r|\n/g, '<br>');

  // Restore protected tags.
  working = working.replace(/@@NOTE_TAG_(\d+)@@/g, (match, index) => protectedTags[Number(index)] ?? '');
  return working;
}

/**
 * Extract the plain text of a slide (used for the next-slide thumbnail).
 * @param {object} slide
 * @returns {string}
 */
export function slideTitle(slide) {
  if (!slide) return '';
  if (typeof slide.title === 'string' && slide.title) return slide.title;
  const placeholders = Array.isArray(slide.placeholders) ? slide.placeholders : [];
  const title = placeholders.find((p) => p && p.type === 'title');
  if (title && title.content) return String(title.content);
  return '';
}

/**
 * PresenterView manages the audience/presenter window pair and the data
 * shown in the presenter window.
 */
export class PresenterView {
  /**
   * @param {Object} [options]
   * @param {Window} [options.window] - window used to open popups
   * @param {Document} [options.document] - document for same-window mode
   * @param {string} [options.audienceUrl] - URL loaded in the audience window
   * @param {string} [options.presenterUrl] - URL loaded in the presenter window
   * @param {Function} [options.onNavigate] - called with (index, slide) on navigation
   */
  constructor(options = {}) {
    this.window = options.window || (typeof globalThis !== 'undefined' ? globalThis.window : undefined);
    this.document = options.document || (this.window ? this.window.document : undefined);
    this.audienceUrl = options.audienceUrl || '/presenter.html?mode=audience';
    this.presenterUrl = options.presenterUrl || '/presenter.html?mode=presenter';
    this.onNavigate = options.onNavigate || null;

    this.deck = null;
    this.slides = [];
    this.currentIndex = 0;

    this.audienceWindow = null;
    this.presenterWindow = null;
    this.sameWindowMode = false;

    this.timer = null;
    this.timerTargetSeconds = null;
    this.timerInterval = null;
  }

  /**
   * Open the audience and presenter windows for a deck.
   *
   * @param {object} deck - deck with a `slides` array
   * @returns {{audienceWindow: object|null, presenterWindow: object|null,
   *   sameWindowMode: boolean}}
   */
  open(deck) {
    this.deck = deck || null;
    this.slides = Array.isArray(deck && deck.slides) ? deck.slides : [];
    this.currentIndex = 0;

    this.audienceWindow = null;
    this.presenterWindow = null;
    this.sameWindowMode = false;

    const openWindow = this.window && typeof this.window.open === 'function'
      ? this.window.open.bind(this.window)
      : null;

    if (openWindow) {
      this.audienceWindow = openWindow(
        this.audienceUrl,
        AUDIENCE_WINDOW_NAME,
        'width=1280,height=720,fullscreen=yes'
      );
      this.presenterWindow = openWindow(
        this.presenterUrl,
        PRESENTER_WINDOW_NAME,
        'width=1024,height=768'
      );
    }

    // Popup blocked (or no window available) -> same-window mode.
    if (!this.audienceWindow || !this.presenterWindow) {
      this.audienceWindow = null;
      this.presenterWindow = null;
      this.sameWindowMode = true;
    }

    this.startTimer();
    this.sync();
    return {
      audienceWindow: this.audienceWindow,
      presenterWindow: this.presenterWindow,
      sameWindowMode: this.sameWindowMode,
    };
  }

  /** Close both windows and stop the timer. */
  close() {
    this.stopTimer();
    for (const win of [this.audienceWindow, this.presenterWindow]) {
      if (win && typeof win.close === 'function') {
        try {
          win.close();
        } catch {
          /* ignore cross-origin close errors */
        }
      }
    }
    this.audienceWindow = null;
    this.presenterWindow = null;
    this.sameWindowMode = false;
  }

  /** The slide currently shown to the audience. */
  get currentSlide() {
    return this.slides[this.currentIndex] || null;
  }

  /** The slide that follows the current one (null on the last slide). */
  get nextSlide() {
    return this.slides[this.currentIndex + 1] || null;
  }

  /**
   * Move to a slide index (clamped to the deck).
   * @param {number} index
   * @returns {number} the new index
   */
  goTo(index) {
    if (!this.slides.length) {
      this.currentIndex = 0;
      return 0;
    }
    const next = Math.min(Math.max(0, Math.floor(index) || 0), this.slides.length - 1);
    this.currentIndex = next;
    this.sync();
    return this.currentIndex;
  }

  /** Advance to the next slide. */
  next() {
    return this.goTo(this.currentIndex + 1);
  }

  /** Go back to the previous slide. */
  previous() {
    return this.goTo(this.currentIndex - 1);
  }

  /** Start (or restart) the count-up timer. */
  startTimer(nowMs = Date.now()) {
    this.timer = startPrepTimer(nowMs);
    return this.timer;
  }

  /** Stop the timer interval and clear the timer. */
  stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    this.timer = null;
  }

  /**
   * Set an optional count-down target (in seconds).
   * @param {number|null} seconds
   */
  setTimerTarget(seconds) {
    if (seconds === null || seconds === undefined || seconds === '') {
      this.timerTargetSeconds = null;
    } else {
      const value = Number(seconds);
      this.timerTargetSeconds = Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
    }
    return this.timerTargetSeconds;
  }

  /**
   * Current timer values.
   * @param {number} [nowMs]
   */
  getTimerState(nowMs = Date.now()) {
    return prepTimerFor(this.timer, nowMs, this.timerTargetSeconds);
  }

  /**
   * The CSS class the timer element should carry.
   * @param {number} [nowMs]
   */
  getTimerStatusClass(nowMs = Date.now()) {
    return TIMER_STATUS_CLASSES[this.getTimerState(nowMs).status] || TIMER_STATUS_CLASSES.normal;
  }

  /** HTML for the speaker notes of the current slide. */
  getNotesHtml() {
    const slide = this.currentSlide;
    return renderNotesHtml(slide ? slide.notes : '');
  }

  /** HTML for the next-slide thumbnail. */
  getNextSlideHtml() {
    const slide = this.nextSlide;
    if (!slide) return '';
    const title = escapeHtml(slideTitle(slide));
    const notes = escapeHtml(String(slide.notes ?? '').slice(0, 120));
    return '<div class="presenter-next-slide" data-slide-index="' + (this.currentIndex + 1) + '">'
      + '<div class="presenter-next-title">' + title + '</div>'
      + '<div class="presenter-next-notes">' + notes + '</div>'
      + '</div>';
  }

  /** A serialisable snapshot of the presenter state. */
  getState(nowMs = Date.now()) {
    const timer = this.getTimerState(nowMs);
    return {
      index: this.currentIndex,
      total: this.slides.length,
      slideId: this.currentSlide ? this.currentSlide.id : null,
      notesHtml: this.getNotesHtml(),
      nextSlideHtml: this.getNextSlideHtml(),
      timerDisplay: timer.elapsedDisplay,
      timerRemainingDisplay: timer.remainingDisplay,
      timerStatus: timer.status,
      timerStatusClass: TIMER_STATUS_CLASSES[timer.status] || TIMER_STATUS_CLASSES.normal,
      sameWindowMode: this.sameWindowMode,
    };
  }

  /**
   * Push the current state to both windows (and the same-window panel).
   */
  sync() {
    const state = this.getState();
    const message = { type: PRESENTER_MESSAGE_TYPES.state, state };

    for (const win of [this.audienceWindow, this.presenterWindow]) {
      if (win && typeof win.postMessage === 'function') {
        try {
          win.postMessage(message, '*');
        } catch {
          /* ignore cross-origin postMessage errors */
        }
      }
    }

    // Same-window mode always renders the panel; in dual-window mode the
    // panel is only updated when it already exists in the local document.
    if (this.document) {
      const hasPanel = typeof this.document.getElementById === 'function'
        && this.document.getElementById(PRESENTER_ELEMENT_IDS.root);
      if (this.sameWindowMode || hasPanel) {
        this.renderInto(this.document, state);
      }
    }

    if (this.onNavigate) {
      this.onNavigate(this.currentIndex, this.currentSlide);
    }
    return state;
  }

  /**
   * Render the presenter panel into a document (same-window mode).
   * @param {Document} doc
   * @param {object} [state]
   */
  renderInto(doc, state = this.getState()) {
    if (!doc || typeof doc.getElementById !== 'function') return null;

    let root = doc.getElementById(PRESENTER_ELEMENT_IDS.root);
    if (!root) {
      root = doc.createElement('div');
      root.id = PRESENTER_ELEMENT_IDS.root;
      root.className = 'presenter-view';
      if (doc.body && typeof doc.body.appendChild === 'function') {
        doc.body.appendChild(root);
      }
    }

    const timer = doc.getElementById(PRESENTER_ELEMENT_IDS.timer);
    if (timer) {
      timer.textContent = state.timerDisplay;
      timer.className = 'presenter-timer ' + state.timerStatusClass;
    }

    const notes = doc.getElementById(PRESENTER_ELEMENT_IDS.notes);
    if (notes) notes.innerHTML = state.notesHtml;

    const next = doc.getElementById(PRESENTER_ELEMENT_IDS.next);
    if (next) next.innerHTML = state.nextSlideHtml;

    const slideNumber = doc.getElementById(PRESENTER_ELEMENT_IDS.slideNumber);
    if (slideNumber) {
      slideNumber.textContent = (state.index + 1) + ' / ' + state.total;
    }

    return root;
  }
}
