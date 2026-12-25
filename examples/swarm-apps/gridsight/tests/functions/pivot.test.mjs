import test from 'node:test';
import assert from 'node:assert/strict';
import { pivot, registerPivotFunctions } from '../../src/functions/pivot.mjs';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';
import { Evaluator } from '../../src/formula/evaluator.ts';
import { Workbook } from '../../src/grid/workbook.mjs';

const matrix = [
  ['Region', 'Product', 'Sales'],
  ['East', 'A', 10],
  ['East', 'B', 20],
  ['West', 'A', 30],
];

test('PIVOT returns a dynamic matrix from config and formula-style arguments', () => {
  const expected = [['Region', 'Sum of Sales'], ['East', 30], ['West', 30], ['Grand Total', 60]];
  assert.deepEqual(pivot({ sourceRange: matrix, rowFields: ['Region'], valueFields: [{ field: 'Sales', agg: 'sum' }] }), expected);
  assert.deepEqual(pivot(matrix, 'Region', '', 'Sales', 'sum'), expected);
});

test('PIVOT registers case-insensitively in the function registry', () => {
  const registry = new FunctionRegistry();
  registerPivotFunctions(registry);
  assert.equal(registry.has('pivot'), true);
  assert.deepEqual(registry.get('PIVOT')([matrix, 'Region', '', 'Sales', 'sum'])[3], ['Grand Total', 60]);
});

test('evaluator spills PIVOT and updates/resizes spill when source changes', () => {
  const workbook = new Workbook();
  const sheet = workbook.addSheet('Data');
  matrix.forEach((row, r) => row.forEach((value, c) => sheet.setCell(r, c, value)));
  sheet.setCell(0, 5, '');
  sheet.getCell(0, 5).formula = '=PIVOT(A1:C4,"Region","","Sales","sum")';
  const registry = new FunctionRegistry();
  registerPivotFunctions(registry);
  const evaluator = new Evaluator({ functionRegistry: registry });

  assert.equal(evaluator.evaluateCell(workbook, 'Data', 'F1'), 'Region');
  assert.equal(sheet.getValue(1, 5), 'East');
  assert.equal(sheet.getValue(1, 6), 30);
  assert.equal(sheet.getValue(3, 5), 'Grand Total');
  assert.deepEqual(evaluator.spillManager.getSpillRange({ sheet: 'Data', row: 0, col: 5 }).end, { sheet: 'Data', row: 3, col: 6 });

  sheet.setCell(4, 0, 'North');
  sheet.setCell(4, 1, 'C');
  sheet.setCell(4, 2, 40);
  sheet.getCell(0, 5).formula = '=PIVOT(A1:C5,"Region","","Sales","sum")';
  evaluator.invalidate('Data!F1');
  evaluator.evaluateCell(workbook, 'Data', 'F1');
  assert.equal(sheet.getValue(3, 5), 'North');
  assert.equal(sheet.getValue(3, 6), 40);
  assert.equal(sheet.getValue(4, 5), 'Grand Total');
  assert.equal(sheet.getValue(4, 6), 100);
  assert.deepEqual(evaluator.spillManager.getSpillRange({ sheet: 'Data', row: 0, col: 5 }).end, { sheet: 'Data', row: 4, col: 6 });

  sheet.getCell(0, 5).formula = '=PIVOT(A1:C3,"Region","","Sales","sum")';
  evaluator.invalidate('Data!F1');
  evaluator.evaluateCell(workbook, 'Data', 'F1');
  assert.equal(sheet.getValue(2, 5), 'Grand Total');
  assert.equal(sheet.getValue(3, 5), '');
  assert.equal(sheet.getValue(4, 5), '');
});
