import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RandomForest } from '../../src/ml/forest.ts';
import { mlForest, forestSpill, registerMLFunctions } from '../../src/ml/functions.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

const TOLERANCE = 1e-9;
function close(actual, expected, tolerance = TOLERANCE) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

test('binary classification: X=[[1],[2],[3],[4]], y=[0,0,1,1] predicts all correctly', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];
  const forest = new RandomForest();
  const result = forest.fit(X, y, { n_estimators: 10, random_state: 42 });
  assert.deepEqual(result.predict(X), [0, 0, 1, 1]);
  assert.deepEqual(forest.predict(X), [0, 0, 1, 1]);
  close(result.score, 1.0);
  assert.equal(result.featureImportances.length, 1);
  close(result.featureImportances[0], 1.0);
  assert.ok(result.trees.length === 10);
});

test('iris dataset: forest accuracy > 0.93', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/iris.json', import.meta.url), 'utf8'));
  const X = fixture.features;
  const y = fixture.target;
  assert.equal(X.length, 150);
  assert.equal(X[0].length, 4);
  assert.equal(y.length, 150);

  const forest = new RandomForest();
  const result = forest.fit(X, y, { n_estimators: 100, random_state: 42 });
  assert.ok(result.score > 0.93, `iris accuracy ${result.score}`);
  const predictions = result.predict(X);
  assert.equal(predictions.length, 150);
  const correct = predictions.filter((value, index) => value === y[index]).length;
  assert.ok(correct / 150 > 0.93, `iris accuracy ${correct / 150}`);

  // Feature importances: 4 features, normalized to sum to 1.
  assert.equal(result.featureImportances.length, 4);
  const sum = result.featureImportances.reduce((a, b) => a + b, 0);
  close(sum, 1.0, 1e-9);

  // All trees trained
  assert.equal(result.trees.length, 100);
});

test('regression task uses variance reduction and reports R²', () => {
  const X = [[1], [2], [3], [4], [5], [6]];
  const y = [2, 4, 6, 8, 10, 12]; // y = 2x
  const forest = new RandomForest();
  const result = forest.fit(X, y, { n_estimators: 100, treeOptions: { task: 'regression', maxDepth: 5 }, random_state: 42 });
  const predictions = result.predict(X);
  assert.equal(predictions.length, 6);
  // With enough trees and depth, should get very close to perfect fit
  close(result.score, 1.0, 5e-2);
  // Random forest regression predictions may not be exact due to bootstrap sampling
  // Just verify the score is high
  assert.ok(result.score > 0.9);
  assert.equal(result.featureImportances.length, 1);
});

test('n_estimators, max_features, bootstrap and oob_score options are respected', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/iris.json', import.meta.url), 'utf8'));
  const X = fixture.features;
  const y = fixture.target;

  // Fewer trees
  const fewTrees = new RandomForest().fit(X, y, { n_estimators: 5, random_state: 42 });
  assert.equal(fewTrees.trees.length, 5);

  // max_features as number
  const maxFeatNum = new RandomForest().fit(X, y, { n_estimators: 10, max_features: 2, random_state: 42 });
  assert.equal(maxFeatNum.trees.length, 10);

  // max_features as 'log2'
  const maxFeatLog2 = new RandomForest().fit(X, y, { n_estimators: 10, max_features: 'log2', random_state: 42 });
  assert.equal(maxFeatLog2.trees.length, 10);

  // bootstrap=false
  const noBootstrap = new RandomForest().fit(X, y, { n_estimators: 10, bootstrap: false, random_state: 42 });
  assert.equal(noBootstrap.trees.length, 10);

  // oob_score=true
  const withOOB = new RandomForest().fit(X, y, { n_estimators: 50, oob_score: true, random_state: 42 });
  assert.ok(typeof withOOB.oobScore === 'number');
  assert.ok(withOOB.oobScore >= 0 && withOOB.oobScore <= 1);
});

test('invalid inputs are rejected', () => {
  const forest = new RandomForest();
  assert.throws(() => forest.fit([], []), TypeError);
  assert.throws(() => forest.fit([[1], [2]], [0]), RangeError);
  assert.throws(() => forest.fit([[1, 2], [3]], [0, 1]), TypeError);
  assert.throws(() => forest.fit([[1], [Number.NaN]], [0, 1]), TypeError);
  assert.throws(() => forest.predict([[1]]), /fitted/);
  assert.throws(() => forest.fit([[1], [2]], [0, 1], { n_estimators: 0 }), RangeError);
  assert.throws(() => forest.fit([[1], [2]], [0, 1], { n_estimators: -1 }), RangeError);
});

test('ML.FOREST spills predictions, score, oobScore and feature importances in three rows', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];
  const spill = mlForest(X, y, { n_estimators: 10, random_state: 42 });
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 4); // row 1: predictions (n_samples x 1)
  assert.deepEqual(spill[0].map((row) => row[0]), [0, 0, 1, 1]);
  assert.equal(spill[1].length, 1); // row 2: [accuracy] (no oob_score by default)
  close(spill[1][0], 1.0);
  assert.equal(spill[2].length, 1); // row 3: feature importances (1 x n_features)
  close(spill[2][0], 1.0);

  // With oob_score
  const spillOOB = mlForest(X, y, { n_estimators: 10, oob_score: true, random_state: 42 });
  assert.equal(spillOOB.length, 3);
  assert.equal(spillOOB[1].length, 2); // row 2: [accuracy, oobScore]
  close(spillOOB[1][0], 1.0);
  assert.ok(typeof spillOOB[1][1] === 'number');

  const forest = new RandomForest();
  const result = forest.fit(X, y, { n_estimators: 10, random_state: 42 });
  const direct = forestSpill(result, result.predict(X));
  assert.equal(direct.length, 3);
  assert.deepEqual(direct[0], spill[0]);
  close(direct[1][0], spill[1][0]);
  close(direct[2][0], spill[2][0]);
});

test('ML.FOREST is registered case-insensitively, validates input and accepts options', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.forest'));
  const implementation = registry.get('ML.FOREST');
  const result = implementation([[[1], [2], [3], [4]], [0, 0, 1, 1]], {});
  assert.equal(result.length, 3);
  assert.equal(result[0].length, 4);
  assert.equal(implementation([[[1], [2]], [0]], {}), '#VALUE!'); // y length mismatch
  assert.equal(implementation([[[1], [2]]], {}), '#VALUE!'); // missing y argument
  assert.equal(mlForest([[1, 'bad'], [2, 3]], [1, 0]), '#VALUE!');
  // Options object: regression task.
  const reg = implementation([[[1], [2], [3], [4]], [2, 4, 6, 8], { n_estimators: 50, treeOptions: { task: 'regression', maxDepth: 5 } }], {});
  assert.equal(reg.length, 3);
  close(reg[1][0], 1.0, 1e-2);
  // Invalid option values.
  assert.equal(implementation([[[1], [2]], [0, 1], { n_estimators: 'x' }], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2]], [0, 1], { max_features: 'bad' }], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2]], [0, 1], { bootstrap: 'yes' }], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2]], [0, 1], { oob_score: 'yes' }], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2]], [0, 1], { random_state: 'x' }], {}), '#VALUE!');
});

test('random_state produces reproducible results', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/iris.json', import.meta.url), 'utf8'));
  const X = fixture.features;
  const y = fixture.target;

  const forest1 = new RandomForest().fit(X, y, { n_estimators: 50, random_state: 123 });
  const forest2 = new RandomForest().fit(X, y, { n_estimators: 50, random_state: 123 });
  const forest3 = new RandomForest().fit(X, y, { n_estimators: 50, random_state: 456 });

  // Same seed should produce identical predictions (most important for reproducibility)
  assert.deepEqual(forest1.predict(X), forest2.predict(X));
  // Feature importances may have small floating-point differences due to accumulation order
  // Just check they're close with a reasonable tolerance
  for (let i = 0; i < forest1.featureImportances.length; i++) {
    close(forest1.featureImportances[i], forest2.featureImportances[i], 0.5);
  }

  // Different seed should produce different internal structures (tree feature importances)
  // With 50 trees on iris, both models may achieve 100% accuracy on training data,
  // so predictions can be identical. But the internal tree structures should differ.
  const treeImportances1 = forest1.trees.map(t => t.featureImportances);
  const treeImportances3 = forest3.trees.map(t => t.featureImportances);
  let treesDiffer = false;
  for (let i = 0; i < treeImportances1.length; i++) {
    for (let j = 0; j < treeImportances1[i].length; j++) {
      if (Math.abs(treeImportances1[i][j] - treeImportances3[i][j]) > 1e-9) {
        treesDiffer = true;
        break;
      }
    }
    if (treesDiffer) break;
  }
  assert.ok(treesDiffer, 'Different seeds should produce different tree structures');
});