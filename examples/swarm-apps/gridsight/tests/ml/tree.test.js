import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DecisionTree } from '../../src/ml/tree.ts';
import { mlTree, treeSpill, registerMLFunctions } from '../../src/ml/functions.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

const TOLERANCE = 1e-9;
function close(actual, expected, tolerance = TOLERANCE) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

test('binary classification: X=[[1],[2],[3],[4]], y=[0,0,1,1] predicts all correctly', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];
  const tree = new DecisionTree();
  const result = tree.fit(X, y);
  assert.deepEqual(result.predict(X), [0, 0, 1, 1]);
  assert.deepEqual(tree.predict(X), [0, 0, 1, 1]);
  close(result.score, 1.0);
  assert.equal(result.featureImportances.length, 1);
  close(result.featureImportances[0], 1.0);
  assert.ok(result.treeStructure.leaf === false);
  assert.equal(result.leafCount, 2);
});

test('iris dataset: default hyperparameters reach accuracy > 0.9', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/iris.json', import.meta.url), 'utf8'));
  const X = fixture.features;
  const y = fixture.target;
  assert.equal(X.length, 150);
  assert.equal(X[0].length, 4);
  assert.equal(y.length, 150);

  const tree = new DecisionTree();
  const result = tree.fit(X, y);
  assert.ok(result.score > 0.9, `iris accuracy ${result.score}`);
  const predictions = result.predict(X);
  assert.equal(predictions.length, 150);
  const correct = predictions.filter((value, index) => value === y[index]).length;
  assert.ok(correct / 150 > 0.9, `iris accuracy ${correct / 150}`);

  // Feature importances: 4 features, normalized to sum to 1.
  assert.equal(result.featureImportances.length, 4);
  const sum = result.featureImportances.reduce((a, b) => a + b, 0);
  close(sum, 1.0, 1e-9);
  // Petal length (feature 2) is the most informative iris feature.
  const maxIndex = result.featureImportances.indexOf(Math.max(...result.featureImportances));
  assert.ok(maxIndex === 2 || maxIndex === 3, `most important feature index ${maxIndex}`);

  // Tree structure is a valid binary tree.
  assert.ok(result.treeStructure.samples === 150);
  assert.ok(result.leafCount >= 2);
});

test('regression task uses variance reduction and reports R²', () => {
  const X = [[1], [2], [3], [4], [5], [6]];
  const y = [2, 4, 6, 8, 10, 12]; // y = 2x
  const tree = new DecisionTree();
  const result = tree.fit(X, y, { task: 'regression', maxDepth: 3 });
  const predictions = result.predict(X);
  assert.equal(predictions.length, 6);
  close(result.score, 1.0, 1e-9);
  predictions.forEach((value, index) => close(value, y[index], 1e-9));
});

test('maxDepth, minSamplesSplit and minSamplesLeaf are respected', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/iris.json', import.meta.url), 'utf8'));
  const shallow = new DecisionTree().fit(fixture.features, fixture.target, { maxDepth: 1 });
  assert.ok(shallow.leafCount <= 2, `leafCount ${shallow.leafCount}`);

  const split2 = new DecisionTree().fit(fixture.features, fixture.target, { minSamplesSplit: 2 });
  assert.ok(split2.leafCount >= 2);

  const leaf5 = new DecisionTree().fit(fixture.features, fixture.target, { minSamplesLeaf: 5, maxDepth: 10 });
  const countMinLeaf = (node) => {
    if (node.leaf) return node.samples >= 5 ? 1 : 0;
    return countMinLeaf(node.left) + countMinLeaf(node.right);
  };
  assert.equal(countMinLeaf(leaf5.treeStructure), leaf5.leafCount);

  assert.throws(() => new DecisionTree().fit(fixture.features, fixture.target, { maxDepth: -1 }), RangeError);
  assert.throws(() => new DecisionTree().fit(fixture.features, fixture.target, { minSamplesSplit: 1 }), RangeError);
  assert.throws(() => new DecisionTree().fit(fixture.features, fixture.target, { minSamplesLeaf: 0 }), RangeError);
});

test('invalid inputs are rejected', () => {
  const tree = new DecisionTree();
  assert.throws(() => tree.fit([], []), TypeError);
  assert.throws(() => tree.fit([[1], [2]], [0]), RangeError);
  assert.throws(() => tree.fit([[1, 2], [3]], [0, 1]), TypeError);
  assert.throws(() => tree.fit([[1], [Number.NaN]], [0, 1]), TypeError);
  assert.throws(() => tree.predict([[1]]), /fitted/);
});

test('ML.TREE spills predictions, score and feature importances in three rows', () => {
  const X = [[1], [2], [3], [4]];
  const y = [0, 0, 1, 1];
  const spill = mlTree(X, y);
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 4); // row 1: predictions (n_samples x 1)
  assert.deepEqual(spill[0].map((row) => row[0]), [0, 0, 1, 1]);
  assert.equal(spill[1].length, 1); // row 2: [accuracy]
  close(spill[1][0], 1.0);
  assert.equal(spill[2].length, 1); // row 3: feature importances (1 x n_features)
  close(spill[2][0], 1.0);

  const tree = new DecisionTree();
  const result = tree.fit(X, y);
  const direct = treeSpill(result, result.predict(X));
  assert.equal(direct.length, 3);
  assert.deepEqual(direct[0], spill[0]);
  close(direct[1][0], spill[1][0]);
  close(direct[2][0], spill[2][0]);
});

test('ML.TREE is registered case-insensitively, validates input and accepts options', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.tree'));
  const implementation = registry.get('ML.TREE');
  const result = implementation([[[1], [2], [3], [4]], [0, 0, 1, 1]], {});
  assert.equal(result.length, 3);
  assert.equal(result[0].length, 4);
  assert.equal(implementation([[[1], [2]], [0]], {}), '#VALUE!'); // y length mismatch
  assert.equal(implementation([[[1], [2]]], {}), '#VALUE!'); // missing y argument
  assert.equal(mlTree([[1, 'bad'], [2, 3]], [1, 0]), '#VALUE!');
  // Options object: regression task.
  const reg = implementation([[[1], [2], [3], [4]], [2, 4, 6, 8], { task: 'regression', maxDepth: 2 }], {});
  assert.equal(reg.length, 3);
  close(reg[1][0], 1.0, 1e-9);
  // Invalid option values.
  assert.equal(implementation([[[1], [2]], [0, 1], { task: 'bogus' }], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2]], [0, 1], { maxDepth: 'x' }], {}), '#VALUE!');
});
