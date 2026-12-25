import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  SpellChecker,
  normalizeWord,
  levenshtein,
  DEFAULT_DICTIONARY_URL,
} from '../../src/document/spell.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const dictionaryPath = path.join(here, '../../public/assets/dictionary.txt');

async function bundledChecker(): Promise<SpellChecker> {
  const text = await readFile(dictionaryPath, 'utf8');
  return new SpellChecker().loadText(text);
}

test('dictionary.txt exists in public/assets and is non-empty', async () => {
  const text = await readFile(dictionaryPath, 'utf8');
  assert.ok(text.trim().length > 0, 'dictionary.txt must not be empty');
  assert.ok(text.split(/\r?\n/).some((w) => w.trim() === 'hello'));
});

test("check('hello') returns true and check('helo') returns false", async () => {
  const checker = await bundledChecker();
  assert.equal(checker.check('hello'), true);
  assert.equal(checker.check('helo'), false);
});

test("suggest('helo', 3) includes 'hello'", async () => {
  const checker = await bundledChecker();
  const suggestions = checker.suggest('helo', 3);
  assert.ok(suggestions.includes('hello'), `expected 'hello' in ${JSON.stringify(suggestions)}`);
  assert.ok(suggestions.length <= 3);
});

test('check is case-insensitive and ignores surrounding punctuation', async () => {
  const checker = await bundledChecker();
  assert.equal(checker.check('Hello'), true);
  assert.equal(checker.check('HELLO'), true);
  assert.equal(checker.check('"hello,"'), true);
  assert.equal(checker.check('Helo'), false);
});

test('suggest returns [] for correctly spelled words and respects max', async () => {
  const checker = await bundledChecker();
  assert.deepEqual(checker.suggest('hello', 5), []);
  assert.ok(checker.suggest('wrld', 2).length <= 2);
});

test('dictionary loads within 500ms via fetch of the bundled file', async () => {
  const text = await readFile(dictionaryPath, 'utf8');
  const fetchImpl = async (url: any) => {
    assert.equal(String(url), DEFAULT_DICTIONARY_URL);
    return new Response(text, { status: 200 });
  };
  const started = Date.now();
  const checker = await new SpellChecker({ fetchImpl: fetchImpl as any }).load();
  const elapsed = Date.now() - started;
  assert.ok(checker.loaded);
  assert.ok(elapsed < 500, `load took ${elapsed}ms`);
  assert.equal(checker.check('hello'), true);
  assert.equal(checker.check('helo'), false);
});

test('load rejects on HTTP error', async () => {
  const fetchImpl = async () => new Response('nope', { status: 404 });
  await assert.rejects(
    () => new SpellChecker({ fetchImpl: fetchImpl as any }).load(),
    /404/,
  );
});

test('normalizeWord and levenshtein helpers', () => {
  assert.equal(normalizeWord('  HeLLo! '), 'hello');
  assert.equal(normalizeWord('...'), '');
  assert.equal(levenshtein('helo', 'hello'), 1);
  assert.equal(levenshtein('abc', 'abc'), 0);
  assert.equal(levenshtein('', 'ab'), 2);
});
