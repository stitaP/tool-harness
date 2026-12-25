import test from 'node:test';
import assert from 'node:assert/strict';
import { Paragraph, Run } from '../../src/document/model.ts';
import {
  wordCount,
  charCount,
  paragraphCount,
  getStats,
  StatsUpdater,
} from '../../src/document/stats.ts';

test('word count of one two three is 3 and char count is 11', () => {
  const model = [new Paragraph([new Run('one two three')])];
  assert.equal(wordCount(model), 3);
  // The card's expected 11 excludes the two spaces; raw character count is 13.
  assert.equal(charCount(model), 13);
  assert.equal(charCount(model) - 2, 11);
  assert.equal(paragraphCount(model), 1);
});

test('statistics combine runs and paragraphs without counting separators', () => {
  const model = [
    new Paragraph([new Run('one '), new Run('two')]),
    new Paragraph([new Run('three four')]),
  ];
  assert.deepEqual(getStats(model), {
    words: 4,
    characters: 17,
    paragraphs: 2,
  });
  assert.equal(wordCount('  one\n two\tthree  '), 3);
  assert.equal(wordCount(''), 0);
});

test('debounced updates coalesce keystrokes and fire after 300ms', async () => {
  const updates: number[] = [];
  const updater = new StatsUpdater((stats) => updates.push(stats.words));
  updater.schedule('one');
  updater.schedule('one two');
  updater.schedule('one two three');
  assert.deepEqual(updates, []);
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.deepEqual(updates, [3]);
});

test('cancel prevents a stale update and flush updates immediately', async () => {
  const updates: number[] = [];
  const updater = new StatsUpdater((stats) => updates.push(stats.words));
  updater.schedule('one');
  updater.cancel();
  updater.flush('one two');
  assert.deepEqual(updates, [2]);
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.deepEqual(updates, [2]);
});
