import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matrixMultiply,
  transpose,
  qrDecomposition,
  solveLinearSystem,
  determinant,
} from '../../src/ml/matrix.ts';
import {
  linearRegression,
  multipleRegression,
  solveLinearSystem as solveRegressionSystem,
} from '../../src/ml/regression.ts';
import { mlRegress, regressionSpill, registerMLFunctions } from '../../src/ml/functions.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

const TOLERANCE = 1e-4;
function close(actual, expected, tolerance = TOLERANCE) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}
function closeVector(actual, expected, tolerance = TOLERANCE) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) => close(value, expected[index], tolerance));
}

const anscombeX = [10, 8, 13, 9, 11, 14, 6, 4, 12, 7, 5];
const anscombeY = [8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.82, 5.68];

test('matrix operations multiply, transpose and solve a QR system', () => {
  assert.deepEqual(matrixMultiply([[1, 2], [3, 4]], [[2, 0], [1, 2]]), [[4, 4], [10, 8]]);
  assert.deepEqual(transpose([[1, 2, 3], [4, 5, 6]]), [[1, 4], [2, 5], [3, 6]]);
  closeVector(solveLinearSystem([[3, 2], [1, 2]], [5, 5]), [0, 2.5]);
  close(determinant([[3, 2], [1, 2]]), 4);
  close(determinant([[2, 0, 0], [0, 3, 0], [0, 0, 4]]), 24);
});

test('Householder QR reconstructs a rectangular matrix and has orthogonal Q', () => {
  const A = [[12, -51, 4], [6, 167, -68], [-4, 24, -41], [2, 1, 3]];
  const { Q, R } = qrDecomposition(A);
  const reconstructed = matrixMultiply(Q, R);
  reconstructed.forEach((row, i) => closeVector(row, A[i], 1e-9));
  const identity = matrixMultiply(transpose(Q), Q);
  identity.forEach((row, i) => row.forEach((value, j) => close(value, i === j ? 1 : 0, 1e-9)));
  for (let i = 1; i < R.length; i++) for (let j = 0; j < Math.min(i, R[0].length); j++) close(R[i][j], 0, 1e-9);
});

test('Anscombe quartet dataset 1 has the known slope, intercept and R squared', () => {
  const result = linearRegression(anscombeX, anscombeY);
  close(result.coefficients[0], 3.0001);
  close(result.coefficients[1], 0.5001);
  close(result.rSquared, 0.6665);
  assert.equal(result.predictions.length, anscombeX.length);
  assert.equal(result.residuals.length, anscombeX.length);
  assert.equal(result.standardErrors.length, 2);
  close(result.residuals.reduce((sum, value) => sum + value, 0), 0, 1e-8);
});

test('perfect linear data has zero intercept, slope two and R squared one', () => {
  const result = linearRegression([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]);
  closeVector(result.coefficients, [0, 2], 1e-9);
  close(result.rSquared, 1, 1e-9);
  closeVector(result.predictions, [2, 4, 6, 8, 10], 1e-9);
  closeVector(result.residuals, [0, 0, 0, 0, 0], 1e-9);
});

test('multiple regression fits the specified collinear two-feature dataset', () => {
  const result = multipleRegression([[1, 2], [2, 3], [3, 4], [4, 5]], [3, 5, 7, 9]);
  closeVector(result.coefficients.slice(1), [1, 1], 1e-9);
  close(result.coefficients[0], 0, 1e-9);
  close(result.rSquared, 1, 1e-9);
  closeVector(result.predictions, [3, 5, 7, 9], 1e-9);
});

test('ML.REGRESS returns coefficients, metrics and predictions in three rows', () => {
  const result = mlRegress(anscombeX, anscombeY);
  assert.equal(result.length, 3);
  closeVector(result[0], [3.0001, 0.5001]);
  close(result[1][0], 0.6665);
  assert.equal(result[1].length, 2);
  closeVector(result[2], linearRegression(anscombeX, anscombeY).predictions);
  closeVector(regressionSpill(linearRegression([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]))[2], [2, 4, 6, 8, 10], 1e-9);
});

test('ML.REGRESS is registered case-insensitively and validates input', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.regress'));
  const implementation = registry.get('ML.REGRESS');
  const result = implementation([anscombeX, anscombeY], {});
  assert.equal(result.length, 3);
  assert.equal(mlRegress([[1, 'bad'], [2, 3], [3, 4], [4, 5]], [1, 2, 3, 4]), '#VALUE!');
  assert.equal(implementation([anscombeX], {}), '#VALUE!');
});

// --- pure-logic API (US01012) -------------------------------------------------
// Merge note (US01012): the checks below exercise the pure-logic surface of
// src/ml/regression.ts (slope/intercept/predict and the module-local
// solveLinearSystem wrapper) in plain Node.js — no browser APIs, no DOM.

test('linearRegression fits y = 2 + 3x exactly', () => {
  const xs = [1, 2, 3, 4, 5];
  const ys = xs.map((x) => 2 + 3 * x);
  const result = linearRegression(xs, ys);
  assert.ok(Math.abs(result.slope - 3) < 1e-9, `slope was ${result.slope}`);
  assert.ok(Math.abs(result.intercept - 2) < 1e-9, `intercept was ${result.intercept}`);
  assert.ok(Math.abs(result.rSquared - 1) < 1e-9, `rSquared was ${result.rSquared}`);
  assert.ok(Math.abs(result.predict([10]) - 32) < 1e-9);
});

test('linearRegression rejects mismatched or degenerate input', () => {
  assert.throws(() => linearRegression([1, 2], [1]), /same length/);
  assert.throws(() => linearRegression([1], [1]), /at least 2 points/);
  assert.throws(() => linearRegression([2, 2, 2], [1, 2, 3]), /variance of x is zero/);
});

test('multipleRegression recovers known coefficients', () => {
  const X = [
    [1, 2],
    [2, 1],
    [3, 4],
    [4, 3],
  ];
  const ys = X.map(([a, b]) => 5 + 2 * a - 3 * b);
  const result = multipleRegression(X, ys);
  assert.ok(Math.abs(result.coefficients[0] - 5) < 1e-8, `b0 ${result.coefficients[0]}`);
  assert.ok(Math.abs(result.coefficients[1] - 2) < 1e-8, `b1 ${result.coefficients[1]}`);
  assert.ok(Math.abs(result.coefficients[2] + 3) < 1e-8, `b2 ${result.coefficients[2]}`);
  assert.ok(Math.abs(result.rSquared - 1) < 1e-8);
  assert.ok(Math.abs(result.predict([1, 2]) - 1) < 1e-8);
});

test('multipleRegression validates its input shape', () => {
  assert.throws(() => multipleRegression([], []), /same non-zero length/);
  assert.throws(() => multipleRegression([[1, 2]], [1, 2]), /same non-zero length/);
  assert.throws(() => multipleRegression([[1, 2], [3]], [1, 2]), /equal length/);
});

test('the regression module exposes its own solveLinearSystem wrapper', () => {
  const x = solveRegressionSystem(
    [
      [2, 1],
      [1, 3],
    ],
    [5, 10],
  );
  assert.ok(Math.abs(x[0] - 1) < 1e-9, `x0 ${x[0]}`);
  assert.ok(Math.abs(x[1] - 3) < 1e-9, `x1 ${x[1]}`);
  assert.throws(
    () =>
      solveRegressionSystem(
        [
          [1, 2],
          [2, 4],
        ],
        [1, 2],
      ),
    /singular matrix/,
  );
});
