// src/api/analyze.mjs: POST /api/analyze on a sheet with a label column, and POST /api/ml/evaluate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleAnalyze, handleMlEvaluate } from '../../src/api/analyze.mjs';

const table = [['Month', 'Sales', 'Visitors']];
for (let i = 0; i < 12; i++) table.push([`M${i + 1}`, String(100 + i * 3 + (i === 6 ? 400 : 0)), String(1000 + i * 20)]);
const call = async (handler, body) => { let out; await handler({ body }, { status() { return this; }, json(o) { out = o; } }); return out; };

test('POST /api/analyze: an outlier names its sheet row (header in row 1)', async () => {
  const out = await call(handleAnalyze, { table });
  assert.equal(out.status, 'ok', out.message);
  const spike = out.insights.outliers.find((o) => o.value === 518);
  assert.equal(spike.rowIndex + 1, 8, 'M7 is in sheet row 8');
  assert.equal(spike.insightRef.range, 'B8:B8');
});

test('POST /api/ml/evaluate: ML.FORECAST with a season length returns the next value', async () => {
  const series = [['Sales'], ...Array.from({ length: 24 }, (_, i) => [String(100 + (i % 12) * 5 + i)])];
  const out = await call(handleMlEvaluate, { formula: '=ML.FORECAST(A2:A25,1,12)', table: series });
  assert.equal(out.status, 'ok', out.message);
  assert.ok(Number.isFinite(Number(out.display)));
});
