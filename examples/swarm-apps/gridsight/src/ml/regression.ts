// Pure-logic regression (least squares). No browser APIs — runs in Node.js tests.
//
// Merge note (US01012): this module keeps BOTH sides of the merge.
//   * main: QR-based least squares with predictions, residuals and standard errors.
//   * US01012: the simple `slope`/`intercept`/`predict` surface plus the
//     `solveLinearSystem` helper used by the pure-logic tests.
//
// Spec: "linear and multiple regression (least squares)" in src/ml/ (design/gridsight-design.md §6).

import { solveLinearSystem as solveMatrixSystem, type Matrix, type Vector } from './matrix.ts';

export interface RegressionResult {
  /** Intercept followed by one coefficient per feature. */
  coefficients: Vector;
  rSquared: number;
  predictions: Vector;
  residuals: Vector;
  /** Standard errors for the intercept and feature coefficients. */
  standardErrors: Vector;
  /** Residual standard error, sqrt(SSE / residual degrees of freedom). */
  standardError: number;
  /** Slope of the single feature (linear regression only). */
  slope?: number;
  /** Intercept of the fitted line (linear regression only). */
  intercept?: number;
  /** Evaluate the fitted model for one row of features. */
  predict?: (inputs: number[]) => number;
}

function validateData(X: Matrix, y: Vector): void {
  if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length === 0) {
    throw new TypeError('multipleRegression: X and ys must have the same non-zero length');
  }
  if (!Array.isArray(y) || y.length !== X.length || y.some((value) => !Number.isFinite(value))) {
    throw new RangeError('multipleRegression: X and ys must have the same non-zero length');
  }
  const features = X[0].length;
  for (const row of X) {
    if (!Array.isArray(row) || row.length !== features) {
      throw new TypeError('multipleRegression: rows of X must have equal length');
    }
    if (row.some((value) => !Number.isFinite(value))) {
      throw new TypeError('multipleRegression: X must be a rectangular matrix of finite numbers');
    }
  }
  if (X.length <= features + 1) {
    throw new RangeError('regression needs more observations than fitted parameters');
  }
}

/** Fit an intercept and any number of features by QR least squares. */
export function multipleRegression(X: Matrix, y: Vector): RegressionResult {
  validateData(X, y);
  const design = X.map((row) => [1, ...row]);
  const n = design.length;
  const p = design[0].length;
  // Column-pivoted Householder QR keeps dependent trailing columns out of the
  // independent basis. This also gives deterministic minimum-norm behaviour
  // for the collinear examples accepted by the spreadsheet function.
  const work = design.map((row) => [...row]);
  const Q: Matrix = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => i === j ? 1 : 0));
  const pivots = Array.from({ length: p }, (_, i) => i);
  let rank = 0;
  let tolerance = 0;
  for (let k = 0; k < Math.min(n - 1, p); k++) {
    let pivot = k;
    let largest = -1;
    for (let j = k; j < p; j++) {
      let norm = 0;
      for (let i = k; i < n; i++) norm += work[i][j] ** 2;
      if (norm > largest) { largest = norm; pivot = j; }
    }
    if (k === 0) tolerance = Number.EPSILON * Math.max(n, p) * Math.sqrt(largest);
    if (largest <= tolerance * tolerance) break;
    if (pivot !== k) {
      for (const row of work) [row[k], row[pivot]] = [row[pivot], row[k]];
      [pivots[k], pivots[pivot]] = [pivots[pivot], pivots[k]];
    }
    let norm = 0;
    for (let i = k; i < n; i++) norm = Math.hypot(norm, work[i][k]);
    const alpha = work[k][k] >= 0 ? -norm : norm;
    const v = Array<number>(n).fill(0);
    for (let i = k; i < n; i++) v[i] = work[i][k];
    v[k] -= alpha;
    const vtv = v.reduce((sum, value) => sum + value * value, 0);
    for (let j = k; j < p; j++) {
      let dot = 0;
      for (let i = k; i < n; i++) dot += v[i] * work[i][j];
      for (let i = k; i < n; i++) work[i][j] -= 2 * dot / vtv * v[i];
    }
    for (let j = 0; j < n; j++) {
      let dot = 0;
      for (let i = k; i < n; i++) dot += Q[j][i] * v[i];
      for (let i = k; i < n; i++) Q[j][i] -= 2 * dot / vtv * v[i];
    }
    work[k][k] = alpha;
    for (let i = k + 1; i < n; i++) work[i][k] = 0;
    rank++;
  }
  if (rank === 0) throw new RangeError('X is rank deficient');
  const R = work;

  const qty = Array<number>(rank).fill(0);
  for (let i = 0; i < rank; i++) {
    for (let row = 0; row < n; row++) qty[i] += Q[row][i] * y[row];
  }
  const independent = Array<number>(rank).fill(0);
  for (let i = rank - 1; i >= 0; i--) {
    let value = qty[i];
    for (let j = i + 1; j < rank; j++) value -= R[i][j] * independent[j];
    independent[i] = value / R[i][i];
  }
  const coefficients = Array<number>(p).fill(0);
  for (let i = 0; i < rank; i++) coefficients[pivots[i]] = independent[i];

  const predictions = design.map((row) => row.reduce((sum, value, j) => sum + value * coefficients[j], 0));
  const residuals = y.map((value, i) => value - predictions[i]);
  const sse = residuals.reduce((sum, value) => sum + value * value, 0);
  const mean = y.reduce((sum, value) => sum + value, 0) / n;
  const sst = y.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  const rSquared = sst === 0 ? (sse <= tolerance * tolerance ? 1 : 0) : 1 - sse / sst;
  const degreesOfFreedom = n - p;
  const residualVariance = sse / degreesOfFreedom;
  const standardError = Math.sqrt(Math.max(0, residualVariance));

  // R^-1 has columns obtained by back-substituting each unit vector.
  const inverseR: Matrix = Array.from({ length: p }, () => Array<number>(p).fill(0));
  for (let column = 0; column < p; column++) {
    for (let i = p - 1; i >= 0; i--) {
      let value = i === column ? 1 : 0;
      for (let j = i + 1; j < p; j++) value -= R[i][j] * inverseR[j][column];
      inverseR[i][column] = value / R[i][i];
    }
  }
  const standardErrors = inverseR.map((row) =>
    standardError * Math.sqrt(row.reduce((sum, value) => sum + value * value, 0)));

  const predict = (inputs: number[]) =>
    coefficients.reduce((sum, b, j) => sum + b * (j === 0 ? 1 : inputs[j - 1]), 0);

  return { coefficients, rSquared, predictions, residuals, standardErrors, standardError, predict };
}

/** Fit y = intercept + slope*x. X may be a vector or a one-column matrix. */
export function linearRegression(X: Vector | Matrix, y: Vector): RegressionResult {
  if (!Array.isArray(X) || X.length === 0) {
    throw new TypeError('X must be a non-empty vector or one-column matrix');
  }
  const isMatrix = Array.isArray(X[0]);
  if (!isMatrix) {
    // Pure-logic guard rails for the vector form.
    if (!Array.isArray(y) || y.length !== X.length) {
      throw new Error('linearRegression: xs and ys must have the same length');
    }
    if (X.length < 2) {
      throw new Error('linearRegression: need at least 2 points');
    }
    const meanX = X.reduce((s, v) => s + v, 0) / X.length;
    const variance = X.reduce((s, v) => s + (v - meanX) ** 2, 0);
    if (variance === 0) {
      throw new Error('linearRegression: variance of x is zero');
    }
  }
  const matrix: Matrix = isMatrix
    ? X as Matrix
    : (X as Vector).map((value) => [value]);
  if (matrix[0].length !== 1) throw new RangeError('linearRegression expects exactly one feature');
  const result = multipleRegression(matrix, y);
  return {
    ...result,
    slope: result.coefficients[1],
    intercept: result.coefficients[0],
  };
}

/**
 * Solve a square linear system A x = b.
 * Re-exported from the pure-logic matrix helpers with a stable error message.
 */
export function solveLinearSystem(A: number[][], b: number[]): number[] {
  try {
    return solveMatrixSystem(A, b);
  } catch (error) {
    if (error instanceof RangeError) {
      throw new RangeError('solveLinearSystem: singular matrix');
    }
    throw error;
  }
}
