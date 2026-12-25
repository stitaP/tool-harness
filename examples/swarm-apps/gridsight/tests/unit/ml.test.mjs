/**
 * Unit tests for ML algorithms (regression, k-means, forecast, insights, etc.)
 * Run with: node --test tests/unit/ml.test.mjs
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

// Import ML modules
import {
  coerceTable,
  pearson,
  correlationMatrix,
  zScoreOutliers,
  iqrOutliers,
  silhouetteScore,
  detectSeasonality,
  computeInsights,
} from '../../src/ml/insights.mjs';

import {
  linearRegression,
  multipleRegression,
  solveLinearSystem as solveRegressionSystem,
} from '../../src/ml/regression.ts';

import {
  kmeans,
} from '../../src/ml/kmeans.ts';

import {
  holtWinters,
  forecast,
  calculateMAPE,
} from '../../src/ml/forecast.ts';

import {
  matrixMultiply,
  transpose,
  qrDecomposition,
  solveLinearSystem as solveMatrixSystem,
  determinant,
} from '../../src/ml/matrix.ts';

import {
  mlRegress,
  mlKmeans,
  mlForecast,
  mlLogreg,
  mlTree,
  mlNaiveBayes,
  mlKnn,
  mlForest,
} from '../../src/ml/functions.ts';

describe('ML - Matrix Operations', () => {
  test('matrixMultiply multiplies two matrices', () => {
    const a = [[1, 2], [3, 4]];
    const b = [[5, 6], [7, 8]];
    const result = matrixMultiply(a, b);
    assert.deepEqual(result, [[19, 22], [43, 50]]);
  });

  test('matrixMultiply throws on dimension mismatch', () => {
    const a = [[1, 2, 3]];
    const b = [[4], [5]];
    assert.throws(() => matrixMultiply(a, b), RangeError);
  });

  test('transpose exchanges rows and columns', () => {
    const a = [[1, 2], [3, 4], [5, 6]];
    const result = transpose(a);
    assert.deepEqual(result, [[1, 3, 5], [2, 4, 6]]);
  });

  test('qrDecomposition returns Q and R', () => {
    const a = [[1, 2], [3, 4]];
    const { Q, R } = qrDecomposition(a);
    assert.ok(Array.isArray(Q));
    assert.ok(Array.isArray(R));
    assert.equal(Q.length, 2);
    assert.equal(R.length, 2);
  });

  test('solveLinearSystem solves square system', () => {
    const a = [[2, 1], [1, 3]];
    const b = [5, 5];
    const x = solveMatrixSystem(a, b);
    assert.ok(Array.isArray(x));
    assert.equal(x.length, 2);
    // Verify: 2*2 + 1*1 = 5, 1*2 + 3*1 = 5
    assert.equal(Math.round(x[0] * 2 + x[1] * 1), 5);
    assert.equal(Math.round(x[0] * 1 + x[1] * 3), 5);
  });

  test('solveLinearSystem throws on singular matrix', () => {
    const a = [[1, 2], [2, 4]];
    const b = [3, 6];
    assert.throws(() => solveMatrixSystem(a, b), RangeError);
  });

  test('determinant computes square matrix determinant', () => {
    const a = [[1, 2], [3, 4]];
    const det = determinant(a);
    assert.ok(Math.abs(det - (-2)) < 1e-10); // 1*4 - 2*3 = -2 (with floating point tolerance)
  });
});

describe('ML - Linear Regression', () => {
  test('linearRegression fits simple line', () => {
    const X = [1, 2, 3, 4, 5];
    const y = [2, 4, 6, 8, 10]; // y = 2x
    const result = linearRegression(X, y);
    assert.ok(Math.abs(result.slope - 2) < 0.01);
    assert.ok(Math.abs(result.intercept - 0) < 0.01);
    assert.ok(result.rSquared > 0.99);
  });

  test('linearRegression fits line with intercept', () => {
    const X = [1, 2, 3, 4, 5];
    const y = [3, 5, 7, 9, 11]; // y = 2x + 1
    const result = linearRegression(X, y);
    assert.ok(Math.abs(result.slope - 2) < 0.01);
    assert.ok(Math.abs(result.intercept - 1) < 0.01);
    assert.ok(result.rSquared > 0.99);
  });

  test('linearRegression throws on mismatched lengths', () => {
    const X = [1, 2, 3];
    const y = [1, 2];
    assert.throws(() => linearRegression(X, y), Error);
  });

  test('linearRegression throws on zero variance', () => {
    const X = [1, 1, 1];
    const y = [1, 2, 3];
    assert.throws(() => linearRegression(X, y), Error);
  });

  test('multipleRegression fits multiple features', () => {
    const X = [[1, 2], [2, 3], [3, 4], [4, 5]];
    const y = [5, 8, 11, 14]; // y = 1*x1 + 2*x2
    const result = multipleRegression(X, y);
    assert.ok(Math.abs(result.coefficients[1] - 1) < 0.1);
    assert.ok(Math.abs(result.coefficients[2] - 2) < 0.1);
    assert.ok(result.rSquared > 0.99);
  });

  test('multipleRegression returns predictions and residuals', () => {
    const X = [[1], [2], [3]];
    const y = [2, 4, 6];
    const result = multipleRegression(X, y);
    assert.ok(Array.isArray(result.predictions));
    assert.equal(result.predictions.length, 3);
    assert.ok(Array.isArray(result.residuals));
    assert.equal(result.residuals.length, 3);
  });
});

describe('ML - K-Means Clustering', () => {
  test('kmeans clusters simple 2D data', () => {
    const X = [
      [1, 1], [1, 2], [2, 1], [2, 2],  // cluster 1
      [10, 10], [10, 11], [11, 10], [11, 11]  // cluster 2
    ];
    const result = kmeans(X, 2, { randomSeed: 42 });
    assert.equal(result.centroids.length, 2);
    assert.equal(result.labels.length, 8);
    assert.equal(result.assignments.length, 8);
    assert.ok(result.inertia >= 0);
    assert.ok(result.iterations > 0);
  });

  test('kmeans with computeSilhouette returns score', () => {
    const X = [
      [1, 1], [1, 2], [2, 1], [2, 2],
      [10, 10], [10, 11], [11, 10], [11, 11]
    ];
    const result = kmeans(X, 2, { randomSeed: 42, computeSilhouette: true });
    assert.ok(typeof result.silhouetteScore === 'number');
    assert.ok(result.silhouetteScore >= -1 && result.silhouetteScore <= 1);
  });

  test('kmeans throws on invalid k', () => {
    const X = [[1, 1], [2, 2]];
    assert.throws(() => kmeans(X, 0), RangeError);
    assert.throws(() => kmeans(X, 3), RangeError);
    assert.throws(() => kmeans(X, -1), RangeError);
  });

  test('kmeans throws on empty data', () => {
    assert.throws(() => kmeans([], 1), TypeError);
  });

  test('kmeans throws on non-rectangular data', () => {
    const X = [[1, 2], [3]];
    assert.throws(() => kmeans(X, 1), TypeError);
  });

  test('kmeans with custom rand function', () => {
    const X = [[1, 1], [2, 2], [10, 10], [11, 11]];
    let callCount = 0;
    const rand = () => { callCount++; return 0.5; };
    const result = kmeans(X, 2, { rand });
    assert.ok(callCount > 0);
    assert.equal(result.centroids.length, 2);
  });
});

describe('ML - Holt-Winters Forecasting', () => {
  test('holtWinters forecasts with additive seasonality', () => {
    // Simple seasonal series: 2 full cycles of period 4
    const series = [10, 20, 15, 25, 12, 22, 17, 27];
    const result = holtWinters(series, 4, 4, { seasonalityType: 'additive', alpha: 0.3, beta: 0.1, gamma: 0.1 });
    assert.ok(Array.isArray(result.forecast));
    assert.equal(result.forecast.length, 4);
    assert.ok(Array.isArray(result.fitted));
    assert.equal(result.fitted.length, 8);
    assert.ok(typeof result.mse === 'number');
    assert.ok(result.mse >= 0);
  });

  test('holtWinters forecasts with multiplicative seasonality', () => {
    const series = [10, 20, 15, 25, 12, 22, 17, 27];
    const result = holtWinters(series, 4, 4, { seasonalityType: 'multiplicative', alpha: 0.3, beta: 0.1, gamma: 0.1 });
    assert.ok(Array.isArray(result.forecast));
    assert.equal(result.forecast.length, 4);
    assert.ok(typeof result.mse === 'number');
  });

  test('holtWinters with optimize finds parameters', () => {
    const series = [10, 20, 15, 25, 12, 22, 17, 27];
    const result = holtWinters(series, 4, 4, { optimize: true });
    assert.ok(typeof result.params.alpha === 'number');
    assert.ok(typeof result.params.beta === 'number');
    assert.ok(typeof result.params.gamma === 'number');
  });

  test('holtWinters throws on insufficient data', () => {
    const series = [10, 20];
    assert.throws(() => holtWinters(series, 4, 4), RangeError);
  });

  test('holtWinters throws on invalid seasonalPeriods', () => {
    const series = [10, 20, 30, 40];
    assert.throws(() => holtWinters(series, 4, 1), RangeError);
  });

  test('forecast helper returns fitted and forecast', () => {
    const series = [10, 20, 15, 25, 12, 22, 17, 27];
    const result = forecast(series, 4, { seasonLength: 4, alpha: 0.5, beta: 0.3, gamma: 0.3 });
    assert.ok(Array.isArray(result.fitted));
    assert.equal(result.fitted.length, 8);
    assert.ok(Array.isArray(result.forecast));
    assert.equal(result.forecast.length, 4);
    assert.equal(result.alpha, 0.5);
    assert.equal(result.beta, 0.3);
    assert.equal(result.gamma, 0.3);
  });

  test('calculateMAPE computes percentage error', () => {
    const actual = [10, 20, 30];
    const predicted = [11, 19, 33];
    const mape = calculateMAPE(actual, predicted);
    assert.ok(typeof mape === 'number');
    assert.ok(mape >= 0);
  });

  test('calculateMAPE throws on length mismatch', () => {
    assert.throws(() => calculateMAPE([1, 2], [1]), RangeError);
  });
});

describe('ML - Insights Engine', () => {
  test('coerceTable converts object array to numeric', () => {
    const data = [
      { a: 1, b: 2 },
      { a: 3, b: 4 },
      { a: 5, b: 6 },
    ];
    const result = coerceTable(data);
    assert.deepEqual(result.columns, ['a', 'b']);
    assert.deepEqual(result.rows, [[1, 2], [3, 4], [5, 6]]);
  });

  test('coerceTable converts 2D array', () => {
    const data = [[1, 2], [3, 4], [5, 6]];
    const result = coerceTable(data);
    assert.deepEqual(result.columns, ['col0', 'col1']);
    assert.deepEqual(result.rows, [[1, 2], [3, 4], [5, 6]]);
  });

  test('coerceTable drops rows with NaN', () => {
    const data = [
      { a: 1, b: 2 },
      { a: 3, b: 'invalid' },
      { a: 5, b: 6 },
    ];
    const result = coerceTable(data);
    assert.equal(result.rows.length, 2);
    assert.deepEqual(result.rows, [[1, 2], [5, 6]]);
  });

  test('coerceTable throws on empty data', () => {
    assert.throws(() => coerceTable([]), TypeError);
  });

  test('pearson computes correlation', () => {
    const x = [1, 2, 3, 4, 5];
    const y = [2, 4, 6, 8, 10];
    const r = pearson(x, y);
    assert.ok(Math.abs(r - 1) < 0.001);
  });

  test('pearson returns NaN for constant series', () => {
    const x = [1, 1, 1];
    const y = [2, 2, 2];
    const r = pearson(x, y);
    assert.ok(Number.isNaN(r));
  });

  test('correlationMatrix computes full matrix', () => {
    const rows = [
      [1, 2, 3],
      [2, 4, 6],
      [3, 6, 9],
    ];
    const matrix = correlationMatrix(rows);
    assert.equal(matrix.length, 3);
    assert.equal(matrix[0].length, 3);
    // Perfect correlation
    assert.ok(Math.abs(matrix[0][1] - 1) < 0.001);
    assert.ok(Math.abs(matrix[0][2] - 1) < 0.001);
  });

  test('zScoreOutliers detects outliers', () => {
    // Use more data points so the outlier stands out
    const rows = [
      [1, 10],
      [2, 20],
      [3, 30],
      [4, 40],
      [5, 50],
      [1000, 60],  // extreme outlier in first column
    ];
    const columns = ['a', 'b'];
    const outliers = zScoreOutliers(rows, columns, 2);
    assert.ok(outliers.length > 0);
    const outlier = outliers.find(o => o.column === 'a' && o.rowIndex === 5);
    assert.ok(outlier);
    assert.ok(Math.abs(outlier.z) > 2);
  });

  test('iqrOutliers detects outliers', () => {
    const rows = [
      [1], [2], [3], [4], [5], [6], [7], [8], [9], [100]
    ];
    const columns = ['a'];
    const outliers = iqrOutliers(rows, columns);
    assert.ok(outliers.length > 0);
    const outlier = outliers.find(o => o.rowIndex === 9);
    assert.ok(outlier);
  });

  test('silhouetteScore computes score', () => {
    const rows = [
      [1, 1], [1, 2], [2, 1], [2, 2],
      [10, 10], [10, 11], [11, 10], [11, 11]
    ];
    const labels = [0, 0, 0, 0, 1, 1, 1, 1];
    const centroids = [[1.5, 1.5], [10.5, 10.5]];
    const score = silhouetteScore(rows, labels, centroids);
    assert.ok(typeof score === 'number');
    assert.ok(score >= -1 && score <= 1);
  });

  test('detectSeasonality finds period', () => {
    // Series with period 4
    const series = [10, 20, 15, 25, 10, 20, 15, 25, 10, 20, 15, 25];
    const result = detectSeasonality(series, 6);
    assert.ok(result.period > 0);
    assert.ok(result.strength >= 0 && result.strength <= 1);
  });

  test('computeInsights returns all insight types', () => {
    const data = [
      { x: 1, y: 2, z: 3 },
      { x: 2, y: 4, z: 6 },
      { x: 3, y: 6, z: 9 },
      { x: 4, y: 8, z: 12 },
      { x: 5, y: 10, z: 15 },
      { x: 6, y: 12, z: 18 },
      { x: 7, y: 14, z: 21 },
      { x: 8, y: 16, z: 24 },
    ];
    const result = computeInsights(data, { targetColumn: 'z', maxClusters: 3 });
    assert.ok(Array.isArray(result.correlations));
    assert.ok(Array.isArray(result.clusters));
    assert.ok(Array.isArray(result.outliers));
    assert.ok(Array.isArray(result.trends));
    assert.ok(Array.isArray(result.seasonality));
  });
});

describe('ML - Spreadsheet Functions', () => {
  test('mlRegress returns spill array', () => {
    const X = [[1], [2], [3], [4], [5]];
    const y = [[2], [4], [6], [8], [10]];
    const result = mlRegress(X, y);
    assert.ok(Array.isArray(result));
    assert.equal(result.length, 3); // coefficients, stats, predictions
    assert.ok(Array.isArray(result[0]));
    assert.ok(Array.isArray(result[1]));
    assert.ok(Array.isArray(result[2]));
  });

  test('mlRegress returns error on invalid input', () => {
    const result = mlRegress('invalid', [[1]]);
    assert.equal(result, '#VALUE!');
  });

  test('mlKmeans returns spill array', () => {
    const X = [[1, 1], [1, 2], [10, 10], [10, 11]];
    const result = mlKmeans(X, 2);
    assert.ok(Array.isArray(result));
    assert.equal(result.length, 3); // labels, centroids, [inertia, silhouette?]
  });

  test('mlKmeans returns error on invalid k', () => {
    const X = [[1, 1], [2, 2]];
    const result = mlKmeans(X, 0);
    assert.equal(result, '#VALUE!');
  });

  test('mlForecast returns spill array', () => {
    const series = [10, 20, 15, 25, 12, 22, 17, 27];
    const result = mlForecast(series, 4, 4);
    assert.ok(Array.isArray(result));
    assert.equal(result.length, 3); // forecast, fitted, [mse, alpha, beta, gamma]
  });

  test('mlForecast returns error on invalid input', () => {
    const result = mlForecast('invalid', 4, 4);
    assert.equal(result, '#VALUE!');
  });
});

describe('ML - Solve Linear System (exported from index)', () => {
  test('solveLinearSystem from index works', async () => {
    const { solveLinearSystem } = await import('../../src/ml/index.ts');
    const a = [[2, 1], [1, 3]];
    const b = [5, 5];
    const x = solveLinearSystem(a, b);
    assert.ok(Array.isArray(x));
    assert.equal(x.length, 2);
  });
});