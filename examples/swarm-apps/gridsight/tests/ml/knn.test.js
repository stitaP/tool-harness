import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KNN, knn, knnDistance, detectKNNTask, rSquared } from '../../src/ml/knn.ts';
import { mlKnn, knnSpill, registerMLFunctions } from '../../src/ml/functions.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

const iris = JSON.parse(readFileSync(new URL('./fixtures/iris.json', import.meta.url), 'utf8'));

test('KNN class exposes fit and predict methods', () => {
  const model = new KNN();
  assert.equal(typeof model.fit, 'function');
  assert.equal(typeof model.predict, 'function');

  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];
  model.fit(X, y);
  assert.deepEqual(model.predict(X), [0, 0, 1, 1]);
});

test('fit returns an object with a predict function', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];
  const fitted = new KNN().fit(X, y);
  assert.equal(typeof fitted.predict, 'function');
  assert.deepEqual(fitted.predict(X), [0, 0, 1, 1]);
});

test('Binary classification: X=[[1],[2],[3],[4]], y=[0,0,1,1] predicts correctly for every method', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];

  const methods = [
    { k: 1 },
    { k: 3, weights: 'uniform' },
    { k: 3, weights: 'distance' },
    { k: 3, metric: 'manhattan' },
    { k: 3, tieBreak: 'nearest' },
    { k: 3, tieBreak: 'random' },
  ];

  for (const options of methods) {
    const model = new KNN();
    model.fit(X, y, options);
    assert.deepEqual(model.predict(X), [0, 0, 1, 1], `failed for ${JSON.stringify(options)}`);
  }
});

test('Iris dataset accuracy > 0.95 with k=3', () => {
  const X = iris.features;
  const y = iris.target;
  assert.equal(X.length, 150);
  assert.equal(X[0].length, 4);
  assert.equal(y.length, 150);

  // Deterministic 70/30 split (every tenth sample held out).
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

  const model = new KNN();
  model.fit(trainX, trainY, { k: 3 });

  const trainPredictions = model.predict(trainX);
  let trainCorrect = 0;
  for (let i = 0; i < trainY.length; i++) {
    if (trainPredictions[i] === trainY[i]) trainCorrect++;
  }
  const trainAccuracy = trainCorrect / trainY.length;
  assert.ok(trainAccuracy > 0.95, `train accuracy ${trainAccuracy}`);

  const testPredictions = model.predict(testX);
  let testCorrect = 0;
  for (let i = 0; i < testY.length; i++) {
    if (testPredictions[i] === testY[i]) testCorrect++;
  }
  const testAccuracy = testCorrect / testY.length;
  assert.ok(testAccuracy > 0.95, `test accuracy ${testAccuracy}`);
});

test('Feature standardization is applied inside fit and reused by predict', () => {
  const X = [[100], [101], [102], [103]];
  const y = [0, 0, 1, 1];
  const model = new KNN();
  model.fit(X, y, { k: 1 });
  // The raw scale of the features must not change the outcome.
  assert.deepEqual(model.predict([[100.5]]), [0]);
  assert.deepEqual(model.predict([[102.5]]), [1]);
});

test('Distance weighting changes the vote for a borderline sample', () => {
  const X = [[0], [1], [2]];
  const y = [0, 1, 0];
  const uniform = new KNN().fit(X, y, { k: 3, weights: 'uniform' });
  const weighted = new KNN().fit(X, y, { k: 3, weights: 'distance' });
  // Sample 1.05: the closest neighbour (1, class 1) loses the uniform vote
  // 2-to-1 but wins once votes are weighted by inverse distance.
  assert.equal(uniform.predict([[1.05]])[0], 0);
  assert.equal(weighted.predict([[1.05]])[0], 1);
});

test('Tie-breaking: nearest picks the class with the closest neighbour', () => {
  const X = [[0], [1], [2], [3]];
  const y = [0, 0, 1, 1];
  const nearest = new KNN().fit(X, y, { k: 2, tieBreak: 'nearest' });
  // Neighbours of 1.5 are 1 (class 0) and 2 (class 1) — equidistant, so the
  // tie-break decides; with 'nearest' the first (class 0) neighbour wins.
  assert.equal(nearest.predict([[1.5]])[0], 0);
});

test('Regression mode predicts the mean of the neighbours and reports R²', () => {
  const X = [[1], [2], [3], [4]];
  const y = [10, 20, 30, 40];
  const model = new KNN();
  model.fit(X, y, { k: 2, task: 'regression' });
  assert.equal(model.task, 'regression');
  assert.equal(model.predict([[1.5]])[0], 15);
  assert.ok(model.score > 0.9, `R² ${model.score}`);
});

test('knn helper returns predictions, score and task', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];
  const result = knn(X, y, { k: 3 });
  assert.equal(result.task, 'classification');
  assert.equal(result.score, 1);
  assert.deepEqual(result.predictions, [0, 0, 1, 1]);
  assert.equal(typeof result.predict, 'function');
});

test('knnDistance, detectKNNTask and rSquared behave as documented', () => {
  assert.equal(knnDistance([0, 0], [3, 4]), 5);
  assert.equal(knnDistance([0, 0], [3, 4], 'manhattan'), 7);
  assert.equal(detectKNNTask([0, 0, 1, 1]), 'classification');
  assert.equal(detectKNNTask([0.5, 1.25, 2.75]), 'regression');
  assert.equal(rSquared([1, 2, 3], [1, 2, 3]), 1);
  assert.ok(rSquared([1, 2, 3], [1, 2, 4]) < 1);
});

test('KNN throws when predict is called before fit and on invalid input', () => {
  const model = new KNN();
  assert.throws(() => model.predict([[1]]), /not fitted/);
  assert.throws(() => knn([], []), TypeError);
  assert.throws(() => knn([[1, 2], [3]], [0, 1]), TypeError);
  assert.throws(() => knn([[1], [2]], [0]), RangeError);
  assert.throws(() => knn([[1], [2]], [0, 1], { k: 0 }), RangeError);
  assert.throws(() => knn([[1], [2]], [0, 1], { metric: 'cosine' }), RangeError);
});

test('ML.KNN spills two rows: predictions and [accuracy|R²]', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];

  const spill = mlKnn(X, y);
  assert.equal(spill.length, 2);
  assert.equal(spill[0].length, 4); // predictions (n_samples x 1)
  assert.equal(spill[0][0].length, 1);
  assert.equal(spill[1].length, 1); // [accuracy]
  assert.deepEqual(spill[0].map((row) => row[0]), [0, 0, 1, 1]);
  assert.equal(spill[1][0], 1);

  const regressionSpill = mlKnn([[1], [2], [3], [4]], [10, 20, 30, 40], 2, { task: 'regression' });
  assert.equal(regressionSpill.length, 2);
  assert.equal(regressionSpill[1].length, 1);
  assert.ok(regressionSpill[1][0] > 0.9, `R² ${regressionSpill[1][0]}`);
});

test('knnSpill returns the two-row structure', () => {
  const result = knn([[1], [2], [3], [4]], [0, 0, 1, 1], { k: 3 });
  const spill = knnSpill(result);
  assert.equal(spill.length, 2);
  assert.equal(spill[0].length, 4);
  assert.equal(spill[1].length, 1);
});

test('ML.KNN is registered and validates its arguments', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.knn'));
  const implementation = registry.get('ML.KNN');

  const result = implementation([[[1], [2], [3], [4]], [0, 0, 1, 1]], {});
  assert.equal(result.length, 2);
  assert.equal(result[0].length, 4);

  assert.equal(implementation([[[1], [2], [3], [4]]], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2], [3], [4]], [0, 0, 1, 1], 0], {}), '#VALUE!');
});
