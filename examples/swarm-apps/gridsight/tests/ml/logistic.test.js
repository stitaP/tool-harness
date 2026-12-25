import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { logisticRegression, predictProbabilities, sigmoid } from '../../src/ml/logistic.ts';
import { mlLogreg, logisticSpill, registerMLFunctions } from '../../src/ml/functions.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

const TOLERANCE = 1e-4;
function close(actual, expected, tolerance = TOLERANCE) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

test('sigmoid is stable and maps zero to one half', () => {
  close(sigmoid(0), 0.5, 1e-12);
  close(sigmoid(-1000), 0, 1e-12);
  close(sigmoid(1000), 1, 1e-12);
  assert.ok(sigmoid(2) > 0.8 && sigmoid(2) < 0.9);
});

test('simple separable data is classified perfectly', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const y = [0, 0, 0, 1, 1, 1];
  const result = logisticRegression(X, y);
  assert.equal(result.coefficients.length, 2);
  assert.equal(result.probabilities.length, 6);
  assert.equal(result.predictions.length, 6);
  close(result.accuracy, 1.0, 1e-9);
  assert.deepEqual(result.predictions, [0, 0, 0, 1, 1, 1]);
  assert.deepEqual(result.confusionMatrix, [[3, 0], [0, 3]]);
  assert.ok(result.logLoss >= 0 && result.logLoss < 0.2, `logLoss ${result.logLoss}`);
  assert.ok(result.iterations > 0 && result.iterations <= 1000);
});

test('standardization stores per-feature mean and standard deviation', () => {
  const X = [[1, 10], [2, 20], [3, 30], [10, 100], [11, 110], [12, 120]];
  const y = [0, 0, 0, 1, 1, 1];
  const result = logisticRegression(X, y);
  assert.equal(result.mean.length, 2);
  assert.equal(result.std.length, 2);
  close(result.mean[0], 6.5, 1e-9);
  close(result.mean[1], 65, 1e-9);
  close(result.std[0], Math.sqrt(125.5 / 6), 1e-9);
  close(result.std[1], Math.sqrt(12550 / 6), 1e-9);
  const raw = logisticRegression(X, y, { standardize: false });
  close(raw.mean[0], 0, 1e-12);
  close(raw.std[0], 1, 1e-12);
});

test('L2 regularization shrinks coefficients compared to an unregularized fit', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const y = [0, 0, 0, 1, 1, 1];
  const regularized = logisticRegression(X, y, { lambda: 1 });
  const plain = logisticRegression(X, y, { lambda: 0 });
  assert.ok(
    Math.abs(regularized.coefficients[1]) < Math.abs(plain.coefficients[1]),
    `${regularized.coefficients[1]} !< ${plain.coefficients[1]}`,
  );
});

test('early stopping respects maxIterations and tolerance', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const y = [0, 0, 0, 1, 1, 1];
  const capped = logisticRegression(X, y, { maxIterations: 3 });
  assert.equal(capped.iterations, 3);
  const loose = logisticRegression(X, y, { tolerance: 1e-1 });
  const strict = logisticRegression(X, y, { tolerance: 1e-8 });
  assert.ok(loose.iterations < strict.iterations, `${loose.iterations} !< ${strict.iterations}`);
});

test('invalid inputs are rejected', () => {
  assert.throws(() => logisticRegression([], []), TypeError);
  assert.throws(() => logisticRegression([[1], [2]], [0]), RangeError);
  assert.throws(() => logisticRegression([[1], [2]], [0, 2]), RangeError);
  assert.throws(() => logisticRegression([[1, 2], [3]], [0, 1]), TypeError);
});

test('UCI Breast Cancer Wisconsin reaches >0.9 test accuracy', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/breast-cancer.json', import.meta.url), 'utf8'));
  const X = fixture.features;
  const y = fixture.target;
  assert.equal(X.length, 569);
  assert.equal(X[0].length, 30);
  assert.equal(y.length, 569);

  // Deterministic 70/30 split (every third sample held out).
  const trainX = [];
  const trainY = [];
  const testX = [];
  const testY = [];
  X.forEach((row, index) => {
    if (index % 10 < 7) {
      trainX.push(row);
      trainY.push(y[index]);
    } else {
      testX.push(row);
      testY.push(y[index]);
    }
  });

  const model = logisticRegression(trainX, trainY);
  assert.ok(model.accuracy > 0.9, `train accuracy ${model.accuracy}`);
  assert.ok(model.iterations <= 1000);

  const probabilities = predictProbabilities(model, testX);
  const predictions = probabilities.map((value) => (value >= 0.5 ? 1 : 0));
  const correct = predictions.filter((value, index) => value === testY[index]).length;
  const accuracy = correct / testY.length;
  assert.ok(accuracy > 0.9, `test accuracy ${accuracy}`);
});

test('ML.LOGREG spills coefficients, metrics and predictions in three rows', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const y = [0, 0, 0, 1, 1, 1];
  const spill = mlLogreg(X, y);
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 2);
  assert.equal(spill[1].length, 2);
  assert.equal(spill[2].length, 6);
  const model = logisticRegression(X, y);
  close(spill[0][0], model.coefficients[0], 1e-9);
  close(spill[0][1], model.coefficients[1], 1e-9);
  close(spill[1][0], model.accuracy, 1e-9);
  close(spill[1][1], model.logLoss, 1e-9);
  spill[2].forEach((value, index) => close(value, model.predictions[index], 1e-9));
  const direct = logisticSpill(model);
  assert.equal(direct.length, 3);
  assert.equal(direct[2].length, 6);
});

test('ML.LOGREG is registered case-insensitively and validates input', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.logreg'));
  const implementation = registry.get('ML.LOGREG');
  const result = implementation([[[1], [2], [3], [10], [11], [12]], [0, 0, 0, 1, 1, 1]], {});
  assert.equal(result.length, 3);
  assert.equal(result[2].length, 6);
  assert.equal(implementation([[1], [2]], {}), '#VALUE!');
  assert.equal(mlLogreg([[1, 'bad'], [2, 3], [3, 4], [4, 5]], [1, 0, 1, 0]), '#VALUE!');
});

// --- pure-logic API (US01012) -------------------------------------------------
// Merge note (US01012): the checks below exercise the pure-logic surface of
// src/ml/logistic.ts (weights / converged / predict) in plain Node.js.

test('logisticRegression separates two well-separated classes', () => {
  const X = [
    [0],
    [1],
    [2],
    [3],
    [4],
    [5],
  ];
  const ys = [0, 0, 0, 1, 1, 1];
  const result = logisticRegression(X, ys, { learningRate: 0.5, maxIterations: 5000 });
  assert.equal(result.weights.length, 2);
  assert.ok(result.predict([0]) < 0.5, `predict(0) = ${result.predict([0])}`);
  assert.ok(result.predict([5]) > 0.5, `predict(5) = ${result.predict([5])}`);
  assert.ok(result.predict([0]) >= 0 && result.predict([0]) <= 1);
});

test('logisticRegression validates labels and shapes', () => {
  assert.throws(() => logisticRegression([], []), /same non-zero length/);
  assert.throws(() => logisticRegression([[1], [2]], [0, 1, 1]), /same non-zero length/);
  assert.throws(() => logisticRegression([[1], [2]], [0, 2]), /labels must be 0 or 1/);
  assert.throws(() => logisticRegression([[1, 2], [3]], [0, 1]), /equal length/);
});

test('logisticRegression reports convergence or the iteration cap', () => {
  const X = [[0], [1], [2], [3]];
  const ys = [0, 0, 1, 1];
  const capped = logisticRegression(X, ys, { maxIterations: 1 });
  assert.equal(capped.iterations, 1);
  assert.equal(capped.converged, false);
});
