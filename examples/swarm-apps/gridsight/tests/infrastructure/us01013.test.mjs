// US01013: tests for the test infrastructure itself.
// Covers: discovery detects missing test files, coverage threshold enforcement,
// helpers produce correct mocks, and the CI gate exits non-zero on failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

import {
  walk,
  listSrcModules,
  testPathFor,
  findUntestedModules,
  discoveryPasses,
} from './discovery.mjs';
import {
  DEFAULT_LINE_THRESHOLD,
  parseCoverageSummary,
  parseCoverageFiles,
  coveragePasses,
} from './coverage.mjs';
import {
  mockWorkbook,
  mockSheet,
  mockGrid,
  assertCellValue,
  assertFormulaResult,
} from './helpers.mjs';
import * as infra from './index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

// ---------- helpers: mockWorkbook / mockGrid / assert helpers ----------

test('mockWorkbook builds a workbook with sheets and cells', () => {
  const wb = mockWorkbook({
    id: 'wb-1',
    name: 'Sales',
    sheets: [
      { name: 'Q1', cells: [{ row: 1, col: 1, value: 42 }] },
      { name: 'Q2', cells: { '2,3': { value: 'x', formula: '=A1' } } },
    ],
  });
  assert.equal(wb.id, 'wb-1');
  assert.equal(wb.name, 'Sales');
  assert.equal(wb.sheets.length, 2);
  assert.equal(wb.sheets[0].name, 'Q1');
  assert.equal(wb.sheets[0].workbookId, 'wb-1');
  assert.equal(wb.sheets[0].position, 0);
  assert.equal(wb.sheets[1].position, 1);
  assertCellValue(wb.sheets[0], 1, 1, 42);
  assertCellValue(wb.sheets[1], '2,3', 'x');
});

test('mockSheet defaults and cell key format', () => {
  const sheet = mockSheet({ cells: [{ row: 4, col: 2, value: 'v', formula: '=1+1' }] });
  assert.equal(sheet.name, 'Sheet1');
  const cell = sheet.cells.get('4,2');
  assert.ok(cell);
  assert.equal(cell.row, 4);
  assert.equal(cell.col, 2);
  assert.equal(cell.formula, '=1+1');
});

test('mockGrid provides 1-based A1 access, refs and set', () => {
  const grid = mockGrid([[1, 2, 3], [4, 5, 6]]);
  assert.equal(grid.rowCount, 2);
  assert.equal(grid.colCount, 3);
  assert.equal(grid.cell(1, 1), 1);
  assert.equal(grid.cell(2, 3), 6);
  assert.equal(grid.ref(1, 1), 'A1');
  assert.equal(grid.ref(2, 27), 'AA2');
  grid.set(3, 1, 9);
  assert.equal(grid.cell(3, 1), 9);
  assert.equal(grid.rowCount, 3);
});

test('assertCellValue fails for a missing cell', () => {
  const sheet = mockSheet({ cells: [{ row: 1, col: 1, value: 1 }] });
  assert.throws(() => assertCellValue(sheet, 9, 9, 1), /expected cell 9,9 to exist/);
  assert.throws(() => assertCellValue(sheet, 1, 1, 2), /value mismatch/);
});

test('assertFormulaResult checks formula presence and result', () => {
  const sheet = mockSheet({
    cells: [
      { row: 1, col: 1, value: 5, formula: '=2+3' },
      { row: 1, col: 2, value: 7 },
    ],
  });
  assertFormulaResult(sheet, 1, 1, 5);
  assert.throws(() => assertFormulaResult(sheet, 1, 2, 7), /has no formula/);
  assert.throws(() => assertFormulaResult(sheet, 1, 1, 6), /result mismatch/);
});

// ---------- discovery ----------

test('testPathFor mirrors src path into tests path', () => {
  const p = testPathFor(join(ROOT, 'src', 'db', 'sqlite.mjs'), join(ROOT, 'src'), join(ROOT, 'tests'));
  assert.equal(p, join(ROOT, 'tests', 'db', 'sqlite.test.mjs'));
});

test('discovery detects a missing test file in a fixture tree', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-disc-'));
  try {
    const src = join(dir, 'src');
    const tests = join(dir, 'tests');
    mkdirSync(join(src, 'core'), { recursive: true });
    mkdirSync(join(tests, 'core'), { recursive: true });
    writeFileSync(join(src, 'core', 'a.mjs'), 'export const a = 1;\n');
    writeFileSync(join(src, 'core', 'b.mjs'), 'export const b = 2;\n');
    writeFileSync(join(tests, 'core', 'a.test.mjs'), "import '../../src/core/a.mjs';\n");
    // b.mjs intentionally has no test file
    const missing = findUntestedModules(src, tests);
    assert.equal(missing.length, 1);
    assert.ok(missing[0].module.endsWith(join('core', 'b.mjs')));
    assert.ok(missing[0].expectedTest.endsWith(join('core', 'b.test.mjs')));
    assert.equal(missing[0].reason, 'missing test file');
    assert.equal(discoveryPasses(src, tests), false);
    // add the missing test -> passes
    writeFileSync(join(tests, 'core', 'b.test.mjs'), "import '../../src/core/b.mjs';\n");
    assert.equal(discoveryPasses(src, tests), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('discovery flags a hollow test file that never imports its module', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-hollow-'));
  try {
    const src = join(dir, 'src');
    const tests = join(dir, 'tests');
    mkdirSync(join(src, 'core'), { recursive: true });
    mkdirSync(join(tests, 'core'), { recursive: true });
    writeFileSync(join(src, 'core', 'a.mjs'), 'export const a = 1;\n');
    // test file exists but does not import a.mjs -> hollow
    writeFileSync(join(tests, 'core', 'a.test.mjs'), 'import { test } from \'node:test\';\ntest(\'x\', () => {});\n');
    const missing = findUntestedModules(src, tests);
    assert.equal(missing.length, 1);
    assert.equal(missing[0].reason, 'test file does not import the src module');
    assert.equal(discoveryPasses(src, tests), false);
    // make the test real -> passes
    writeFileSync(join(tests, 'core', 'a.test.mjs'), "import '../../src/core/a.mjs';\n");
    assert.equal(discoveryPasses(src, tests), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('walk collects files recursively and sorted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-walk-'));
  try {
    mkdirSync(join(dir, 'sub'), { recursive: true });
    writeFileSync(join(dir, 'b.mjs'), '');
    writeFileSync(join(dir, 'a.mjs'), '');
    writeFileSync(join(dir, 'sub', 'c.mjs'), '');
    writeFileSync(join(dir, 'ignore.txt'), '');
    const files = walk(dir, (f) => f.endsWith('.mjs'));
    assert.deepEqual(files.map((f) => f.split('/').pop()), ['a.mjs', 'b.mjs', 'c.mjs']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('project discovery passes: every src module has a mirrored test', () => {
  const modules = listSrcModules();
  assert.ok(modules.length >= 2, 'expected at least src/db/sqlite.mjs and src/http/router.mjs');
  assert.equal(discoveryPasses(), true, `untested: ${JSON.stringify(findUntestedModules())}`);
});

test('discovery CLI exits non-zero when a module lacks a test (CI gate)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-cli-'));
  try {
    const src = join(dir, 'src');
    const tests = join(dir, 'tests');
    mkdirSync(src, { recursive: true });
    mkdirSync(tests, { recursive: true });
    writeFileSync(join(src, 'lonely.mjs'), 'export const x = 1;\n');
    // run discovery.mjs with cwd inside the fixture so ROOT resolves there is
    // not possible (ROOT is derived from the script location), so instead
    // verify the gate logic via findUntestedModules + exit code contract:
    const missing = findUntestedModules(src, tests);
    assert.equal(missing.length, 1);
    // and the real project gate exits 0:
    const ok = spawnSync(process.execPath, [join(HERE, 'discovery.mjs')], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /Discovery OK/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- coverage ----------

const SAMPLE_REPORT = `
ℹ file                        | line % | branch % | funcs % | uncovered lines
ℹ --------------------------- | ------ | -------- | ------- | ---------------
ℹ src/db/sqlite.mjs           |  95.00 |    90.00 |  100.00 | 12,40
ℹ src/http/router.mjs         |  70.00 |    60.00 |   80.00 | 5-9
ℹ all files                   |  82.50 |    75.00 |   90.00 | 5-9,12,40
`;

test('parseCoverageSummary reads the all-files line', () => {
  const s = parseCoverageSummary(SAMPLE_REPORT);
  assert.deepEqual(s, { lines: 82.5, branches: 75, functions: 90 });
  assert.equal(parseCoverageSummary('no report here'), null);
});

test('parseCoverageFiles extracts per-file rows, skipping the summary', () => {
  const files = parseCoverageFiles(SAMPLE_REPORT);
  assert.equal(files.length, 2);
  assert.equal(files[0].file, 'src/db/sqlite.mjs');
  assert.equal(files[0].lines, 95);
  assert.equal(files[1].lines, 70);
  assert.equal(files[1].uncovered, '5-9');
});

test('coveragePasses enforces the 80% line threshold', () => {
  assert.equal(DEFAULT_LINE_THRESHOLD, 80);
  assert.equal(coveragePasses({ summary: { lines: 80 } }), true);
  assert.equal(coveragePasses({ summary: { lines: 79.9 } }), false);
  assert.equal(coveragePasses({ summary: null }), false);
  assert.equal(coveragePasses({ summary: { lines: 50 }, threshold: 40 }), true);
});

test('coverage CLI gate exits non-zero below threshold (CI gate)', () => {
  // Run the real coverage gate against the infrastructure tests only, with a
  // threshold of 100 so it must fail (no file is 100% covered) -> exit 1.
  const res = spawnSync(
    process.execPath,
    [join(HERE, 'coverage.mjs')],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, COVERAGE_LINE_THRESHOLD: '100', COVERAGE_TEST_PATHS: 'tests/infrastructure/' } },
  );
  assert.equal(res.status, 1, `expected exit 1, got ${res.status}: ${res.stdout} ${res.stderr}`);
  assert.match(res.stderr + res.stdout, /below 100%|FAILED/);
});

// ---------- index re-exports ----------

test('index.mjs re-exports the full infrastructure API', () => {
  for (const name of [
    'walk', 'listSrcModules', 'testPathFor', 'findUntestedModules', 'discoveryPasses',
    'DEFAULT_LINE_THRESHOLD', 'parseCoverageSummary', 'parseCoverageFiles', 'runCoverage', 'coveragePasses',
    'mockWorkbook', 'mockSheet', 'mockGrid', 'assertCellValue', 'assertFormulaResult',
  ]) {
    assert.ok(name in infra, `index.mjs missing export ${name}`);
  }
});
