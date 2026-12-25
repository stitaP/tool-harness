// Analyze on a real sheet: a label column (Month) is left out instead of failing, and an outlier names the sheet row it is in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coerceTable, computeInsights } from '../../src/ml/insights.mjs';

const table = [['Month', 'Sales', 'Visitors']];
for (let i = 0; i < 12; i++) table.push([`M${i + 1}`, String(100 + i * 3 + (i === 6 ? 400 : 0)), String(1000 + i * 20)]);

test('coerceTable leaves out a column that has no numbers and keeps the others', () => {
  const { columns, rows, sourceIndex, sourceRow } = coerceTable(table);
  assert.deepEqual(columns, ['col1', 'col2']);
  assert.deepEqual(sourceIndex, [1, 2]);
  assert.equal(rows.length, 12);
  assert.equal(sourceRow[0], 1, 'the header row is not data');
});

test('computeInsights works on a table with a label column and points outliers at the right column', () => {
  const insights = computeInsights(table, { sheetName: 'Sheet1' });
  const spike = insights.outliers.find((o) => o.value === 518);
  assert.ok(spike, JSON.stringify(insights.outliers));
  assert.equal(spike.insightRef.range, 'B8:B8');
});
