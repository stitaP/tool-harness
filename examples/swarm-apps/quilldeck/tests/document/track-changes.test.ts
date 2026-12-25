/**
 * Tests for track changes recording and rendering (US0386).
 *
 * Run: node --test tests/document/track-changes.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  TrackChangesManager,
  renderChangeMark,
  markAttributes,
  escapeHtml,
  INSERT_CLASS,
  DELETE_CLASS,
  CHANGE_ID_ATTRIBUTE,
  CHANGE_TYPE_ATTRIBUTE,
} from '../../src/document/track-changes.ts';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, '..', '..');

/** Fixed clock so timestamps are deterministic. */
function fakeClock(start = 1_700_000_000_000) {
  let t = start;
  return () => {
    t += 1;
    return t;
  };
}

test('enable track changes and record an insertion with changeId and timestamp', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  assert.equal(manager.isEnabled(), false);

  manager.enable();
  assert.equal(manager.isEnabled(), true);

  const change = manager.recordInsert('new');
  assert.ok(change, 'insertion should be recorded when enabled');
  assert.equal(change.type, 'insert');
  assert.equal(change.text, 'new');
  assert.equal(change.changeId, 'tc-1');
  assert.equal(typeof change.timestamp, 'number');
  assert.ok(Number.isFinite(change.timestamp) && change.timestamp > 0, 'timestamp is a real epoch value');
});

test('record a deletion with its own changeId and timestamp', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  manager.enable();

  const change = manager.recordDelete('old');
  assert.ok(change, 'deletion should be recorded when enabled');
  assert.equal(change.type, 'delete');
  assert.equal(change.text, 'old');
  assert.equal(change.changeId, 'tc-1');
  assert.equal(typeof change.timestamp, 'number');
});

test('multiple changes get unique IDs and their own timestamps', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  manager.enable();

  const a = manager.recordInsert('hello');
  const b = manager.recordDelete('world');
  const c = manager.recordInsert('again');

  assert.ok(a && b && c);
  assert.notEqual(a.changeId, b.changeId);
  assert.notEqual(b.changeId, c.changeId);
  assert.notEqual(a.timestamp, b.timestamp, 'injected clock advances per change');
  assert.notEqual(b.timestamp, c.timestamp);

  const changes = manager.getChanges();
  assert.equal(changes.length, 3);
  assert.deepEqual(
    changes.map((ch) => ch.changeId),
    ['tc-1', 'tc-2', 'tc-3'],
  );
  // getChanges returns copies: mutating them must not affect the manager.
  changes[0].text = 'tampered';
  assert.equal(manager.getChanges()[0].text, 'hello');
});

test('disabled track changes records nothing', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });

  // Never enabled: nothing recorded.
  assert.equal(manager.recordInsert('nope'), null);
  assert.equal(manager.recordDelete('nope'), null);
  assert.equal(manager.count, 0);

  manager.enable();
  assert.ok(manager.recordInsert('marked'));
  assert.equal(manager.count, 1);

  manager.disable();
  assert.equal(manager.isEnabled(), false);
  assert.equal(manager.recordInsert('after disable'), null);
  assert.equal(manager.recordDelete('after disable'), null);
  assert.equal(manager.count, 1, 'edits after disable are not marked');
  assert.deepEqual(manager.getChanges().map((ch) => ch.text), ['marked']);
});

test('recordInsert/recordDelete accept an optional position', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  manager.enable();
  const ins = manager.recordInsert('abc', 7);
  const del = manager.recordDelete('xy', 2);
  assert.ok(ins && del);
  assert.equal(ins.position, 7);
  assert.equal(del.position, 2);
});

test('clear() empties the list but IDs stay unique afterwards', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  manager.enable();
  manager.recordInsert('first');
  manager.clear();
  assert.equal(manager.count, 0);
  const next = manager.recordInsert('second');
  assert.ok(next);
  assert.equal(next.changeId, 'tc-2', 'counter is not reset by clear()');
});

test('toJSON/fromJSON round-trip preserves changes', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  manager.enable();
  manager.recordInsert('kept', 3);
  manager.recordDelete('gone', 10);

  const restored = TrackChangesManager.fromJSON(JSON.parse(JSON.stringify(manager.toJSON())));
  assert.deepEqual(restored.getChanges(), manager.getChanges());
});

test('renderChangeMark produces insertion span with class, data-change-id and data-change-type', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  manager.enable();
  const change = manager.recordInsert('new')!;
  const html = renderChangeMark(change);

  assert.ok(html.includes(`class="${INSERT_CLASS}"`), `underline class in ${html}`);
  assert.ok(html.includes(`${CHANGE_ID_ATTRIBUTE}="${change.changeId}"`));
  assert.ok(html.includes(`${CHANGE_TYPE_ATTRIBUTE}="insert"`));
  assert.ok(html.includes('>new</span>'));
});

test('renderChangeMark produces deletion span with strikethrough class', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  manager.enable();
  const change = manager.recordDelete('old')!;
  const html = renderChangeMark(change);

  assert.ok(html.includes(`class="${DELETE_CLASS}"`), `strikethrough class in ${html}`);
  assert.ok(html.includes(`${CHANGE_ID_ATTRIBUTE}="${change.changeId}"`));
  assert.ok(html.includes(`${CHANGE_TYPE_ATTRIBUTE}="delete"`));
});

test('markAttributes maps insert/delete to the right CSS classes', () => {
  const insert = markAttributes({ changeId: 'tc-9', type: 'insert' });
  const del = markAttributes({ changeId: 'tc-9', type: 'delete' });
  assert.equal(insert.class, 'tc-insert');
  assert.equal(del.class, 'tc-delete');
  assert.equal(insert[CHANGE_ID_ATTRIBUTE], 'tc-9');
  assert.equal(del[CHANGE_TYPE_ATTRIBUTE], 'delete');
});

test('renderChangeMark escapes HTML in text', () => {
  const manager = new TrackChangesManager({ now: fakeClock() });
  manager.enable();
  const change = manager.recordInsert('<b>&"x</b>')!;
  const html = renderChangeMark(change);
  assert.ok(!html.includes('<b>'), 'raw HTML must not leak into the mark');
  assert.ok(html.includes('&lt;b&gt;&amp;&quot;x&lt;/b&gt;'));
  assert.equal(escapeHtml("a'b"), 'a&#39;b');
});

test('editor.css styles insertion underline and deletion strikethrough', () => {
  const css = readFileSync(join(projectRoot, 'public', 'css', 'editor.css'), 'utf8');

  const insertRule = new RegExp(`\\.${INSERT_CLASS}[^{]*\\{[^}]*\\}`);
  assert.match(css, insertRule, 'a .tc-insert rule exists');
  const insertBlock = css.match(insertRule)![0];
  assert.match(insertBlock, /text-decoration[^;]*(underline|line-through)/, 'insertion mark is underlined');
  assert.match(insertBlock, /border-bottom[^;]*solid|text-decoration-color/, 'insertion mark is colored');

  const deleteRule = new RegExp(`\\.${DELETE_CLASS}[^{]*\\{[^}]*\\}`);
  assert.match(css, deleteRule, 'a .tc-delete rule exists');
  const deleteBlock = css.match(deleteRule)![0];
  assert.match(deleteBlock, /line-through/, 'deletion mark is struck through');
});

test('editor.mjs renderer wires track changes marks into the document', () => {
  const source = readFileSync(join(projectRoot, 'public', 'js', 'editor.mjs'), 'utf8');

  // The renderer must use the shared mark classes and attributes.
  assert.ok(source.includes('tc-insert'), 'editor renderer references the insertion mark class');
  assert.ok(source.includes('tc-delete'), 'editor renderer references the deletion mark class');
  assert.ok(source.includes('data-change-id'), 'marks carry the change id attribute');
  assert.ok(
    /trackChanges|track-changes/i.test(source),
    'editor has a track changes toggle/integration',
  );
});
