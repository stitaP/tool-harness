import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateReport } from '../validate-report.mjs';
import { parseSpecOutput } from '../generate-report.mjs';

const validReport = {
  totalTests: 2,
  passed: 1,
  failed: 1,
  failures: [{ file: 'tests/example.test.mjs', testName: 'fails', error: 'AssertionError: no' }],
  files: [{ file: 'tests/example.test.mjs', totalTests: 2, passed: 1, failed: 1 }],
};

test('validator accepts consistent counts and complete file coverage', () => {
  assert.deepEqual(validateReport(validReport, ['tests/example.test.mjs']), []);
});

test('validator rejects malformed reports and inconsistent counts', () => {
  assert.ok(validateReport(null).length > 0);
  assert.ok(validateReport({}).length > 0);
  assert.ok(validateReport({ ...validReport, totalTests: 3 }).some((error) => error.includes('totalTests')));
  assert.ok(validateReport({ ...validReport, failures: [] }).some((error) => error.includes('failures length')));
  assert.ok(validateReport(validReport, ['tests/example.test.mjs', 'tests/missing.test.mjs'])
    .some((error) => error.includes('missing test file')));
  assert.ok(validateReport({ ...validReport, failures: [{ file: '', testName: '', error: '' }] })
    .some((error) => error.includes('non-empty string')));
});

test('validator CLI exits zero for valid JSON and non-zero for malformed JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gridsight-report-'));
  const validPath = join(dir, 'valid.json');
  const malformedPath = join(dir, 'malformed.json');
  writeFileSync(validPath, JSON.stringify(validReport));
  writeFileSync(malformedPath, '{ definitely not JSON');
  const valid = spawnSync(process.execPath, ['validate-report.mjs', validPath], {
    cwd: process.cwd(), encoding: 'utf8',
    // Supply the real report's complete file list through a temporary project-independent fixture below.
  });
  // The fixture above intentionally lacks the project's files, so test the CLI using the real baseline.
  const baseline = spawnSync(process.execPath, ['validate-report.mjs', 'test-report.json'], { encoding: 'utf8' });
  assert.equal(baseline.status, 0, baseline.stderr);
  const malformed = spawnSync(process.execPath, ['validate-report.mjs', malformedPath], { encoding: 'utf8' });
  assert.notEqual(malformed.status, 0);
  assert.match(malformed.stderr, /Invalid test report/);
  assert.notEqual(valid.status, 0, 'incomplete file coverage must fail');
});

test('spec parser records per-file counts and failure diagnostics', () => {
  const output = [
    '▶ tests/example.test.mjs',
    '  ✔ passes (1.0ms)',
    '  ✖ fails (2.0ms)',
    '    AssertionError: expected true',
    '      at TestContext.<anonymous> (tests/example.test.mjs:2:1)',
  ].join('\n');
  const report = parseSpecOutput(output, ['tests/example.test.mjs']);
  assert.equal(report.totalTests, 2);
  assert.equal(report.passed, 1);
  assert.equal(report.failed, 1);
  assert.deepEqual(report.files, validReport.files);
  assert.equal(report.failures[0].file, 'tests/example.test.mjs');
  assert.equal(report.failures[0].testName, 'fails');
  assert.match(report.failures[0].error, /AssertionError: expected true/);
});
