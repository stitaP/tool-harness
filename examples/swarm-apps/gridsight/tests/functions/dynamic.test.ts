// @ts-nocheck
/**
 * Tests for dynamic array functions and spill behaviour (US0026).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Workbook } from '../../src/grid/workbook.mjs';
import { Evaluator, SPILL_ERROR } from '../../src/formula/evaluator.ts';
import { DependencyGraph } from '../../src/formula/dependency-graph.ts';
import { SpillManager } from '../../src/formula/spill.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';
import {
  registerDynamicFunctions,
  unique,
  sort,
  filter,
  sequence,
} from '../../src/functions/dynamic.ts';

function makeWorkbook(): any {
  return new Workbook('Test');
}

function makeEvaluator(): Evaluator {
  const registry = new FunctionRegistry();
  registerDynamicFunctions(registry);
  return new Evaluator({ functionRegistry: registry });
}

// ---------------------------------------------------------------------------
// Pure function behaviour
// ---------------------------------------------------------------------------

test('UNIQUE removes duplicate rows vertically', () => {
  assert.deepEqual(unique(['a', 'b', 'a']), [['a'], ['b']]);
  assert.deepEqual(unique([1, 2, 2, 3]), [[1], [2], [3]]);
});

test('UNIQUE with exactly_once keeps only values seen once', () => {
  assert.deepEqual(unique([1, 2, 2, 3], false, true), [[1], [3]]);
});

test('SORT sorts rows ascending and descending', () => {
  assert.deepEqual(sort([3, 1, 2], 1, 1), [[1], [2], [3]]);
  assert.deepEqual(sort([3, 1, 2], 1, -1), [[3], [2], [1]]);
});

test('FILTER keeps only rows flagged by the include array', () => {
  assert.deepEqual(filter([10, 20, 30], [1, 0, 1]), [[10], [30]]);
  assert.deepEqual(filter([1, 2, 3], [true, false, true]), [[1], [3]]);
});

test('SEQUENCE builds a rows x cols matrix', () => {
  assert.deepEqual(sequence(2, 3), [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(sequence(3, 2, 10, 5), [[10, 15], [20, 25], [30, 35]]);
});

test('registerDynamicFunctions registers all four functions', () => {
  const registry = new FunctionRegistry();
  registerDynamicFunctions(registry);
  for (const name of ['UNIQUE', 'SORT', 'FILTER', 'SEQUENCE']) {
    assert.ok(registry.has(name), `expected ${name} to be registered`);
  }
});

// ---------------------------------------------------------------------------
// SpillManager
// ---------------------------------------------------------------------------

test('SpillManager reserves, reports and releases ranges', () => {
  const manager = new SpillManager();
  const origin = { sheet: 'Sheet1', row: 0, col: 0 };
  assert.equal(manager.getSpillRange(origin), null);
  assert.equal(manager.reserveRange(origin, 2, 3), true);
  const range = manager.getSpillRange(origin);
  assert.ok(range);
  assert.deepEqual(range.start, { sheet: 'Sheet1', row: 0, col: 0 });
  assert.deepEqual(range.end, { sheet: 'Sheet1', row: 1, col: 2 });
  manager.releaseRange(origin);
  assert.equal(manager.getSpillRange(origin), null);
});

test('SpillManager refuses overlapping ranges from different origins', () => {
  const manager = new SpillManager();
  const a1 = { sheet: 'Sheet1', row: 0, col: 0 };
  const a2 = { sheet: 'Sheet1', row: 1, col: 0 };
  assert.equal(manager.reserveRange(a1, 3, 1), true);
  assert.equal(manager.reserveRange(a2, 2, 1), false);
});

test('SpillManager.checkBlocked finds a non-empty blocking cell', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 1, 'x');
  const manager = new SpillManager();
  const origin = { sheet: 'Sheet1', row: 0, col: 0 };
  const blocked = manager.checkBlocked(wb, origin, 2, 2);
  assert.ok(blocked);
  assert.equal(blocked.row, 0);
  assert.equal(blocked.col, 1);
});

test('SpillManager.checkBlocked ignores cells of the same spill', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 1, 'x');
  const manager = new SpillManager();
  const origin = { sheet: 'Sheet1', row: 0, col: 0 };
  manager.reserveRange(origin, 2, 2);
  assert.equal(manager.checkBlocked(wb, origin, 2, 2), null);
});

// ---------------------------------------------------------------------------
// Dependency graph spill registration
// ---------------------------------------------------------------------------

test('DependencyGraph.addSpillOrigin links the origin to its precedents', () => {
  const graph = new DependencyGraph();
  const origin = { sheet: 'Sheet1', row: 0, col: 0 };
  const precedent = { sheet: 'Sheet1', row: 2, col: 0 };
  graph.addSpillOrigin(origin, [precedent]);
  const dependents = graph.getDependents(precedent);
  assert.equal(dependents.size, 1);
  assert.deepEqual(dependents.values().next().value, origin);
});

test('DependencyGraph.onPrecedentChange reports the affected spill origins', () => {
  const graph = new DependencyGraph();
  const origin = { sheet: 'Sheet1', row: 0, col: 0 };
  const precedent = { sheet: 'Sheet1', row: 2, col: 0 };
  graph.addSpillOrigin(origin, [precedent]);
  const affected = graph.onPrecedentChange(precedent);
  assert.equal(affected.length, 1);
  assert.deepEqual(affected[0], origin);
  assert.deepEqual(graph.onPrecedentChange({ sheet: 'Sheet1', row: 9, col: 9 }), []);
});

// ---------------------------------------------------------------------------
// Spilling through the evaluator
// ---------------------------------------------------------------------------

test('=SEQUENCE(2,3) spills into the adjacent cells', () => {
  const wb = makeWorkbook();
  wb.setFormula('Sheet1', 0, 0, '=SEQUENCE(2,3)');
  const evaluator = makeEvaluator();

  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), 1);
  assert.equal(wb.getValue('Sheet1', 0, 1), 2);
  assert.equal(wb.getValue('Sheet1', 0, 2), 3);
  assert.equal(wb.getValue('Sheet1', 1, 0), 4);
  assert.equal(wb.getValue('Sheet1', 1, 1), 5);
  assert.equal(wb.getValue('Sheet1', 1, 2), 6);
});

test('=UNIQUE over a range spills vertically', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 1, 1);
  wb.setCell('Sheet1', 1, 1, 2);
  wb.setCell('Sheet1', 2, 1, 2);
  wb.setCell('Sheet1', 3, 1, 3);
  wb.setFormula('Sheet1', 0, 0, '=UNIQUE(B1:B4)');
  const evaluator = makeEvaluator();

  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), 1);
  assert.equal(wb.getValue('Sheet1', 1, 0), 2);
  assert.equal(wb.getValue('Sheet1', 2, 0), 3);
});

test('=SORT over a range spills the sorted values', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 1, 3);
  wb.setCell('Sheet1', 1, 1, 1);
  wb.setCell('Sheet1', 2, 1, 2);
  wb.setFormula('Sheet1', 0, 0, '=SORT(B1:B3)');
  const evaluator = makeEvaluator();

  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), 1);
  assert.equal(wb.getValue('Sheet1', 1, 0), 2);
  assert.equal(wb.getValue('Sheet1', 2, 0), 3);
});

test('=FILTER over ranges spills only the matching rows', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 1, 10);
  wb.setCell('Sheet1', 1, 1, 20);
  wb.setCell('Sheet1', 2, 1, 30);
  wb.setCell('Sheet1', 0, 2, 1);
  wb.setCell('Sheet1', 1, 2, 0);
  wb.setCell('Sheet1', 2, 2, 1);
  wb.setFormula('Sheet1', 0, 0, '=FILTER(B1:B3,C1:C3)');
  const evaluator = makeEvaluator();

  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), 10);
  assert.equal(wb.getValue('Sheet1', 1, 0), 30);
});

test('a blocking cell makes the origin evaluate to #SPILL!', () => {
  const wb = makeWorkbook();
  wb.setFormula('Sheet1', 0, 0, '=SEQUENCE(2)');
  wb.setCell('Sheet1', 0, 1, 'x');
  const evaluator = makeEvaluator();

  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), SPILL_ERROR);
  assert.equal(SPILL_ERROR, '#SPILL!');
});

test('the spill range is registered with the spill manager', () => {
  const wb = makeWorkbook();
  wb.setFormula('Sheet1', 0, 0, '=SEQUENCE(2,3)');
  const evaluator = makeEvaluator();
  evaluator.evaluateCell(wb, 'Sheet1', 'A1');

  const range = evaluator.spillManager.getSpillRange({ sheet: 'Sheet1', row: 0, col: 0 });
  assert.ok(range);
  assert.equal(range.end.row, 1);
  assert.equal(range.end.col, 2);
});

test('changing a source cell resizes the spill automatically', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 1, 10);
  wb.setCell('Sheet1', 1, 1, 20);
  wb.setCell('Sheet1', 2, 1, 30);
  wb.setCell('Sheet1', 0, 2, 1);
  wb.setCell('Sheet1', 1, 2, 0);
  wb.setCell('Sheet1', 2, 2, 0);
  wb.setFormula('Sheet1', 0, 0, '=FILTER(B1:B3,C1:C3)');
  const evaluator = makeEvaluator();

  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), 10);
  assert.equal(wb.getValue('Sheet1', 1, 0), undefined);
  assert.equal(wb.getValue('Sheet1', 2, 0), undefined);

  // C3 changes from 0 to 1 -> the filter now matches two rows.
  wb.setCell('Sheet1', 2, 2, 1);
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), 10);
  assert.equal(wb.getValue('Sheet1', 1, 0), 30);

  const range = evaluator.spillManager.getSpillRange({ sheet: 'Sheet1', row: 0, col: 0 });
  assert.ok(range);
  assert.equal(range.end.row, 1);
});

test('a shrinking source clears the cells of the previous spill', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 1, 10);
  wb.setCell('Sheet1', 1, 1, 20);
  wb.setCell('Sheet1', 0, 2, 1);
  wb.setCell('Sheet1', 1, 2, 1);
  wb.setFormula('Sheet1', 0, 0, '=FILTER(B1:B2,C1:C2)');
  const evaluator = makeEvaluator();

  evaluator.evaluateCell(wb, 'Sheet1', 'A1');
  assert.equal(wb.getValue('Sheet1', 1, 0), 20);

  wb.setCell('Sheet1', 1, 2, 0);
  evaluator.evaluateCell(wb, 'Sheet1', 'A1');
  assert.equal(wb.getValue('Sheet1', 1, 0), '');
});
