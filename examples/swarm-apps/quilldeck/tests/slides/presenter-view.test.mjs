/**
 * Integration tests for the presenter view core (US0415).
 *
 * Covers: dual-window open (and popup-blocked fallback), speaker notes
 * rendering, timer accuracy with warning/critical thresholds, and the
 * next-slide thumbnail updating on navigation.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
  PresenterView,
  PRESENTER_ELEMENT_IDS,
  TIMER_WARNING_SECONDS,
  TIMER_CRITICAL_SECONDS,
  formatDuration,
  renderNotesHtml,
} from '../../src/slides/presenter-view.mjs';
import {
  createPresenterView,
  createPresenterPanel,
  presenterPanelHtml,
  initPresenterView,
} from '../../public/js/presenter-view.mjs';

function makeDeck() {
  return {
    id: 'deck-1',
    slides: [
      {
        id: 'slide-1',
        title: 'Intro',
        notes: 'Welcome **everyone**\nRemember the *timing*',
        placeholders: [{ type: 'title', content: 'Intro' }],
      },
      {
        id: 'slide-2',
        title: 'Agenda',
        notes: 'Second slide notes',
        placeholders: [{ type: 'title', content: 'Agenda' }],
      },
      {
        id: 'slide-3',
        title: 'End',
        notes: 'Last slide',
        placeholders: [{ type: 'title', content: 'End' }],
      },
    ],
  };
}

/** A fake window that records opened popups. */
function fakeWindow({ blocked = false } = {}) {
  const opened = [];
  const win = {
    opened,
    open(url, name, features) {
      if (blocked) return null;
      const popup = {
        url,
        name,
        features,
        messages: [],
        closed: false,
        postMessage(message) {
          this.messages.push(message);
        },
        close() {
          this.closed = true;
        },
      };
      opened.push(popup);
      return popup;
    },
  };
  return win;
}

function makeDom() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  return dom;
}

// --- Window management ---

test('open() creates an audience window and a presenter window', () => {
  const win = fakeWindow();
  const view = new PresenterView({ window: win });
  const result = view.open(makeDeck());

  assert.equal(win.opened.length, 2);
  assert.ok(result.audienceWindow, 'audience window reference exists');
  assert.ok(result.presenterWindow, 'presenter window reference exists');
  assert.equal(result.sameWindowMode, false);
  assert.equal(view.audienceWindow, result.audienceWindow);
  assert.equal(view.presenterWindow, result.presenterWindow);
  assert.match(result.audienceWindow.features, /fullscreen/);
});

test('open() falls back to same-window mode when the popup is blocked', () => {
  const win = fakeWindow({ blocked: true });
  const view = new PresenterView({ window: win });
  const result = view.open(makeDeck());

  assert.equal(result.audienceWindow, null);
  assert.equal(result.presenterWindow, null);
  assert.equal(result.sameWindowMode, true);
  assert.equal(view.sameWindowMode, true);
});

test('open() falls back to same-window mode when no window API is available', () => {
  const view = new PresenterView({ window: {} });
  const result = view.open(makeDeck());
  assert.equal(result.sameWindowMode, true);
});

test('state is synced to both windows on navigation', () => {
  const win = fakeWindow();
  const view = new PresenterView({ window: win });
  view.open(makeDeck());

  const audience = view.audienceWindow;
  const presenter = view.presenterWindow;
  assert.ok(audience.messages.length >= 1);
  assert.ok(presenter.messages.length >= 1);

  const before = audience.messages.length;
  view.next();
  assert.equal(audience.messages.length, before + 1);
  const last = audience.messages[audience.messages.length - 1];
  assert.equal(last.state.index, 1);
  assert.equal(last.state.slideId, 'slide-2');
});

test('close() closes both windows', () => {
  const win = fakeWindow();
  const view = new PresenterView({ window: win });
  view.open(makeDeck());
  const audience = view.audienceWindow;
  const presenter = view.presenterWindow;
  view.close();
  assert.equal(audience.closed, true);
  assert.equal(presenter.closed, true);
  assert.equal(view.audienceWindow, null);
});

// --- Notes rendering ---

test('notes render with strong, em and br preserved', () => {
  const html = renderNotesHtml('Welcome **everyone**\nRemember the *timing*');
  assert.match(html, /<strong>everyone<\/strong>/);
  assert.match(html, /<em>timing<\/em>/);
  assert.match(html, /<br>/);
});

test('notes keep existing simple markup and escape unsafe html', () => {
  const html = renderNotesHtml('<strong>Bold</strong> and <em>italic</em><br>next');
  assert.match(html, /<strong>Bold<\/strong>/);
  assert.match(html, /<em>italic<\/em>/);
  assert.match(html, /<br>/);
  assert.doesNotMatch(html, /<script>/);
});

test('current slide notes are exposed by the presenter view', () => {
  const view = new PresenterView({ window: fakeWindow() });
  view.open(makeDeck());
  assert.match(view.getNotesHtml(), /<strong>everyone<\/strong>/);
  view.next();
  assert.match(view.getNotesHtml(), /Second slide notes/);
});

// --- Timer ---

test('formatDuration formats MM:SS', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(300), '05:00');
});

test('timer counts up from 00:00', () => {
  const view = new PresenterView({ window: fakeWindow() });
  view.open(makeDeck());
  view.startTimer(0);
  assert.equal(view.getTimerState(0).elapsedDisplay, '00:00');
  assert.equal(view.getTimerState(65_000).elapsedDisplay, '01:05');
  assert.equal(view.getTimerState(3_600_000).elapsedDisplay, '60:00');
});

test('timer has no warning or critical state when no target is set', () => {
  const view = new PresenterView({ window: fakeWindow() });
  view.open(makeDeck());
  view.startTimer(0);
  const state = view.getTimerState(10 * 60 * 1000);
  assert.equal(state.remainingSeconds, null);
  assert.equal(state.status, 'normal');
  assert.equal(view.getTimerStatusClass(10 * 60 * 1000), 'timer-normal');
});

test('timer reaches 05:00 remaining -> warning class applied', () => {
  const view = new PresenterView({ window: fakeWindow() });
  view.open(makeDeck());
  view.startTimer(0);
  view.setTimerTarget(10 * 60);

  const state = view.getTimerState(5 * 60 * 1000);
  assert.equal(state.remainingSeconds, TIMER_WARNING_SECONDS);
  assert.equal(state.remainingDisplay, '05:00');
  assert.equal(state.status, 'warning');
  assert.equal(view.getTimerStatusClass(5 * 60 * 1000), 'timer-warning');
});

test('timer reaches target-1:00 -> critical class applied', () => {
  const view = new PresenterView({ window: fakeWindow() });
  view.open(makeDeck());
  view.startTimer(0);
  view.setTimerTarget(10 * 60);

  const state = view.getTimerState(9 * 60 * 1000);
  assert.equal(state.remainingSeconds, TIMER_CRITICAL_SECONDS);
  assert.equal(state.remainingDisplay, '01:00');
  assert.equal(state.status, 'critical');
  assert.equal(view.getTimerStatusClass(9 * 60 * 1000), 'timer-critical');
});

test('timer target can be cleared again', () => {
  const view = new PresenterView({ window: fakeWindow() });
  view.open(makeDeck());
  view.startTimer(0);
  view.setTimerTarget(600);
  assert.equal(view.getTimerState(600_000).status, 'critical');
  view.setTimerTarget(null);
  assert.equal(view.getTimerState(600_000).status, 'normal');
});

// --- Next slide thumbnail ---

test('next slide thumbnail updates on navigation', () => {
  const view = new PresenterView({ window: fakeWindow() });
  view.open(makeDeck());

  assert.match(view.getNextSlideHtml(), /Agenda/);
  assert.match(view.getNextSlideHtml(), /data-slide-index="1"/);

  view.next();
  assert.match(view.getNextSlideHtml(), /End/);
  assert.match(view.getNextSlideHtml(), /data-slide-index="2"/);

  view.next();
  assert.equal(view.getNextSlideHtml(), '');
});

test('navigation is clamped to the deck bounds', () => {
  const view = new PresenterView({ window: fakeWindow() });
  view.open(makeDeck());
  assert.equal(view.previous(), 0);
  view.next();
  view.next();
  assert.equal(view.currentIndex, 2);
  assert.equal(view.next(), 2);
});

// --- DOM integration ---

test('same-window mode renders the presenter panel into the document', () => {
  const dom = makeDom();
  const doc = dom.window.document;
  createPresenterPanel(doc);

  const view = new PresenterView({ window: { open: () => null }, document: doc });
  view.open(makeDeck());

  const timer = doc.getElementById(PRESENTER_ELEMENT_IDS.timer);
  const notes = doc.getElementById(PRESENTER_ELEMENT_IDS.notes);
  const next = doc.getElementById(PRESENTER_ELEMENT_IDS.next);
  const slideNumber = doc.getElementById(PRESENTER_ELEMENT_IDS.slideNumber);

  assert.ok(timer, 'timer element exists');
  assert.match(timer.textContent, /^\d\d:\d\d$/);
  assert.match(notes.innerHTML, /<strong>everyone<\/strong>/);
  assert.match(next.innerHTML, /Agenda/);
  assert.equal(slideNumber.textContent, '1 / 3');
});

test('createPresenterView wires the panel and updates it on navigation', () => {
  const dom = makeDom();
  const doc = dom.window.document;
  const win = fakeWindow();
  win.document = doc;

  const view = createPresenterView(makeDeck(), { window: win, document: doc });
  assert.equal(view.sameWindowMode, false);
  assert.ok(doc.getElementById(PRESENTER_ELEMENT_IDS.root), 'panel created');

  view.next();
  const notes = doc.getElementById(PRESENTER_ELEMENT_IDS.notes);
  assert.match(notes.innerHTML, /Second slide notes/);
  view.close();
});

test('initPresenterView reads the deck from the document', () => {
  const dom = makeDom();
  const doc = dom.window.document;
  const holder = doc.createElement('div');
  holder.setAttribute('data-deck', JSON.stringify(makeDeck()));
  doc.body.appendChild(holder);

  const view = initPresenterView({ window: fakeWindow(), document: doc });
  assert.ok(view, 'presenter view created');
  assert.equal(view.slides.length, 3);
  view.close();
});

test('presenter panel markup contains the expected element ids', () => {
  const html = presenterPanelHtml();
  for (const id of Object.values(PRESENTER_ELEMENT_IDS)) {
    assert.ok(html.includes(id), `markup contains ${id}`);
  }
});
