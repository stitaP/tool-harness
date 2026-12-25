// Architecture checks for the pure-logic layout (card US01012).
//
// Acceptance criteria exercised here:
//   1. ESLint fails if src/ uses window, document, or canvas APIs.
//   2. All src/ modules import only node: or relative modules (plus the
//      Node-compatible deps already used by the project).
//   3. tests/ structure mirrors src/ exactly.
//   4. node --test runs all tests without a browser.
//
// Everything below runs in the plain Node.js test runner: no browser, no jsdom.

import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ESLint } from 'eslint';

import {
  ROOT,
  SRC_DIR,
  TESTS_DIR,
  BROWSER_GLOBALS,
  ALLOWED_BARE_IMPORTS,
  collectSrcFiles,
  collectTestFiles,
  listSubdirectories,
  extractImportSpecifiers,
  classifyImport,
  findForbiddenImports,
  findBrowserGlobals,
  compareDirectoryStructure,
  isDirectory,
} from './helpers.mjs';

/** The five domain directories the card requires in src/ and tests/. */
const REQUIRED_DOMAINS = ['grid', 'formula', 'ml', 'charts', 'io'];

describe('src/ pure-logic architecture', () => {
  test('the required domain directories exist in src/ and tests/', () => {
    for (const domain of REQUIRED_DOMAINS) {
      assert.ok(
        isDirectory(join(SRC_DIR, domain)),
        `src/${domain}/ must exist (card US01012)`,
      );
      assert.ok(
        isDirectory(join(TESTS_DIR, domain)),
        `tests/${domain}/ must exist to mirror src/${domain}/ (card US01012)`,
      );
    }
  });

  test('src/ contains no browser globals', () => {
    const problems = findBrowserGlobals(SRC_DIR);
    assert.deepEqual(
      problems,
      [],
      `browser globals found in src/: ${problems
        .map((p) => `${p.file}:${p.line} ${p.global}`)
        .join(', ')}`,
    );
  });

  test('src/ imports only node:, relative, or allow-listed Node-compatible modules', () => {
    const problems = findForbiddenImports(SRC_DIR);
    assert.deepEqual(
      problems,
      [],
      `forbidden imports in src/: ${problems
        .map((p) => `${p.file} -> ${p.specifier}`)
        .join(', ')}`,
    );
  });

  test('the import classifier recognises node:, relative and allow-listed specifiers', () => {
    assert.equal(classifyImport('node:crypto'), 'node');
    assert.equal(classifyImport('./regression.ts'), 'relative');
    assert.equal(classifyImport('../grid/cell.ts'), 'relative');
    for (const allowed of ALLOWED_BARE_IMPORTS) {
      assert.equal(classifyImport(allowed), 'allowed-bare');
    }
    assert.equal(classifyImport('react'), 'forbidden');
    assert.equal(classifyImport('some-browser-lib'), 'forbidden');
  });

  test('the import extractor finds static, re-export and dynamic imports', () => {
    const source = [
      "import { a } from 'node:fs';",
      "import './side-effect.mjs';",
      "export { b } from './b.ts';",
      "const c = await import('node:path');",
    ].join('\n');
    const specifiers = extractImportSpecifiers(source);
    assert.ok(specifiers.includes('node:fs'));
    assert.ok(specifiers.includes('./side-effect.mjs'));
    assert.ok(specifiers.includes('./b.ts'));
    assert.ok(specifiers.includes('node:path'));
  });

  test('ESLint fails when a src/ module uses a browser global', async () => {
    const eslint = new ESLint({ cwd: ROOT });
    const probe = join(SRC_DIR, '__us01012_browser_probe__.ts');
    const code = [
      'export function probe(): number {',
      '  // Deliberate violation: browser API in src/ must be rejected.',
      '  return window.innerWidth + document.title.length;',
      '}',
      '',
    ].join('\n');

    const results = await eslint.lintText(code, { filePath: probe });
    assert.equal(results.length, 1, 'ESLint must return a result for the probe file');
    const messages = results[0].messages;
    assert.ok(messages.length > 0, 'ESLint must report at least one problem for the probe file');
    const restricted = messages.filter((m) => m.ruleId === 'no-restricted-globals');
    assert.ok(
      restricted.length > 0,
      `expected a no-restricted-globals error, got: ${JSON.stringify(messages)}`,
    );
    const reported = new Set(restricted.map((m) => m.message));
    assert.ok(
      [...reported].some((m) => m.includes('window')),
      `the error message must name the offending global, got: ${[...reported].join(' | ')}`,
    );
  });

  test('ESLint passes for the existing pure-logic modules in src/', async () => {
    const eslint = new ESLint({ cwd: ROOT });
    const results = await eslint.lintFiles(['src/']);
    const errors = results.flatMap((r) =>
      r.messages
        .filter((m) => m.severity === 2)
        .map((m) => `${r.filePath}: ${m.message} (${m.ruleId})`),
    );
    assert.deepEqual(errors, [], `ESLint must pass for src/:\n${errors.join('\n')}`);
  });

  test('tests/ mirrors the src/ directory structure', () => {
    const { missingInTests, extraInTests } = compareDirectoryStructure(SRC_DIR, TESTS_DIR);
    assert.deepEqual(
      missingInTests,
      [],
      `src/ directories without a tests/ mirror: ${missingInTests.join(', ')}`,
    );
    assert.deepEqual(
      extraInTests,
      [],
      `tests/ directories without a src/ counterpart: ${extraInTests.join(', ')}`,
    );
  });

  test('every src/ domain has at least one test file', () => {
    const testFiles = collectTestFiles(TESTS_DIR);
    for (const domain of listSubdirectories(SRC_DIR)) {
      const inDomain = testFiles.filter((f) => f.includes(`${join('tests', domain)}`));
      assert.ok(
        inDomain.length > 0,
        `tests/${domain}/ must contain at least one *.test.* file (card US01012)`,
      );
    }
  });

  test('test discovery finds all test modules under tests/', () => {
    const testFiles = collectTestFiles(TESTS_DIR);
    assert.ok(testFiles.length > 0, 'tests/ must contain test files');
    for (const domain of REQUIRED_DOMAINS) {
      const inDomain = testFiles.filter((f) => f.includes(join('tests', domain)));
      assert.ok(inDomain.length > 0, `tests/${domain}/ must contain test files`);
    }
  });

  test('the browser-global list matches the card specification', () => {
    assert.deepEqual(BROWSER_GLOBALS, [
      'window',
      'document',
      'navigator',
      'CanvasRenderingContext2D',
      'WebGLRenderingContext',
    ]);
  });

  test('src/ source files are collected for the architecture scan', () => {
    const files = collectSrcFiles(SRC_DIR);
    assert.ok(files.length > 0, 'src/ must contain source files');
    assert.ok(
      files.some((f) => f.endsWith('.ts')),
      'src/ must contain TypeScript modules',
    );
  });
});
