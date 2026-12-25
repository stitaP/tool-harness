import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docPath = path.join(root, 'TEST-RESULTS.md');

const REQUIRED_HEADERS = [
  'Date',
  'Node Version',
  'Total Tests',
  'Pass/Fail Breakdown',
  'Skipped Tests',
  'Known Limitations',
];

test('TEST-RESULTS.md exists in the project root', () => {
  assert.ok(existsSync(docPath), 'TEST-RESULTS.md must exist in the project root');
});

test('TEST-RESULTS.md contains every required section header', () => {
  const doc = readFileSync(docPath, 'utf8');
  for (const header of REQUIRED_HEADERS) {
    assert.ok(
      doc.split('\n').includes(`## ${header}`),
      `missing required section header: ## ${header}`,
    );
  }
});

test('TEST-RESULTS.md records the date and the Node version', () => {
  const doc = readFileSync(docPath, 'utf8');
  assert.match(doc, /## Date[\s\S]*?\d{4}-\d{2}-\d{2}/, 'Date section must contain an ISO date');
  assert.match(doc, /## Node Version[\s\S]*?v\d+\.\d+\.\d+/, 'Node Version section must contain a version');
});

test('TEST-RESULTS.md reports a non-zero total test count and a pass/fail breakdown', () => {
  const doc = readFileSync(docPath, 'utf8');
  const total = doc.match(/## Total Tests[\s\S]*?(\d+)\s+tests/);
  assert.ok(total, 'Total Tests section must state the number of tests');
  assert.ok(Number(total[1]) > 0, 'total test count must be greater than zero');

  const breakdown = doc.match(/## Pass\/Fail Breakdown([\s\S]*?)## /);
  assert.ok(breakdown, 'Pass/Fail Breakdown section must be present');
  for (const suite of ['unit', 'integration', 'e2e']) {
    assert.match(
      breakdown[1],
      new RegExp(suite, 'i'),
      `Pass/Fail Breakdown must cover the ${suite} suite`,
    );
  }
  assert.match(breakdown[1], /\| *Passed *\|/i, 'breakdown must have a Passed column');
  assert.match(breakdown[1], /\| *Failed *\|/i, 'breakdown must have a Failed column');
  assert.match(breakdown[1], /\| *Skipped *\|/i, 'breakdown must have a Skipped column');
  assert.match(breakdown[1], /\| *\*\*Total\*\* *\|/i, 'breakdown must have a Total row');
});

test('TEST-RESULTS.md lists skipped tests with reasons', () => {
  const doc = readFileSync(docPath, 'utf8');
  const section = doc.match(/## Skipped Tests([\s\S]*?)## /);
  assert.ok(section, 'Skipped Tests section must be present');
  assert.match(section[1], /playwright/i, 'the skipped PWA test and its reason must be documented');
  assert.match(section[1], /not installed/i, 'the reason for skipping must be stated');
});

test('TEST-RESULTS.md links the owner sign-off for known limitations', () => {
  const doc = readFileSync(docPath, 'utf8');
  const section = doc.match(/## Known Limitations([\s\S]*)$/);
  assert.ok(section, 'Known Limitations section must be present');
  assert.match(
    section[1],
    /(https?:\/\/\S+|TODO_OWNER[^\n]*)/,
    'Known Limitations must contain an owner sign-off link or a TODO_OWNER placeholder',
  );
});
