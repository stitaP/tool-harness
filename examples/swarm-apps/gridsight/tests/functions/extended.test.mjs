/**
 * Tests for extended spreadsheet functions (US00212).
 *
 * Covers the 60+ function requirement: math, statistical, logical, text,
 * plus registry metadata for autocomplete. Run with:
 *   node --test tests/functions/extended.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';
import { createFullRegistry, listAllFunctions, hasFunction, getFunction } from '../../src/functions/registry.mjs';
import { divByZero, valueError, naError, isError } from '../../src/functions/errors.ts';

function makeContext() {
  return {
    workbook: { getSheet: () => undefined },
    currentSheet: 'Sheet1',
    currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
    functionRegistry: new FunctionRegistry(),
    dependencyGraph: { addEdge: () => {}, getDependents: () => new Set(), getDependencies: () => [], detectCycle: () => null },
  };
}

const registry = createFullRegistry();
const context = makeContext();

function call(name, args) {
  const fn = registry.get(name);
  if (!fn) throw new Error(`Function ${name} not registered`);
  return fn(args, context);
}

// ============================================================================
// Registry: 60+ functions registered, metadata exposed for autocomplete
// ============================================================================

test('registry exposes 60+ functions via list()', () => {
  const names = listAllFunctions(registry);
  assert.ok(names.length >= 60, `expected >= 60 functions, got ${names.length}`);
});

test('registry list is sorted and upper-case (autocomplete metadata)', () => {
  const names = listAllFunctions(registry);
  const sorted = [...names].sort();
  assert.deepEqual(names, sorted);
  for (const n of names) assert.equal(n, n.toUpperCase());
});

test('hasFunction / getFunction work case-insensitively', () => {
  assert.ok(hasFunction(registry, 'sum'));
  assert.ok(hasFunction(registry, 'Round'));
  assert.ok(!hasFunction(registry, 'NOSUCHFUNCTION'));
  assert.equal(typeof getFunction(registry, 'ifs'), 'function');
  assert.equal(getFunction(registry, 'NOSUCHFUNCTION'), undefined);
});

// ============================================================================
// Card test cases (exact)
// ============================================================================

test('=ROUND(3.14159, 2) -> 3.14', () => {
  assert.equal(call('ROUND', [3.14159, 2]), 3.14);
});

test("=IFS(A1>10, 'High', A1>5, 'Medium', TRUE, 'Low') with A1=7 -> 'Medium'", () => {
  assert.equal(call('IFS', [7 > 10, 'High', 7 > 5, 'Medium', true, 'Low']), 'Medium');
});

test("=IFS(A1>10, 'High', A1>5, 'Medium', TRUE, 'Low') with A1=20 -> 'High'", () => {
  assert.equal(call('IFS', [20 > 10, 'High', 20 > 5, 'Medium', true, 'Low']), 'High');
});

test("=IFS(A1>10, 'High', A1>5, 'Medium', TRUE, 'Low') with A1=2 -> 'Low'", () => {
  assert.equal(call('IFS', [2 > 10, 'High', 2 > 5, 'Medium', true, 'Low']), 'Low');
});

test('=ABS(-5) -> 5', () => {
  assert.equal(call('ABS', [-5]), 5);
});

test('=SQRT(16) -> 4', () => {
  assert.equal(call('SQRT', [16]), 4);
});

test('=POWER(2, 3) -> 8', () => {
  assert.equal(call('POWER', [2, 3]), 8);
});

test('=MOD(10, 3) -> 1', () => {
  assert.equal(call('MOD', [10, 3]), 1);
});

test('=COUNT(A1:A10) counts numbers', () => {
  const range = [1, 2, 'x', 3, '', null, 4, true, 5, 6];
  assert.equal(call('COUNT', [range]), 6);
});

test('=COUNTA(A1:A10) counts non-empty', () => {
  const range = [1, 2, 'x', 3, '', null, 4, true, 5, 6];
  assert.equal(call('COUNTA', [range]), 8);
});

// ============================================================================
// Core functions still callable via =FUNCTION()
// ============================================================================

test('SUM, AVERAGE, MIN, MAX, IF, AND, OR, NOT callable', () => {
  assert.equal(call('SUM', [1, 2, 3]), 6);
  assert.equal(call('AVERAGE', [2, 4]), 3);
  assert.equal(call('MIN', [5, 2, 8]), 2);
  assert.equal(call('MAX', [5, 2, 8]), 8);
  assert.equal(call('IF', [true, 'yes', 'no']), 'yes');
  assert.equal(call('AND', [true, true]), true);
  assert.equal(call('OR', [false, true]), true);
  assert.equal(call('NOT', [false]), true);
});

// ============================================================================
// Math functions
// ============================================================================

test('TRUNC(3.99) = 3, TRUNC(-3.99) = -3', () => {
  assert.equal(call('TRUNC', [3.99]), 3);
  assert.equal(call('TRUNC', [-3.99]), -3);
});

test('INT(-3.5) = -4 (rounds down)', () => {
  assert.equal(call('INT', [-3.5]), -4);
});

test('SIGN(-10) = -1, SIGN(0) = 0, SIGN(7) = 1', () => {
  assert.equal(call('SIGN', [-10]), -1);
  assert.equal(call('SIGN', [0]), 0);
  assert.equal(call('SIGN', [7]), 1);
});

test('ROUNDUP(3.11, 1) = 3.2, ROUNDDOWN(3.19, 1) = 3.1', () => {
  assert.equal(call('ROUNDUP', [3.11, 1]), 3.2);
  assert.equal(call('ROUNDDOWN', [3.19, 1]), 3.1);
});

test('CEILING(4.3, 1) = 5, FLOOR(4.9, 1) = 4', () => {
  assert.equal(call('CEILING', [4.3, 1]), 5);
  assert.equal(call('FLOOR', [4.9, 1]), 4);
});

test('EVEN(3) = 4, ODD(4) = 5', () => {
  assert.equal(call('EVEN', [3]), 4);
  assert.equal(call('ODD', [4]), 5);
});

test('GCD(12, 18) = 6, LCM(4, 6) = 12', () => {
  assert.equal(call('GCD', [12, 18]), 6);
  assert.equal(call('LCM', [4, 6]), 12);
});

test('PRODUCT(2, 3, 4) = 24', () => {
  assert.equal(call('PRODUCT', [2, 3, 4]), 24);
});

test('SUMPRODUCT([1,2],[3,4]) = 11', () => {
  assert.equal(call('SUMPRODUCT', [[1, 2], [3, 4]]), 11);
});

test('SUMSQ(3, 4) = 25', () => {
  assert.equal(call('SUMSQ', [3, 4]), 25);
});

test('PI() > 3.14159 and < 3.14160', () => {
  const pi = call('PI', []);
  assert.ok(pi > 3.14159 && pi < 3.1416);
});

test('EXP(0) = 1, LN(1) = 0, LOG10(100) = 2, LOG(8, 2) = 3', () => {
  assert.equal(call('EXP', [0]), 1);
  assert.equal(call('LN', [1]), 0);
  assert.equal(call('LOG10', [100]), 2);
  assert.equal(call('LOG', [8, 2]), 3);
});

test('FACT(5) = 120, COMBIN(5, 2) = 10, PERMUT(5, 2) = 20', () => {
  assert.equal(call('FACT', [5]), 120);
  assert.equal(call('COMBIN', [5, 2]), 10);
  assert.equal(call('PERMUT', [5, 2]), 20);
});

test('DEGREES(PI) = 180, RADIANS(180) = PI', () => {
  assert.ok(Math.abs(call('DEGREES', [Math.PI]) - 180) < 1e-9);
  assert.ok(Math.abs(call('RADIANS', [180]) - Math.PI) < 1e-9);
});

test('RANDBETWEEN(1, 1) = 1; RAND() in [0,1)', () => {
  assert.equal(call('RANDBETWEEN', [1, 1]), 1);
  const r = call('RAND', []);
  assert.ok(r >= 0 && r < 1);
});

// ============================================================================
// Statistical functions
// ============================================================================

test('COUNTBLANK counts empty cells', () => {
  assert.equal(call('COUNTBLANK', [[1, '', null, 'x']]), 2);
});

test('COUNTIF(range, ">3") counts matching', () => {
  assert.equal(call('COUNTIF', [[1, 2, 3, 4, 5], '>3']), 2);
});

test('COUNTIFS with two criteria', () => {
  const a = [1, 2, 3, 4];
  const b = [10, 20, 30, 40];
  assert.equal(call('COUNTIFS', [a, '>2', b, '<35']), 1); // only (3,30)
});

test('SUMIF(range, ">3") sums matching', () => {
  assert.equal(call('SUMIF', [[1, 2, 3, 4, 5], '>3']), 9);
});

test('SUMIFS with two criteria', () => {
  const a = [1, 2, 3, 4];
  const b = [10, 20, 30, 40];
  assert.equal(call('SUMIFS', [b, a, '>2', b, '<35']), 30);
});

test('AVERAGEIF(range, ">3") averages matching', () => {
  assert.equal(call('AVERAGEIF', [[1, 2, 3, 4, 5], '>3']), 4.5);
});

test('MEDIAN([1, 2, 3, 4]) = 2.5, MEDIAN([1, 2, 3]) = 2', () => {
  assert.equal(call('MEDIAN', [[1, 2, 3, 4]]), 2.5);
  assert.equal(call('MEDIAN', [[1, 2, 3]]), 2);
});

test('MODE([1, 2, 2, 3]) = 2', () => {
  assert.equal(call('MODE', [[1, 2, 2, 3]]), 2);
});

test('STDEV([2, 4, 4, 4, 5, 5, 7, 9]) = 2.138... (sample)', () => {
  const v = call('STDEV', [[2, 4, 4, 4, 5, 5, 7, 9]]);
  assert.ok(Math.abs(v - 2.138089935299395) < 1e-9);
});

test('VAR([2,4,4,4,5,5,7,9]) = 4.571428... (sample variance)', () => {
  const v = call('VAR', [[2, 4, 4, 4, 5, 5, 7, 9]]);
  assert.ok(Math.abs(v - 32 / 7) < 1e-9);
});

test('LARGE([1,3,2], 1) = 3, SMALL([1,3,2], 2) = 2', () => {
  assert.equal(call('LARGE', [[1, 3, 2], 1]), 3);
  assert.equal(call('SMALL', [[1, 3, 2], 2]), 2);
});

test('PERCENTILE([1,2,3,4], 0.5) = 2.5, QUARTILE([1,2,3,4], 1) = 1.75', () => {
  assert.equal(call('PERCENTILE', [[1, 2, 3, 4], 0.5]), 2.5);
  assert.equal(call('QUARTILE', [[1, 2, 3, 4], 1]), 1.75);
});

test('RANK(3, [1,2,3,4]) = 2 (descending)', () => {
  assert.equal(call('RANK', [3, [1, 2, 3, 4]]), 2);
});

test('GEOMEAN(4, 9) = 6, HARMEAN(1, 2, 4) = 12/7', () => {
  assert.ok(Math.abs(call('GEOMEAN', [4, 9]) - 6) < 1e-9);
  assert.ok(Math.abs(call('HARMEAN', [1, 2, 4]) - 12 / 7) < 1e-9);
});

// ============================================================================
// Logical functions
// ============================================================================

test('SWITCH(2, 1, "one", 2, "two", "other") = "two"', () => {
  assert.equal(call('SWITCH', [2, 1, 'one', 2, 'two', 'other']), 'two');
});

test('SWITCH(9, 1, "one", 2, "two", "other") = "other" (default)', () => {
  assert.equal(call('SWITCH', [9, 1, 'one', 2, 'two', 'other']), 'other');
});

test('SWITCH with no match and no default = #N/A', () => {
  assert.equal(call('SWITCH', [9, 1, 'one', 2, 'two']), naError());
});

test('XOR(TRUE, FALSE) = TRUE, XOR(TRUE, TRUE) = FALSE, XOR(TRUE, TRUE, TRUE) = TRUE', () => {
  assert.equal(call('XOR', [true, false]), true);
  assert.equal(call('XOR', [true, true]), false);
  assert.equal(call('XOR', [true, true, true]), true);
});

test('IFNA(#N/A, "fallback") = "fallback", IFNA(5, "fallback") = 5', () => {
  assert.equal(call('IFNA', [naError(), 'fallback']), 'fallback');
  assert.equal(call('IFNA', [5, 'fallback']), 5);
});

test('TRUE() = true, FALSE() = false, ISLOGICAL(TRUE) = true, ISTEXT("a") = true', () => {
  assert.equal(call('TRUE', []), true);
  assert.equal(call('FALSE', []), false);
  assert.equal(call('ISLOGICAL', [true]), true);
  assert.equal(call('ISTEXT', ['a']), true);
  assert.equal(call('ISNONTEXT', [5]), true);
});

// ============================================================================
// Text functions
// ============================================================================

test('CONCAT("a", "b", 1) = "ab1"', () => {
  assert.equal(call('CONCAT', ['a', 'b', 1]), 'ab1');
});

test('TEXTJOIN("-", TRUE, "a", "", "b") = "a-b"', () => {
  assert.equal(call('TEXTJOIN', ['-', true, 'a', '', 'b']), 'a-b');
});

test('LEFT("hello", 2) = "he", RIGHT("hello", 2) = "lo", MID("hello", 2, 3) = "ell"', () => {
  assert.equal(call('LEFT', ['hello', 2]), 'he');
  assert.equal(call('RIGHT', ['hello', 2]), 'lo');
  assert.equal(call('MID', ['hello', 2, 3]), 'ell');
});

test('LEN("hello") = 5, TRIM("  a  b ") = "a b"', () => {
  assert.equal(call('LEN', ['hello']), 5);
  assert.equal(call('TRIM', ['  a  b ']), 'a b');
});

test('UPPER("abc") = "ABC", LOWER("ABC") = "abc"', () => {
  assert.equal(call('UPPER', ['abc']), 'ABC');
  assert.equal(call('LOWER', ['ABC']), 'abc');
});

test('FIND("l", "hello") = 3, SEARCH("L", "hello") = 3 (case-insensitive)', () => {
  assert.equal(call('FIND', ['l', 'hello']), 3);
  assert.equal(call('SEARCH', ['L', 'hello']), 3);
});

test('SUBSTITUTE("aaa", "a", "b", 2) = "aba"', () => {
  assert.equal(call('SUBSTITUTE', ['aaa', 'a', 'b', 2]), 'aba');
});

test('REPT("ab", 3) = "ababab", EXACT("a", "A") = false', () => {
  assert.equal(call('REPT', ['ab', 3]), 'ababab');
  assert.equal(call('EXACT', ['a', 'A']), false);
});

test('VALUE("42") = 42, TEXT(3.14159, "0.00") = "3.14"', () => {
  assert.equal(call('VALUE', ['42']), 42);
  assert.equal(call('TEXT', [3.14159, '0.00']), '3.14');
});

// ============================================================================
// Error handling for invalid inputs (observable exact results)
// ============================================================================

test('SQRT(-1) = #VALUE!', () => {
  assert.equal(call('SQRT', [-1]), valueError());
});

test('MOD(10, 0) = #DIV/0!', () => {
  assert.equal(call('MOD', [10, 0]), divByZero());
});

test('AVERAGE of no numbers = #DIV/0!', () => {
  assert.equal(call('AVERAGE', [['text']]), divByZero());
});

test('IFS with no matching condition = #N/A', () => {
  assert.equal(call('IFS', [false, 'a', false, 'b']), naError());
});

test('LN(0) = #VALUE!, LOG10(-5) = #VALUE!', () => {
  assert.equal(call('LN', [0]), valueError());
  assert.equal(call('LOG10', [-5]), valueError());
});

test('FACT(-1) = #VALUE!, COMBIN(2, 5) = #VALUE!', () => {
  assert.equal(call('FACT', [-1]), valueError());
  assert.equal(call('COMBIN', [2, 5]), valueError());
});

test('LARGE out-of-range k = #N/A', () => {
  assert.equal(call('LARGE', [[1, 2], 5]), naError());
});

test('VALUE("not a number") = #VALUE!', () => {
  assert.equal(call('VALUE', ['not a number']), valueError());
});

test('error propagation: SUM(1, #DIV/0!) = #DIV/0!', () => {
  const result = call('SUM', [1, divByZero()]);
  assert.ok(isError(result));
  assert.equal(result, divByZero());
});

test('IFERROR(#VALUE!, "ok") = "ok"', () => {
  assert.equal(call('IFERROR', [valueError(), 'ok']), 'ok');
});

// ============================================================================
// All 60+ required functions are callable via the registry
// ============================================================================

test('all required function names are registered', () => {
  const required = [
    'SUM', 'AVERAGE', 'COUNT', 'COUNTA', 'MIN', 'MAX', 'IF', 'IFS', 'AND', 'OR', 'NOT',
    'ROUND', 'ABS', 'SQRT', 'POWER', 'MOD', 'TRUNC', 'INT', 'SIGN',
    'COUNTBLANK', 'COUNTIF', 'COUNTIFS',
    'SWITCH', 'XOR', 'IFERROR', 'IFNA',
    'CONCAT', 'TEXTJOIN', 'LEFT', 'RIGHT', 'MID', 'LEN', 'TRIM', 'UPPER', 'LOWER',
  ];
  for (const name of required) {
    assert.ok(hasFunction(registry, name), `missing function ${name}`);
  }
});
