// @ts-nocheck
/**
 * Tests for the formula evaluator, dependency graph and function registry (US0023).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Workbook } from '../../src/grid/workbook.mjs';
import { Evaluator, CYCLE_ERROR, formatAddress } from '../../src/formula/evaluator.ts';
import { DependencyGraph } from '../../src/formula/dependency-graph.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

function makeWorkbook(): any {
  const wb = new Workbook('Test');
  wb.addSheet('Sheet2');
  return wb;
}

test('evaluator computes =A1+B1 when A1=2, B1=3 -> 5', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 0, 2);
  wb.setCell('Sheet1', 0, 1, 3);
  wb.setFormula('Sheet1', 0, 2, '=A1+B1');

  const evaluator = new Evaluator();
  const value = evaluator.evaluateCell(wb, 'Sheet1', 'C1');
  assert.equal(value, 5);
});

test('evaluator computes =A1+B1 when A1=1, B1=2 -> 3', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 0, 1);
  wb.setCell('Sheet1', 0, 1, 2);
  wb.setFormula('Sheet1', 0, 2, '=A1+B1');

  const evaluator = new Evaluator();
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'C1'), 3);
});

test('circular reference A1=B1, B1=A1 produces #CYCLE! in both cells', () => {
  const wb = makeWorkbook();
  wb.setFormula('Sheet1', 0, 0, '=B1');
  wb.setFormula('Sheet1', 0, 1, '=A1');

  const evaluator = new Evaluator();
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), CYCLE_ERROR);
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'B1'), CYCLE_ERROR);
});

test('detectCycle returns the cycle path [A1, B1, A1]', () => {
  const wb = makeWorkbook();
  wb.setFormula('Sheet1', 0, 0, '=B1');
  wb.setFormula('Sheet1', 0, 1, '=A1');

  const evaluator = new Evaluator();
  evaluator.evaluateCell(wb, 'Sheet1', 'A1');

  const cycle = evaluator.dependencyGraph.detectCycle({ sheet: 'Sheet1', row: 0, col: 0 });
  assert.ok(cycle, 'expected a cycle to be detected');
  assert.deepEqual(cycle!.map(formatAddress), ['Sheet1!A1', 'Sheet1!B1', 'Sheet1!A1']);

  const path = evaluator.cyclePath({ sheet: 'Sheet1', row: 0, col: 0 });
  assert.deepEqual(path, ['Sheet1!A1', 'Sheet1!B1', 'Sheet1!A1']);
});

test('cross-sheet reference resolves to the other sheet value', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet2', 1, 1, 10);
  wb.setFormula('Sheet1', 0, 0, '=Sheet2!B2');

  const evaluator = new Evaluator();
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), 10);
});

test('dependency graph tracks cross-sheet dependency edge', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet2', 1, 1, 10);
  wb.setFormula('Sheet1', 0, 0, '=Sheet2!B2');

  const evaluator = new Evaluator();
  evaluator.evaluateCell(wb, 'Sheet1', 'A1');

  const graph = evaluator.dependencyGraph;
  const dependents = graph.getDependents({ sheet: 'Sheet2', row: 1, col: 1 });
  assert.equal(dependents.size, 1);
  const [dependent] = Array.from(dependents);
  assert.equal(formatAddress(dependent!), 'Sheet1!A1');

  const edges = graph.getEdges();
  assert.ok(
    edges.some(
      ([from, to]) => formatAddress(from) === 'Sheet1!A1' && formatAddress(to) === 'Sheet2!B2'
    ),
    'expected edge Sheet1!A1 -> Sheet2!B2'
  );
});

test('dependency graph addEdge/getDependents/detectCycle work standalone', () => {
  const graph = new DependencyGraph();
  const a1 = { sheet: 'Sheet1', row: 0, col: 0 };
  const b1 = { sheet: 'Sheet1', row: 0, col: 1 };

  graph.addEdge(a1, b1);
  const dependents = graph.getDependents(b1);
  assert.equal(dependents.size, 1);
  assert.equal(formatAddress(Array.from(dependents)[0]), 'Sheet1!A1');
  assert.equal(graph.detectCycle(a1), null);

  graph.addEdge(b1, a1);
  const cycle = graph.detectCycle(a1);
  assert.ok(cycle);
  assert.deepEqual(cycle!.map(formatAddress), ['Sheet1!A1', 'Sheet1!B1', 'Sheet1!A1']);
});

test('function registry calls registered implementations with evaluated arguments', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 0, 4);
  wb.setFormula('Sheet1', 0, 1, '=DOUBLE(A1)');

  const registry = new FunctionRegistry();
  const seen: any[] = [];
  registry.register('DOUBLE', (args, context) => {
    seen.push({ args, currentAddress: context.currentAddress });
    return Number(args[0]) * 2;
  });

  const evaluator = new Evaluator({ functionRegistry: registry });
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'B1'), 8);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].args, [4]);
  assert.equal(seen[0].currentAddress.row, 0);
  assert.equal(seen[0].currentAddress.col, 1);
});

test('function registry register/get/list', () => {
  const registry = new FunctionRegistry();
  registry.register('sum2', (args) => Number(args[0]) + Number(args[1]));
  assert.equal(typeof registry.get('SUM2'), 'function');
  assert.equal(typeof registry.get('sum2'), 'function');
  assert.deepEqual(registry.list(), ['SUM2']);
  assert.equal(registry.get('MISSING'), undefined);
});

test('unknown function evaluates to #NAME?', () => {
  const wb = makeWorkbook();
  wb.setFormula('Sheet1', 0, 0, '=NOPE(1)');
  const evaluator = new Evaluator();
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A1'), '#NAME?');
});

test('cache is invalidated when a referenced cell changes', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 0, 1);
  wb.setCell('Sheet1', 0, 1, 2);
  wb.setFormula('Sheet1', 0, 2, '=A1+B1');

  const evaluator = new Evaluator();
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'C1'), 3);

  wb.setCell('Sheet1', 0, 0, 10);
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'C1'), 12);
});

test('explicit invalidate drops the cached value', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 0, 1);
  wb.setFormula('Sheet1', 0, 1, '=A1*10');

  const evaluator = new Evaluator();
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'B1'), 10);

  wb.setCell('Sheet1', 0, 0, 4);
  evaluator.invalidate({ sheet: 'Sheet1', row: 0, col: 0 });
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'B1'), 40);
});

test('division by zero yields #DIV/0! and ranges evaluate to arrays', () => {
  const wb = makeWorkbook();
  wb.setCell('Sheet1', 0, 0, 1);
  wb.setCell('Sheet1', 0, 1, 0);
  wb.setFormula('Sheet1', 0, 2, '=A1/B1');
  wb.setCell('Sheet1', 1, 0, 5);
  wb.setCell('Sheet1', 1, 1, 6);
  wb.setFormula('Sheet1', 2, 0, '=SUM(A1:B2)');

  const evaluator = new Evaluator();
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'C1'), '#DIV/0!');
  // A1:B2 contains 1, 0, 5, 6 -> SUM = 12
  assert.equal(evaluator.evaluateCell(wb, 'Sheet1', 'A3'), 12);
});
