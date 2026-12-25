// @ts-nocheck
/**
 * Tests for core spreadsheet functions (US0024).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';
import { registerCoreFunctions } from '../../src/functions/core.ts';
import { divByZero, valueError, naError, isError } from '../../src/functions/errors.ts';
import type { EvalContext } from '../../src/formula/evaluator.ts';

function makeContext(): EvalContext {
  return {
    workbook: { getSheet: () => undefined },
    currentSheet: 'Sheet1',
    currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
    functionRegistry: new FunctionRegistry(),
    dependencyGraph: { addEdge: () => {}, getDependents: () => new Set(), getDependencies: () => [], detectCycle: () => null },
  };
}

const registry = new FunctionRegistry();
registerCoreFunctions(registry);
const context = makeContext();

function call(name: string, args: any[]): any {
  const fn = registry.get(name);
  if (!fn) throw new Error(`Function ${name} not registered`);
  return fn(args, context);
}

// ============================================================================
// SUM Tests
// ============================================================================

test('SUM([1,2,3]) = 6', () => {
  assert.equal(call('SUM', [1, 2, 3]), 6);
});

test('SUM([1, "text", 3]) = 4 (ignores text)', () => {
  assert.equal(call('SUM', [1, 'text', 3]), 4);
});

test('SUM([]) = 0 (empty range)', () => {
  assert.equal(call('SUM', []), 0);
});

test('SUM propagates error', () => {
  assert.equal(call('SUM', [1, divByZero(), 3]), divByZero());
});

// ============================================================================
// AVERAGE Tests
// ============================================================================

test('AVERAGE([2,4]) = 3', () => {
  assert.equal(call('AVERAGE', [2, 4]), 3);
});

test('AVERAGE([1, "text"]) = 1 (ignores text)', () => {
  assert.equal(call('AVERAGE', [1, 'text']), 1);
});

test('AVERAGE([]) = #DIV/0!', () => {
  assert.equal(call('AVERAGE', []), divByZero());
});

test('AVERAGE propagates error', () => {
  assert.equal(call('AVERAGE', [1, valueError()]), valueError());
});

// ============================================================================
// COUNT Tests
// ============================================================================

test('COUNT([1, 2, 3]) = 3', () => {
  assert.equal(call('COUNT', [1, 2, 3]), 3);
});

test('COUNT([1, "text", 3]) = 2 (counts only numbers)', () => {
  assert.equal(call('COUNT', [1, 'text', 3]), 2);
});

test('COUNT([true, false]) = 0 (booleans not counted as numbers)', () => {
  assert.equal(call('COUNT', [true, false]), 0);
});

test('COUNT([]) = 0', () => {
  assert.equal(call('COUNT', []), 0);
});

// ============================================================================
// COUNTA Tests
// ============================================================================

test('COUNTA([1, "text", 3]) = 3 (counts non-blank)', () => {
  assert.equal(call('COUNTA', [1, 'text', 3]), 3);
});

test('COUNTA([1, "", 3]) = 2 (empty string is blank)', () => {
  assert.equal(call('COUNTA', [1, '', 3]), 2);
});

test('COUNTA([null, undefined, "x"]) = 1', () => {
  assert.equal(call('COUNTA', [null, undefined, 'x']), 1);
});

test('COUNTA([]) = 0', () => {
  assert.equal(call('COUNTA', []), 0);
});

// ============================================================================
// MIN/MAX Tests
// ============================================================================

test('MIN([5, 2, 8]) = 2', () => {
  assert.equal(call('MIN', [5, 2, 8]), 2);
});

test('MIN([1, "text", 3]) = 1 (ignores text)', () => {
  assert.equal(call('MIN', [1, 'text', 3]), 1);
});

test('MIN([]) = 0', () => {
  assert.equal(call('MIN', []), 0);
});

test('MAX([5, 2, 8]) = 8', () => {
  assert.equal(call('MAX', [5, 2, 8]), 8);
});

test('MAX([1, "text", 3]) = 3 (ignores text)', () => {
  assert.equal(call('MAX', [1, 'text', 3]), 3);
});

test('MAX([]) = 0', () => {
  assert.equal(call('MAX', []), 0);
});

// ============================================================================
// ABS Tests
// ============================================================================

test('ABS(-5) = 5', () => {
  assert.equal(call('ABS', [-5]), 5);
});

test('ABS(3.14) = 3.14', () => {
  assert.equal(call('ABS', [3.14]), 3.14);
});

// ============================================================================
// SQRT Tests
// ============================================================================

test('SQRT(16) = 4', () => {
  assert.equal(call('SQRT', [16]), 4);
});

test('SQRT(-1) = #VALUE!', () => {
  assert.equal(call('SQRT', [-1]), valueError());
});

// ============================================================================
// POWER Tests
// ============================================================================

test('POWER(2, 3) = 8', () => {
  assert.equal(call('POWER', [2, 3]), 8);
});

test('POWER(5, 0) = 1', () => {
  assert.equal(call('POWER', [5, 0]), 1);
});

test('POWER(4, 0.5) = 2', () => {
  assert.equal(call('POWER', [4, 0.5]), 2);
});

// ============================================================================
// MOD Tests
// ============================================================================

test('MOD(10, 3) = 1', () => {
  assert.equal(call('MOD', [10, 3]), 1);
});

test('MOD(10, 0) = #DIV/0!', () => {
  assert.equal(call('MOD', [10, 0]), divByZero());
});

// ============================================================================
// ROUND Tests (round-half-away-from-zero)
// ============================================================================

test('ROUND(3.14159, 2) = 3.14', () => {
  assert.equal(call('ROUND', [3.14159, 2]), 3.14);
});

test('ROUND(3.14159, 0) = 3', () => {
  assert.equal(call('ROUND', [3.14159, 0]), 3);
});

test('ROUND(2.5, 0) = 3 (away from zero)', () => {
  assert.equal(call('ROUND', [2.5, 0]), 3);
});

test('ROUND(-2.5, 0) = -3 (away from zero)', () => {
  assert.equal(call('ROUND', [-2.5, 0]), -3);
});

test('ROUND(2.4, 0) = 2', () => {
  assert.equal(call('ROUND', [2.4, 0]), 2);
});

test('ROUND(1.234, 1) = 1.2', () => {
  assert.equal(call('ROUND', [1.234, 1]), 1.2);
});

test('ROUND(1.234) = 1 (default digits=0)', () => {
  assert.equal(call('ROUND', [1.234]), 1);
});

// ============================================================================
// IF Tests (lazy evaluation - only chosen branch evaluated)
// ============================================================================

test('IF(TRUE, "yes", "no") = "yes"', () => {
  assert.equal(call('IF', [true, 'yes', 'no']), 'yes');
});

test('IF(FALSE, "yes", "no") = "no"', () => {
  assert.equal(call('IF', [false, 'yes', 'no']), 'no');
});

test('IF(1, "pos", "neg") = "pos" (non-zero is true)', () => {
  assert.equal(call('IF', [1, 'pos', 'neg']), 'pos');
});

test('IF(0, "pos", "neg") = "neg" (zero is false)', () => {
  assert.equal(call('IF', [0, 'pos', 'neg']), 'neg');
});

test('IF(1>0, "pos", "neg") = "pos"', () => {
  assert.equal(call('IF', [true, 'pos', 'neg']), 'pos');
});

// ============================================================================
// IFS Tests
// ============================================================================

test('IFS(1>2, "a", 2>1, "b") = "b"', () => {
  assert.equal(call('IFS', [false, 'a', true, 'b']), 'b');
});

test('IFS(false, "a", false, "b", true, "c") = "c"', () => {
  assert.equal(call('IFS', [false, 'a', false, 'b', true, 'c']), 'c');
});

test('IFS(false, "a", false, "b") = #N/A (no match)', () => {
  assert.equal(call('IFS', [false, 'a', false, 'b']), naError());
});

// ============================================================================
// AND Tests (short-circuit)
// ============================================================================

test('AND(TRUE, FALSE) = FALSE', () => {
  assert.equal(call('AND', [true, false]), false);
});

test('AND(TRUE, TRUE) = TRUE', () => {
  assert.equal(call('AND', [true, true]), true);
});

test('AND(FALSE, TRUE) = FALSE (short-circuit)', () => {
  assert.equal(call('AND', [false, true]), false);
});

test('AND(1, 2, 3) = TRUE (non-zero numbers are true)', () => {
  assert.equal(call('AND', [1, 2, 3]), true);
});

test('AND(1, 0, 3) = FALSE', () => {
  assert.equal(call('AND', [1, 0, 3]), false);
});

// ============================================================================
// OR Tests (short-circuit)
// ============================================================================

test('OR(FALSE, TRUE) = TRUE', () => {
  assert.equal(call('OR', [false, true]), true);
});

test('OR(TRUE, FALSE) = TRUE (short-circuit)', () => {
  assert.equal(call('OR', [true, false]), true);
});

test('OR(FALSE, FALSE) = FALSE', () => {
  assert.equal(call('OR', [false, false]), false);
});

test('OR(0, 0, 1) = TRUE', () => {
  assert.equal(call('OR', [0, 0, 1]), true);
});

// ============================================================================
// NOT Tests
// ============================================================================

test('NOT(TRUE) = FALSE', () => {
  assert.equal(call('NOT', [true]), false);
});

test('NOT(FALSE) = TRUE', () => {
  assert.equal(call('NOT', [false]), true);
});

test('NOT(1) = FALSE', () => {
  assert.equal(call('NOT', [1]), false);
});

test('NOT(0) = TRUE', () => {
  assert.equal(call('NOT', [0]), true);
});

// ============================================================================
// IFERROR Tests
// ============================================================================

test('IFERROR(#DIV/0!, 0) = 0', () => {
  assert.equal(call('IFERROR', [divByZero(), 0]), 0);
});

test('IFERROR(5, 0) = 5 (no error returns value)', () => {
  assert.equal(call('IFERROR', [5, 0]), 5);
});

test('IFERROR(#VALUE!, "fallback") = "fallback"', () => {
  assert.equal(call('IFERROR', [valueError(), 'fallback']), 'fallback');
});

test('IFERROR(#N/A, "") = "" (default fallback is empty)', () => {
  assert.equal(call('IFERROR', [naError()]), '');
});

// ============================================================================
// ISERROR Tests
// ============================================================================

test('ISERROR(#DIV/0!) = TRUE', () => {
  assert.equal(call('ISERROR', [divByZero()]), true);
});

test('ISERROR(#VALUE!) = TRUE', () => {
  assert.equal(call('ISERROR', [valueError()]), true);
});

test('ISERROR(#N/A) = TRUE', () => {
  assert.equal(call('ISERROR', [naError()]), true);
});

test('ISERROR(5) = FALSE', () => {
  assert.equal(call('ISERROR', [5]), false);
});

test('ISERROR("text") = FALSE', () => {
  assert.equal(call('ISERROR', ['text']), false);
});

// ============================================================================
// ISBLANK Tests
// ============================================================================

test('ISBLANK("") = TRUE', () => {
  assert.equal(call('ISBLANK', ['']), true);
});

test('ISBLANK(null) = TRUE', () => {
  assert.equal(call('ISBLANK', [null]), true);
});

test('ISBLANK(undefined) = TRUE', () => {
  assert.equal(call('ISBLANK', [undefined]), true);
});

test('ISBLANK(0) = FALSE', () => {
  assert.equal(call('ISBLANK', [0]), false);
});

test('ISBLANK("text") = FALSE', () => {
  assert.equal(call('ISBLANK', ['text']), false);
});

// ============================================================================
// ISNUMBER Tests
// ============================================================================

test('ISNUMBER(5) = TRUE', () => {
  assert.equal(call('ISNUMBER', [5]), true);
});

test('ISNUMBER(3.14) = TRUE', () => {
  assert.equal(call('ISNUMBER', [3.14]), true);
});

test('ISNUMBER("5") = FALSE (string not number)', () => {
  assert.equal(call('ISNUMBER', ['5']), false);
});

test('ISNUMBER(true) = FALSE (boolean not number)', () => {
  assert.equal(call('ISNUMBER', [true]), false);
});

test('ISNUMBER(#DIV/0!) = FALSE (error not number)', () => {
  assert.equal(call('ISNUMBER', [divByZero()]), false);
});

// ============================================================================
// NA Tests
// ============================================================================

test('NA() = #N/A', () => {
  assert.equal(call('NA', []), naError());
});

// ============================================================================
// Error Propagation Tests
// ============================================================================

test('SUM with error argument propagates error', () => {
  assert.equal(call('SUM', [1, divByZero(), 3]), divByZero());
});

test('AVERAGE with error argument propagates error', () => {
  assert.equal(call('AVERAGE', [1, valueError()]), valueError());
});

test('MIN with error argument propagates error', () => {
  assert.equal(call('MIN', [1, naError()]), naError());
});

test('ROUND with error argument propagates error', () => {
  assert.equal(call('ROUND', [divByZero(), 2]), divByZero());
});

test('IFERROR does NOT propagate error (catches it)', () => {
  assert.equal(call('IFERROR', [divByZero(), 0]), 0);
});

test('ISERROR does NOT propagate error (checks it)', () => {
  assert.equal(call('ISERROR', [divByZero()]), true);
});

// ============================================================================
// Arithmetic Operator Tests (via evaluator would be better, but test basics)
// ============================================================================

test('Division by zero yields #DIV/0!', () => {
  // This is tested via evaluator, but we can test the error constant
  assert.equal(divByZero(), '#DIV/0!');
});

test('Invalid operation yields #VALUE!', () => {
  assert.equal(valueError(), '#VALUE!');
});

test('NA() yields #N/A', () => {
  assert.equal(naError(), '#N/A');
});