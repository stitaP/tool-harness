// Tests for src/ml/index.ts (card US01012 — tests/ mirrors src/).
// The barrel must expose the pure-logic ML API without any browser dependency.

import test from 'node:test';
import assert from 'node:assert/strict';

import * as ml from '../../src/ml/index.ts';

test('the ML barrel exports the documented pure-logic API', () => {
  for (const name of [
    'linearRegression',
    'multipleRegression',
    'solveLinearSystem',
    'logisticRegression',
    'kmeans',
    'forecast',
  ]) {
    assert.equal(typeof ml[name], 'function', `src/ml/index.ts must export ${name}`);
  }
});

test('the exported functions work together without a browser', () => {
  const { linearRegression, kmeans } = ml;
  const reg = linearRegression([1, 2, 3], [3, 5, 7]);
  assert.ok(Math.abs(reg.slope - 2) < 1e-9);
  const clusters = kmeans(
    [
      [0, 0],
      [0, 1],
      [9, 9],
      [9, 10],
    ],
    2,
    { rand: () => 0 },
  );
  assert.equal(clusters.centroids.length, 2);
});
