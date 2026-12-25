import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeInsights,
  coerceTable,
  pearson,
  correlationMatrix,
  silhouetteScore,
  detectSeasonality,
} from '../../src/ml/insights.mjs';

const TOL = 1e-6;
function close(actual, expected, tol = 1e-4) {
  assert.ok(Math.abs(actual - expected) <= tol, `${actual} != ${expected} (tol ${tol})`);
}

/** 100 rows x 5 numeric columns; col4 = 0.9-correlated with col0 + noise. */
function makeCorrelatedTable() {
  const rows = [];
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648 - 0.5;
  };
  for (let i = 0; i < 100; i++) {
    const c0 = i;
    const c4 = 0.9 * c0 + 0.1 * 50 * rand() * 2; // strong positive correlation ~0.9+
    rows.push({ col0: c0, col1: rand() * 10, col2: rand() * 10, col3: rand() * 10, col4: c4 });
  }
  return rows;
}

/** Two clear Gaussian blobs. */
function makeBlobs() {
  const rows = [];
  let seed = 3;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648 - 0.5;
  };
  for (let i = 0; i < 30; i++) rows.push([rand() * 0.5, rand() * 0.5]);
  for (let i = 0; i < 30; i++) rows.push([10 + rand() * 0.5, 10 + rand() * 0.5]);
  return rows;
}

test('computeInsights returns all five insight types for a numeric table', () => {
  const result = computeInsights(makeCorrelatedTable(), { targetColumn: 'col4' });
  for (const key of ['correlations', 'clusters', 'outliers', 'trends', 'seasonality']) {
    assert.ok(Array.isArray(result[key]), `missing ${key}`);
  }
  assert.ok(result.correlations.length > 0);
  assert.ok(result.clusters.length > 0);
  assert.ok(result.trends.length === 5);
});

test('correlations: known 0.9 correlation between col0 and col4 ranks first, sorted by |value| desc', () => {
  const result = computeInsights(makeCorrelatedTable(), { targetColumn: 'col4' });
  const top = result.correlations[0];
  assert.equal(top.column, 'col0');
  assert.ok(top.value > 0.85 && top.value <= 1, `expected ~0.9, got ${top.value}`);
  for (let i = 1; i < result.correlations.length; i++) {
    assert.ok(Math.abs(result.correlations[i - 1].value) >= Math.abs(result.correlations[i].value));
  }
  assert.equal(top.insightRef.type, 'cells');
  assert.equal(typeof top.insightRef.sheetName, 'string');
  assert.match(top.insightRef.range, /^[A-Z]+1:[A-Z]+\d+$/);
});

test('clusters: two clear Gaussian blobs -> k=2 with silhouette > 0.7 and centroids', () => {
  const result = computeInsights(makeBlobs(), { maxClusters: 4 });
  assert.equal(result.clusters.length, 1);
  const c = result.clusters[0];
  assert.equal(c.k, 2);
  assert.ok(c.silhouette > 0.7, `silhouette ${c.silhouette}`);
  assert.equal(c.centroids.length, 2);
  assert.equal(c.centroids[0].length, 2);
  assert.equal(c.assignments.length, 60);
  assert.equal(c.insightRef.type, 'chart');
  assert.equal(c.insightRef.chartId, 'kmeans-scatter');
});

test('outliers: rows with values 100x mean are flagged with method and severity', () => {
  const rows = [];
  for (let i = 0; i < 50; i++) rows.push({ a: 10 + (i % 3), b: 5 });
  rows.push({ a: 1000, b: 5 });   // row 50
  rows.push({ a: 2000, b: 5 });   // row 51
  const result = computeInsights(rows, { targetColumn: 'b', outlierThreshold: 3 });
  const flagged = result.outliers.filter((o) => o.column === 'a' && (o.rowIndex === 50 || o.rowIndex === 51));
  assert.ok(flagged.length >= 2, `expected rows 50,51 flagged, got ${JSON.stringify(result.outliers)}`);
  for (const o of flagged) {
    assert.ok(o.method === 'z-score' || o.method === 'IQR');
    assert.ok(o.severity > 0 && o.severity <= 1);
    assert.equal(o.insightRef.type, 'cells');
    assert.match(o.insightRef.range, /^A(51|52):A(51|52)$/);
  }
});

test('trends: column with slope 2.5 -> slope ~2.5, intercept and R^2 present', () => {
  const rows = [];
  for (let i = 0; i < 40; i++) rows.push({ x: i, y: 2.5 * i + 3 });
  const result = computeInsights(rows, { targetColumn: 'y' });
  const trend = result.trends.find((t) => t.column === 'y');
  close(trend.slope, 2.5, 1e-6);
  close(trend.intercept, 3, 1e-6);
  close(trend.rSquared, 1, 1e-6);
  assert.equal(trend.insightRef.type, 'chart');
  assert.equal(trend.insightRef.chartId, 'trend-line');
});

test('seasonality: sine wave with period 12 -> period 12, strength in 0..1', () => {
  const rows = [];
  for (let i = 0; i < 96; i++) rows.push({ t: i, v: Math.sin((2 * Math.PI * i) / 12) });
  const result = computeInsights(rows, { targetColumn: 'v' });
  assert.ok(result.seasonality.length >= 1);
  const s = result.seasonality[0];
  assert.equal(s.period, 12);
  assert.ok(s.strength >= 0 && s.strength <= 1, `strength ${s.strength}`);
  assert.equal(s.insightRef.type, 'chart');
  assert.equal(s.insightRef.chartId, 'seasonal-decomp');
});

test('non-numeric cells are coerced to NaN and their rows dropped without errors', () => {
  const rows = [
    { a: 1, b: 2 },
    { a: 'oops', b: 4 },
    { a: 3, b: null },
    { a: 5, b: 6 },
    { a: 7, b: 8 },
  ];
  const { columns, rows: clean } = coerceTable(rows);
  assert.deepEqual(columns, ['a', 'b']);
  assert.equal(clean.length, 3);
  const result = computeInsights(rows, { targetColumn: 'b' });
  assert.ok(Array.isArray(result.correlations));
});

test('2D number array input works the same as object rows', () => {
  const rows = [];
  for (let i = 0; i < 30; i++) rows.push([i, 2 * i]);
  const result = computeInsights(rows, { targetColumn: 'col1' });
  assert.equal(result.trends.find((t) => t.column === 'col1').slope, 2);
  assert.ok(result.correlations[0].value > 0.99);
});

test('pearson and correlationMatrix basics', () => {
  close(pearson([1, 2, 3], [2, 4, 6]), 1, TOL);
  close(pearson([1, 2, 3], [6, 4, 2]), -1, TOL);
  const m = correlationMatrix([[1, 2], [2, 4], [3, 6]]);
  close(m[0][1], 1, TOL);
  close(m[0][0], 1, TOL);
});

test('silhouetteScore: well-separated blobs score high', () => {
  const rows = [[0, 0], [0.1, 0], [10, 10], [10.1, 10]];
  const labels = [0, 0, 1, 1];
  const centroids = [[0.05, 0], [10.05, 10]];
  const s = silhouetteScore(rows, labels, centroids);
  assert.ok(s > 0.9, `silhouette ${s}`);
});

test('detectSeasonality finds period 12 in a sine wave', () => {
  const series = [];
  for (let i = 0; i < 96; i++) series.push(Math.sin((2 * Math.PI * i) / 12));
  const d = detectSeasonality(series);
  assert.equal(d.period, 12);
  assert.ok(d.strength > 0.5);
});

test('computeInsights validates input', () => {
  assert.throws(() => computeInsights([]), TypeError);
  assert.throws(() => computeInsights([{ a: 'x', b: 'y' }]), RangeError);
});
