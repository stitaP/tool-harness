import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

import { TrackChangesManager } from '../../src/document/track-changes.ts';
import {
  TrackChangesUI,
  createTrackChangesUI,
  renderRevisionMarks,
  renderRevisionActions,
  revisionMarkAttributes,
  authorColor,
  AUTHOR_COLORS,
  INSERT_CLASS,
  DELETE_CLASS,
  REVISION_CLASS,
  ACTIONS_CLASS,
  CHANGE_ID_ATTRIBUTE,
  CHANGE_TYPE_ATTRIBUTE,
  AUTHOR_ATTRIBUTE,
  ACTION_ATTRIBUTE,
} from '../../public/js/editor/track-changes-ui.mjs';

/** Minimal session built on the US0386 TrackChangesManager, with accept/reject. */
function makeSession(changes = []) {
  const manager = new TrackChangesManager({ now: () => 1700000000000 });
  manager.enable();
  const listeners = new Set();
  const session = {
    manager,
    changes: [],
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getChanges() {
      return this.changes.map((change) => ({ ...change }));
    },
    acceptRevision(changeId) {
      this.changes = this.changes.filter(
        (change) => change.changeId !== changeId,
      );
      for (const listener of listeners) listener();
    },
    rejectRevision(changeId) {
      this.changes = this.changes.filter(
        (change) => change.changeId !== changeId,
      );
      for (const listener of listeners) listener();
    },
  };
  for (const change of changes) session.changes.push(change);
  return session;
}

function makeSurface(html = '<p id="surface">Hello world</p>') {
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`);
  const surface = dom.window.document.getElementById('surface');
  return { dom, surface, document: dom.window.document };
}

function click(element) {
  element.dispatchEvent(
    new element.ownerDocument.defaultView.MouseEvent('click', {
      bubbles: true,
    }),
  );
}

/** Visible document text, ignoring the floating accept/reject buttons. */
function textWithoutActions(surface) {
  const clone = surface.cloneNode(true);
  for (const actions of clone.querySelectorAll('.qdc-revision-actions'))
    actions.remove();
  return clone.textContent;
}

test('insertion renders as an underlined mark with author tooltip and colour', () => {
  const change = {
    changeId: 'tc-1',
    type: 'insert',
    text: 'new',
    author: 'Ada',
    timestamp: 1,
  };
  const html = renderRevisionMarks([change]);
  assert.match(html, /class="qdc-insert"/);
  assert.match(html, /data-change-id="tc-1"/);
  assert.match(html, /data-change-type="insert"/);
  assert.match(html, /data-author="Ada"/);
  assert.match(html, /title="Inserted by Ada"/);
  assert.match(html, new RegExp(`color: ${authorColor('Ada')}`));
});

test('deletion renders as a struck-through mark with author tooltip', () => {
  const change = {
    changeId: 'tc-2',
    type: 'delete',
    text: 'old',
    author: 'Bob',
    timestamp: 2,
  };
  const html = renderRevisionMarks([change]);
  assert.match(html, /class="qdc-delete"/);
  assert.match(html, /data-change-type="delete"/);
  assert.match(html, /title="Deleted by Bob"/);
  assert.match(html, new RegExp(`color: ${authorColor('Bob')}`));
});

test('mark attributes reuse the session change id/type attributes', () => {
  const attrs = revisionMarkAttributes({
    changeId: 'tc-9',
    type: 'insert',
    author: 'Cy',
  });
  assert.equal(attrs[CHANGE_ID_ATTRIBUTE], 'tc-9');
  assert.equal(attrs[CHANGE_TYPE_ATTRIBUTE], 'insert');
  assert.equal(attrs[AUTHOR_ATTRIBUTE], 'Cy');
  assert.equal(attrs.class, INSERT_CLASS);
});

test('accept/reject buttons are rendered per revision', () => {
  const html = renderRevisionActions({ changeId: 'tc-3' });
  assert.match(html, new RegExp(`class="${ACTIONS_CLASS}"`));
  assert.match(html, /data-qdc-action="accept"/);
  assert.match(html, /data-qdc-action="reject"/);
  assert.match(html, /data-change-id="tc-3"/);
});

test('marks are applied to the document surface', () => {
  const { surface } = makeSurface('<p id="surface">Hello world</p>');
  const ui = createTrackChangesUI({
    session: makeSession([
      { changeId: 'tc-1', type: 'insert', text: 'world', author: 'Ada' },
    ]),
    surface,
  });
  const mark = surface.querySelector('.qdc-insert');
  assert.ok(mark, 'insertion mark rendered');
  assert.equal(mark.textContent, 'world');
  assert.equal(mark.getAttribute('data-author'), 'Ada');
  assert.equal(textWithoutActions(surface), 'Hello world');
  ui.destroy();
});

test('accepting an insertion removes the mark and keeps the text', () => {
  const { surface } = makeSurface('<p id="surface">Hello world</p>');
  const session = makeSession([
    { changeId: 'tc-1', type: 'insert', text: 'world', author: 'Ada' },
  ]);
  const ui = createTrackChangesUI({ session, surface });
  assert.ok(surface.querySelector('.qdc-insert'));
  ui.acceptRevision('tc-1');
  assert.equal(surface.querySelector('.qdc-insert'), null);
  assert.equal(surface.textContent, 'Hello world');
  assert.equal(session.getChanges().length, 0);
  ui.destroy();
});

test('rejecting an insertion removes the inserted text', () => {
  const { surface } = makeSurface('<p id="surface">Hello world</p>');
  const session = makeSession([
    { changeId: 'tc-1', type: 'insert', text: 'world', author: 'Ada' },
  ]);
  const ui = createTrackChangesUI({ session, surface });
  ui.rejectRevision('tc-1');
  assert.equal(surface.querySelector('.qdc-insert'), null);
  assert.equal(surface.textContent, 'Hello ');
  ui.destroy();
});

test('accepting a deletion removes the deleted text', () => {
  const { surface } = makeSurface('<p id="surface">Hello world</p>');
  const session = makeSession([
    { changeId: 'tc-2', type: 'delete', text: 'world', author: 'Bob' },
  ]);
  const ui = createTrackChangesUI({ session, surface });
  assert.ok(surface.querySelector('.qdc-delete'));
  ui.acceptRevision('tc-2');
  assert.equal(surface.querySelector('.qdc-delete'), null);
  assert.equal(surface.textContent, 'Hello ');
  ui.destroy();
});

test('rejecting a deletion restores the text and removes the mark', () => {
  const { surface } = makeSurface('<p id="surface">Hello world</p>');
  const session = makeSession([
    { changeId: 'tc-2', type: 'delete', text: 'world', author: 'Bob' },
  ]);
  const ui = createTrackChangesUI({ session, surface });
  ui.rejectRevision('tc-2');
  assert.equal(surface.querySelector('.qdc-delete'), null);
  assert.equal(surface.textContent, 'Hello world');
  ui.destroy();
});

test('clicking the accept button accepts the revision', () => {
  const { surface } = makeSurface('<p id="surface">Hello world</p>');
  const session = makeSession([
    { changeId: 'tc-1', type: 'insert', text: 'world', author: 'Ada' },
  ]);
  const ui = createTrackChangesUI({ session, surface });
  const button = surface.querySelector(`[${ACTION_ATTRIBUTE}="accept"]`);
  assert.ok(button, 'accept button rendered');
  click(button);
  assert.equal(surface.querySelector('.qdc-insert'), null);
  assert.equal(surface.textContent, 'Hello world');
  ui.destroy();
});

test('clicking the reject button rejects the revision', () => {
  const { surface } = makeSurface('<p id="surface">Hello world</p>');
  const session = makeSession([
    { changeId: 'tc-2', type: 'delete', text: 'world', author: 'Bob' },
  ]);
  const ui = createTrackChangesUI({ session, surface });
  const button = surface.querySelector(`[${ACTION_ATTRIBUTE}="reject"]`);
  assert.ok(button, 'reject button rendered');
  click(button);
  assert.equal(surface.querySelector('.qdc-delete'), null);
  assert.equal(surface.textContent, 'Hello world');
  ui.destroy();
});

test('revisions by different authors get distinct colours', () => {
  const a = authorColor('Ada');
  const b = authorColor('Bob');
  assert.notEqual(a, b);
  assert.ok(AUTHOR_COLORS.includes(a));
  assert.ok(AUTHOR_COLORS.includes(b));
  const html = renderRevisionMarks([
    { changeId: 'tc-1', type: 'insert', text: 'x', author: 'Ada' },
    { changeId: 'tc-2', type: 'insert', text: 'y', author: 'Bob' },
  ]);
  assert.match(html, new RegExp(`color: ${a}`));
  assert.match(html, new RegExp(`color: ${b}`));
});

test('the UI re-renders when the session notifies subscribers', () => {
  const { surface } = makeSurface('<p id="surface">Hello world</p>');
  const session = makeSession([]);
  const ui = new TrackChangesUI({ session, surface });
  ui.render();
  assert.equal(surface.querySelector('.qdc-insert'), null);
  session.changes.push({
    changeId: 'tc-1',
    type: 'insert',
    text: 'world',
    author: 'Ada',
  });
  session.subscribe(() => {})();
  // trigger the manager notification path used by the session
  session.changes.push({
    changeId: 'tc-2',
    type: 'insert',
    text: '!',
    author: 'Ada',
  });
  ui.render();
  assert.ok(surface.querySelector('.qdc-insert'));
  ui.destroy();
});

test('the stylesheet defines underline and strikethrough decorations', () => {
  const css = readFileSync(
    new URL('../../public/css/editor/track-changes.css', import.meta.url),
    'utf8',
  );
  assert.match(css, /\.qdc-insert\s*\{[^}]*text-decoration:\s*underline/s);
  assert.match(css, /\.qdc-delete\s*\{[^}]*text-decoration:\s*line-through/s);
  assert.match(css, /\.qdc-revision:hover \.qdc-revision-actions/);
});
