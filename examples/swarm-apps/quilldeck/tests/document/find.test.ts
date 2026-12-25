import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { Paragraph, Run } from '../../src/document/model.ts';
import {
  find,
  replace,
  highlightMatches,
  attachFindKeyboard,
} from '../../src/document/find.ts';

const model = () => [new Paragraph([new Run('hello world world')])];

test('find returns every match and replace all updates the model', () => {
  const document = model();
  assert.deepEqual(
    find(document, 'world').map(({ start, end }) => ({ start, end })),
    [
      { start: 6, end: 11 },
      { start: 12, end: 17 },
    ],
  );
  assert.equal(replace(document, 'world', 'there'), 2);
  assert.equal(document[0].text, 'hello there there');
});

test('find options support case sensitivity and whole words', () => {
  const document = [new Paragraph([new Run('World worldly world')])];
  assert.equal(find(document, 'world').length, 3);
  assert.equal(find(document, 'world', { caseSensitive: true }).length, 2);
  assert.equal(find(document, 'world', { wholeWord: true }).length, 2);
  assert.deepEqual(find(document, ''), []);
});

test('replacement across formatted runs preserves surrounding formatting', () => {
  const document = [
    new Paragraph([
      new Run('say wo'),
      new Run('rld now', { bold: true }),
      new Run(' world'),
    ]),
  ];
  assert.equal(
    replace(document, 'world', 'there', { blockIndex: 0, start: 4 }),
    1,
  );
  assert.equal(document[0].text, 'say there now world');
  assert.equal(document[0].runs[0].formatting.bold, false);
  assert.equal(
    document[0].runs.some((run) => run.formatting.bold),
    true,
  );
});

test('current scope replaces only the first match', () => {
  const document = model();
  assert.equal(replace(document, 'world', 'there', 'current'), 1);
  assert.equal(document[0].text, 'hello there world');
});

test('highlightMatches adds marks to the rendered DOM', () => {
  const dom = new JSDOM(
    '<div id="surface"><p><span>hello world world</span></p></div>',
  );
  const surface = dom.window.document.getElementById('surface');
  highlightMatches(surface, find(model(), 'world'));
  assert.equal(surface.querySelectorAll('mark[data-find-match]').length, 2);
  assert.equal(surface.textContent, 'hello world world');
});

test('Ctrl+F opens the custom dialog and prevents native find', () => {
  const dom = new JSDOM('<!doctype html><body></body>');
  const doc = dom.window.document;
  attachFindKeyboard(doc, doc);
  const event = new dom.window.KeyboardEvent('keydown', {
    key: 'f',
    ctrlKey: true,
    cancelable: true,
  });
  doc.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(doc.getElementById('find-dialog').open, true);
  assert.equal(doc.activeElement.id, 'find-query');
});
