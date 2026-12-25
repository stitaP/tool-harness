// Unit tests for the GridSight formula parser/evaluator (US0097).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFormula,
  parseRef,
  colToIndex,
  indexToCol,
  CYCLE_ERROR,
} from '../../src/sheets/formula.mjs';

function resolverFor(values) {
  return {
    cell: (sheet, row, col) => values[`${row}:${col}`] ?? null,
    range: (sheet, start, end) => {
      const out = [];
      for (let r = Math.min(start.row, end.row); r <= Math.max(start.row, end.row); r += 1) {
        for (let c = Math.min(start.col, end.col); c <= Math.max(start.col, end.col); c += 1) {
          out.push(values[`${r}:${c}`] ?? null);
        }
      }
      return out;
    },
  };
}

test('parseRef parses A1 style references', () => {
  assert.deepEqual(parseRef('A1'), { row: 1, col: 1 });
  assert.deepEqual(parseRef('$B$2'), { row: 2, col: 2 });
  assert.deepEqual(parseRef('AA10'), { row: 10, col: 27 });
  assert.equal(parseRef('nope'), null);
});

test('colToIndex and indexToCol round-trip', () => {
  assert.equal(colToIndex('A'), 1);
  assert.equal(colToIndex('Z'), 26);
  assert.equal(colToIndex('AA'), 27);
  assert.equal(indexToCol(1), 'A');
  assert.equal(indexToCol(27), 'AA');
});

test('evaluateFormula evaluates arithmetic', () => {
  const resolver = resolverFor({});
  assert.equal(evaluateFormula('=1+2*3', resolver), 7);
  assert.equal(evaluateFormula('(1+2)*3', resolver), 9);
  assert.equal(evaluateFormula('2^3', resolver), 8);
  assert.equal(evaluateFormula('-4+1', resolver), -3);
});

test('evaluateFormula evaluates cell references and ranges', () => {
  const resolver = resolverFor({ '1:1': 10, '2:1': 20, '1:2': 5, '2:2': 7 });
  assert.equal(evaluateFormula('A1+A2', resolver), 30);
  assert.equal(evaluateFormula('SUM(A1:B2)', resolver), 42);
  assert.equal(evaluateFormula('AVERAGE(A1:B2)', resolver), 10.5);
  assert.equal(evaluateFormula('MAX(A1:B2)', resolver), 20);
  assert.equal(evaluateFormula('MIN(A1:B2)', resolver), 5);
  assert.equal(evaluateFormula('COUNT(A1:B2)', resolver), 4);
});

test('evaluateFormula reports division by zero', () => {
  assert.equal(evaluateFormula('1/0', resolverFor({})), '#DIV/0!');
});

test('evaluateFormula rejects unknown functions', () => {
  assert.throws(() => evaluateFormula('NOPE(1)', resolverFor({})), /unknown function/);
});
