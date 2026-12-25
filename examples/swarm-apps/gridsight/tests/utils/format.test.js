// Tests for src/utils/format.ts (card US01012 — tests/ mirrors src/).
// Pure Node.js: no browser APIs, no DOM.

import test from 'node:test';
import assert from 'node:assert/strict';

import { formatNumber, formatDate, formatValue } from '../../src/utils/format.ts';

test('formatNumber renders plain numbers', () => {
  assert.equal(formatNumber(1234.5, '0'), '1235');
  assert.equal(formatNumber(1234.5, '0.00'), '1234.50');
  assert.equal(formatNumber(0.25, '0%'), '25%');
});

test('formatNumber renders thousands separators', () => {
  assert.equal(formatNumber(1234567, '#,##0'), '1,234,567');
});

test('formatNumber renders scientific notation', () => {
  assert.equal(formatNumber(12345, '0.00E+00'), '1.23E+04');
});

test('formatDate renders a date with a format code', () => {
  const date = new Date(Date.UTC(2024, 0, 15));
  const formatted = formatDate(date, 'yyyy-mm-dd');
  assert.ok(formatted.includes('2024'), `expected the year in ${formatted}`);
  assert.ok(formatted.includes('15'), `expected the day in ${formatted}`);
});

test('formatValue falls back to the string form for text', () => {
  assert.equal(formatValue('hello', '0'), 'hello');
});

test('formatValue formats numeric cells', () => {
  assert.equal(formatValue(42, '0'), '42');
});
