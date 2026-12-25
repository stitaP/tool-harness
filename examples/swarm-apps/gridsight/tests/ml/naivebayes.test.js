import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GaussianNB, gaussianNB } from '../../src/ml/naivebayes.ts';
import { mlNaiveBayes, naiveBayesSpill, registerMLFunctions } from '../../src/ml/functions.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

const TOLERANCE = 1e-4;
function close(actual, expected, tolerance = TOLERANCE) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

test('GaussianNB class has fit, predict, predict_proba methods and learned parameters', () => {
  const model = new GaussianNB();
  assert.equal(typeof model.fit, 'function');
  assert.equal(typeof model.predict, 'function');
  assert.equal(typeof model.predict_proba, 'function');

  const X = [[1, 2], [2, 3], [3, 4], [4, 5]];
  const y = [0, 0, 1, 1];
  model.fit(X, y);

  assert.deepEqual(model.class_priors_, [0.5, 0.5]);
  assert.equal(model.theta_.length, 2);
  assert.equal(model.var_.length, 2);
});

test('Binary classification: X=[[1],[2],[3],[4]], y=[0,0,1,1] predicts correctly', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];

  const model = new GaussianNB();
  model.fit(X, y);

  const predictions = model.predict(X);
  assert.deepEqual(predictions, [0, 0, 1, 1]);

  const probabilities = model.predict_proba(X);
  assert.equal(probabilities.length, 4);
  assert.equal(probabilities[0].length, 2);
});

test('gaussianNB function returns correct result structure', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];

  const result = gaussianNB(X, y);

  assert.equal(typeof result.predict, 'function');
  assert.equal(typeof result.predict_proba, 'function');
  assert.ok(Array.isArray(result.class_priors_));
  assert.ok(Array.isArray(result.theta_));
  assert.ok(Array.isArray(result.var_));

  const predictions = result.predict(X);
  assert.deepEqual(predictions, [0, 0, 1, 1]);
});

test('Iris dataset achieves accuracy > 0.9', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/iris.json', import.meta.url), 'utf8'));
  const X = fixture.features;
  const y = fixture.target;

  assert.equal(X.length, 150);
  assert.equal(X[0].length, 4);
  assert.equal(y.length, 150);

  // Deterministic 70/30 split (every third sample held out)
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

  const model = new GaussianNB();
  model.fit(trainX, trainY);

  const trainPredictions = model.predict(trainX);
  let trainCorrect = 0;
  for (let i = 0; i < trainY.length; i++) {
    if (trainPredictions[i] === trainY[i]) trainCorrect++;
  }
  const trainAccuracy = trainCorrect / trainY.length;
  assert.ok(trainAccuracy > 0.9, `train accuracy ${trainAccuracy}`);

  const testPredictions = model.predict(testX);
  let testCorrect = 0;
  for (let i = 0; i < testY.length; i++) {
    if (testPredictions[i] === testY[i]) testCorrect++;
  }
  const testAccuracy = testCorrect / testY.length;
  assert.ok(testAccuracy > 0.9, `test accuracy ${testAccuracy}`);
});

test('ML.NAIVEBAYES spills predictions, accuracy, and class probabilities in three rows', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];

  const spill = mlNaiveBayes(X, y);
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 4); // predictions (n_samples x 1)
  assert.equal(spill[1].length, 1); // [accuracy]
  assert.equal(spill[2].length, 4); // class probabilities (n_samples x n_classes)
  assert.equal(spill[2][0].length, 2); // 2 classes

  // Check predictions
  const predictions = spill[0].map((row) => row[0]);
  assert.deepEqual(predictions, [0, 0, 1, 1]);

  // Check accuracy
  assert.ok(spill[1][0] >= 0.9, `accuracy ${spill[1][0]}`);

  // Check probabilities sum to 1
  for (const probRow of spill[2]) {
    const sum = probRow.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-10, `probabilities sum to ${sum}`);
  }
});

test('naiveBayesSpill returns correct structure', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];

  const spill = naiveBayesSpill(X, y);
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 4);
  assert.equal(spill[1].length, 1);
  assert.equal(spill[2].length, 4);
  assert.equal(spill[2][0].length, 2);
});

test('ML.NAIVEBAYES is registered case-insensitively', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.naivebayes'));
  const implementation = registry.get('ML.NAIVEBAYES');

  // Valid input
  const result = implementation([[[1], [2], [3], [4]], [0, 0, 1, 1]], {});
  assert.equal(result.length, 3);
  assert.equal(result[0].length, 4);
});

test('ML.NAIVEBAYES validates wrong number of arguments', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  const implementation = registry.get('ML.NAIVEBAYES');

  // Wrong number of arguments
  assert.equal(implementation([[[1], [2], [3], [4]]], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2], [3], [4]], [0, 0, 1, 1], {}, {}], {}), '#VALUE!');
});

test('GaussianNB throws when predict called before fit', () => {
  const model = new GaussianNB();
  assert.throws(() => model.predict([[1]]), /not fitted/);
  assert.throws(() => model.predict_proba([[1]]), /not fitted/);
  assert.throws(() => model.class_priors_, /not fitted/);
});

test('gaussianNB throws on invalid inputs', () => {
  assert.throws(() => gaussianNB([], []), TypeError);
  assert.throws(() => gaussianNB([[1], [2]], [0]), RangeError);
  assert.throws(() => gaussianNB([[1, 2], [3]], [0, 1]), TypeError);
});

test('GaussianNB with custom priors', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];

  const model = new GaussianNB();
  model.fit(X, y, { priors: [0.25, 0.75] });

  assert.deepEqual(model.class_priors_, [0.25, 0.75]);
});

test('GaussianNB with var_smoothing', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];

  const model = new GaussianNB();
  model.fit(X, y, { varSmoothing: 1e-6 });

  // Should not throw and should still predict correctly
  const predictions = model.predict(X);
  assert.deepEqual(predictions, [0, 0, 1, 1]);
});