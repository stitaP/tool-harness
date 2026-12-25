// @ts-nocheck
/**
 * Tests for lookup and text functions (US0025).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';
import { registerLookupTextFunctions } from '../../src/functions/lookup_text.ts';
import { valueError, naError, refError, isError } from '../../src/functions/errors.ts';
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
registerLookupTextFunctions(registry);
const context = makeContext();

function call(name: string, args: any[]): any {
  const fn = registry.get(name);
  if (!fn) throw new Error(`Function ${name} not registered`);
  return fn(args, context);
}

// ============================================================================
// VLOOKUP Tests
// ============================================================================

test('VLOOKUP exact match - basic', () => {
  const table = [[1, 'a'], [2, 'b'], [3, 'c']];
  assert.equal(call('VLOOKUP', [2, table, 2, false]), 'b');
});

test('VLOOKUP exact match - first row', () => {
  const table = [[1, 'a'], [2, 'b'], [3, 'c']];
  assert.equal(call('VLOOKUP', [1, table, 2, false]), 'a');
});

test('VLOOKUP exact match - last row', () => {
  const table = [[1, 'a'], [2, 'b'], [3, 'c']];
  assert.equal(call('VLOOKUP', [3, table, 2, false]), 'c');
});

test('VLOOKUP exact match - not found returns #N/A', () => {
  const table = [[1, 'a'], [2, 'b'], [3, 'c']];
  assert.equal(call('VLOOKUP', [4, table, 2, false]), naError());
});

test('VLOOKUP exact match - string lookup', () => {
  const table = [['x', 10], ['y', 20], ['z', 30]];
  assert.equal(call('VLOOKUP', ['y', table, 2, false]), 20);
});

test('VLOOKUP exact match - column index 1 returns first column', () => {
  const table = [[1, 'a'], [2, 'b'], [3, 'c']];
  assert.equal(call('VLOOKUP', [2, table, 1, false]), 2);
});

test('VLOOKUP exact match - column index out of range returns #REF!', () => {
  const table = [[1, 'a'], [2, 'b'], [3, 'c']];
  assert.equal(call('VLOOKUP', [2, table, 3, false]), refError());
});

test('VLOOKUP exact match - column index 0 returns #REF!', () => {
  const table = [[1, 'a'], [2, 'b'], [3, 'c']];
  assert.equal(call('VLOOKUP', [2, table, 0, false]), refError());
});

test('VLOOKUP approximate match - basic', () => {
  const table = [[1, 'a'], [3, 'b'], [5, 'c']];
  // 2 is between 1 and 3, so returns 'a' (largest <= 2)
  assert.equal(call('VLOOKUP', [2, table, 2, true]), 'a');
});

test('VLOOKUP approximate match - exact value', () => {
  const table = [[1, 'a'], [3, 'b'], [5, 'c']];
  assert.equal(call('VLOOKUP', [3, table, 2, true]), 'b');
});

test('VLOOKUP approximate match - larger than all', () => {
  const table = [[1, 'a'], [3, 'b'], [5, 'c']];
  assert.equal(call('VLOOKUP', [10, table, 2, true]), 'c');
});

test('VLOOKUP approximate match - smaller than all returns #N/A', () => {
  const table = [[1, 'a'], [3, 'b'], [5, 'c']];
  assert.equal(call('VLOOKUP', [0, table, 2, true]), naError());
});

test('VLOOKUP default range_lookup is TRUE (approximate)', () => {
  const table = [[1, 'a'], [3, 'b'], [5, 'c']];
  assert.equal(call('VLOOKUP', [2, table, 2]), 'a'); // No 4th arg = approximate
});

test('VLOOKUP with 0 as FALSE', () => {
  const table = [[1, 'a'], [2, 'b'], [3, 'c']];
  assert.equal(call('VLOOKUP', [2, table, 2, 0]), 'b');
});

test('VLOOKUP with 1 as TRUE', () => {
  const table = [[1, 'a'], [3, 'b'], [5, 'c']];
  assert.equal(call('VLOOKUP', [2, table, 2, 1]), 'a');
});

test('VLOOKUP empty table returns #N/A', () => {
  assert.equal(call('VLOOKUP', [1, [], 2, false]), naError());
});

test('VLOOKUP propagates error', () => {
  const table = [[1, 'a'], [2, 'b']];
  assert.equal(call('VLOOKUP', [valueError(), table, 2, false]), valueError());
});

// ============================================================================
// HLOOKUP Tests
// ============================================================================

test('HLOOKUP exact match - basic', () => {
  const table = [[1, 2, 3], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [2, table, 2, false]), 'b');
});

test('HLOOKUP exact match - first column', () => {
  const table = [[1, 2, 3], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [1, table, 2, false]), 'a');
});

test('HLOOKUP exact match - last column', () => {
  const table = [[1, 2, 3], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [3, table, 2, false]), 'c');
});

test('HLOOKUP exact match - not found returns #N/A', () => {
  const table = [[1, 2, 3], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [4, table, 2, false]), naError());
});

test('HLOOKUP exact match - row index 1 returns header row', () => {
  const table = [[1, 2, 3], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [2, table, 1, false]), 2);
});

test('HLOOKUP exact match - row index out of range returns #REF!', () => {
  const table = [[1, 2, 3], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [2, table, 3, false]), refError());
});

test('HLOOKUP approximate match - basic', () => {
  const table = [[1, 3, 5], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [2, table, 2, true]), 'a');
});

test('HLOOKUP approximate match - exact value', () => {
  const table = [[1, 3, 5], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [3, table, 2, true]), 'b');
});

test('HLOOKUP approximate match - larger than all', () => {
  const table = [[1, 3, 5], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [10, table, 2, true]), 'c');
});

test('HLOOKUP approximate match - smaller than all returns #N/A', () => {
  const table = [[1, 3, 5], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [0, table, 2, true]), naError());
});

test('HLOOKUP default range_lookup is TRUE', () => {
  const table = [[1, 3, 5], ['a', 'b', 'c']];
  assert.equal(call('HLOOKUP', [2, table, 2]), 'a');
});

test('HLOOKUP empty table returns #N/A', () => {
  assert.equal(call('HLOOKUP', [1, [], 2, false]), naError());
});

// ============================================================================
// XLOOKUP Tests
// ============================================================================

test('XLOOKUP basic exact match (match_mode=0 default)', () => {
  assert.equal(call('XLOOKUP', [2, [1, 2, 3], ['a', 'b', 'c']]), 'b');
});

test('XLOOKUP exact match with if_not_found', () => {
  assert.equal(call('XLOOKUP', [4, [1, 2, 3], ['a', 'b', 'c'], 'not found']), 'not found');
});

test('XLOOKUP exact match returns if_not_found when not found', () => {
  assert.equal(call('XLOOKUP', [5, [1, 2, 3], ['a', 'b', 'c'], 'missing']), 'missing');
});

test('XLOOKUP match_mode=0 explicit', () => {
  assert.equal(call('XLOOKUP', [2, [1, 2, 3], ['a', 'b', 'c'], 'nf', 0]), 'b');
});

test('XLOOKUP match_mode=-1 (exact or next smaller)', () => {
  // 2.5 -> next smaller is 2 -> 'b'
  assert.equal(call('XLOOKUP', [2.5, [1, 2, 3], ['a', 'b', 'c'], 'nf', -1]), 'b');
});

test('XLOOKUP match_mode=-1 exact match', () => {
  assert.equal(call('XLOOKUP', [2, [1, 2, 3], ['a', 'b', 'c'], 'nf', -1]), 'b');
});

test('XLOOKUP match_mode=-1 smaller than all returns if_not_found', () => {
  assert.equal(call('XLOOKUP', [0, [1, 2, 3], ['a', 'b', 'c'], 'nf', -1]), 'nf');
});

test('XLOOKUP match_mode=1 (exact or next larger)', () => {
  // 2.5 -> next larger is 3 -> 'c'
  assert.equal(call('XLOOKUP', [2.5, [1, 2, 3], ['a', 'b', 'c'], 'nf', 1]), 'c');
});

test('XLOOKUP match_mode=1 exact match', () => {
  assert.equal(call('XLOOKUP', [2, [1, 2, 3], ['a', 'b', 'c'], 'nf', 1]), 'b');
});

test('XLOOKUP match_mode=1 larger than all returns if_not_found', () => {
  assert.equal(call('XLOOKUP', [5, [1, 2, 3], ['a', 'b', 'c'], 'nf', 1]), 'nf');
});

test('XLOOKUP search_mode=1 (first-to-last default)', () => {
  // With duplicates, returns first match
  assert.equal(call('XLOOKUP', [2, [1, 2, 2, 3], ['a', 'b', 'c', 'd']]), 'b');
});

test('XLOOKUP search_mode=-1 (last-to-first)', () => {
  // With duplicates, returns last match
  assert.equal(call('XLOOKUP', [2, [1, 2, 2, 3], ['a', 'b', 'c', 'd'], 'nf', 0, -1]), 'c');
});

test('XLOOKUP search_mode=2 (binary search ascending)', () => {
  assert.equal(call('XLOOKUP', [2, [1, 2, 3], ['a', 'b', 'c'], 'nf', 0, 2]), 'b');
});

test('XLOOKUP search_mode=-2 (binary search descending)', () => {
  assert.equal(call('XLOOKUP', [2, [3, 2, 1], ['a', 'b', 'c'], 'nf', 0, -2]), 'b');
});

test('XLOOKUP match_mode=2 (wildcard)', () => {
  assert.equal(call('XLOOKUP', ['ab*', ['abc', 'def', 'abx'], [1, 2, 3], 'nf', 2]), 1);
  assert.equal(call('XLOOKUP', ['?bc', ['abc', 'def', 'abx'], [1, 2, 3], 'nf', 2]), 1);
});

test('XLOOKUP different sized arrays returns #VALUE!', () => {
  assert.equal(call('XLOOKUP', [1, [1, 2], ['a']]), valueError());
});

test('XLOOKUP empty lookup array returns if_not_found', () => {
  assert.equal(call('XLOOKUP', [1, [], [], 'empty']), 'empty');
});

test('XLOOKUP string lookup', () => {
  assert.equal(call('XLOOKUP', ['y', ['x', 'y', 'z'], [10, 20, 30]]), 20);
});

test('XLOOKUP default if_not_found is #N/A', () => {
  assert.equal(call('XLOOKUP', [5, [1, 2, 3], ['a', 'b', 'c']]), naError());
});

// ============================================================================
// INDEX Tests
// ============================================================================

test('INDEX 2D array - basic', () => {
  const arr = [[1, 2], [3, 4]];
  assert.equal(call('INDEX', [arr, 1, 1]), 1);
  assert.equal(call('INDEX', [arr, 1, 2]), 2);
  assert.equal(call('INDEX', [arr, 2, 1]), 3);
  assert.equal(call('INDEX', [arr, 2, 2]), 4);
});

test('INDEX 2D array - default column is 1', () => {
  const arr = [[1, 2], [3, 4]];
  assert.equal(call('INDEX', [arr, 2]), 3);
});

test('INDEX row out of range returns #REF!', () => {
  const arr = [[1, 2], [3, 4]];
  assert.equal(call('INDEX', [arr, 3, 1]), refError());
});

test('INDEX column out of range returns #REF!', () => {
  const arr = [[1, 2], [3, 4]];
  assert.equal(call('INDEX', [arr, 1, 3]), refError());
});

test('INDEX row 0 returns #REF!', () => {
  const arr = [[1, 2], [3, 4]];
  assert.equal(call('INDEX', [arr, 0, 1]), refError());
});

test('INDEX column 0 returns #REF!', () => {
  const arr = [[1, 2], [3, 4]];
  assert.equal(call('INDEX', [arr, 1, 0]), refError());
});

test('INDEX empty array returns #REF!', () => {
  assert.equal(call('INDEX', [[], 1, 1]), refError());
});

test('INDEX single column array', () => {
  const arr = [[1], [2], [3]];
  assert.equal(call('INDEX', [arr, 2, 1]), 2);
});

test('INDEX single row array', () => {
  const arr = [[1, 2, 3]];
  assert.equal(call('INDEX', [arr, 1, 2]), 2);
});

// ============================================================================
// MATCH Tests
// ============================================================================

test('MATCH exact match (match_type=0)', () => {
  assert.equal(call('MATCH', [2, [1, 2, 3], 0]), 2);
  assert.equal(call('MATCH', ['b', ['a', 'b', 'c'], 0]), 2);
});

test('MATCH exact match not found returns #N/A', () => {
  assert.equal(call('MATCH', [4, [1, 2, 3], 0]), naError());
});

test('MATCH match_type=1 (less than, ascending) - exact', () => {
  assert.equal(call('MATCH', [2, [1, 2, 3], 1]), 2);
});

test('MATCH match_type=1 - between values', () => {
  // 2.5 -> largest <= 2.5 is 2 at index 2
  assert.equal(call('MATCH', [2.5, [1, 2, 3], 1]), 2);
});

test('MATCH match_type=1 - larger than all', () => {
  assert.equal(call('MATCH', [5, [1, 2, 3], 1]), 3);
});

test('MATCH match_type=1 - smaller than all returns #N/A', () => {
  assert.equal(call('MATCH', [0, [1, 2, 3], 1]), naError());
});

test('MATCH match_type=-1 (greater than, descending) - exact', () => {
  assert.equal(call('MATCH', [2, [3, 2, 1], -1]), 2);
});

test('MATCH match_type=-1 - between values', () => {
  // 2.5 in descending [3,2,1] -> smallest >= 2.5 is 3 at index 1
  assert.equal(call('MATCH', [2.5, [3, 2, 1], -1]), 1);
});

test('MATCH match_type=-1 - smaller than all', () => {
  assert.equal(call('MATCH', [0, [3, 2, 1], -1]), 3);
});

test('MATCH match_type=-1 - larger than all returns #N/A', () => {
  assert.equal(call('MATCH', [5, [3, 2, 1], -1]), naError());
});

test('MATCH default match_type is 1', () => {
  assert.equal(call('MATCH', [2.5, [1, 2, 3]]), 2);
});

test('MATCH empty array returns #N/A', () => {
  assert.equal(call('MATCH', [1, [], 0]), naError());
});

// ============================================================================
// CONCAT Tests
// ============================================================================

test('CONCAT multiple arguments', () => {
  assert.equal(call('CONCAT', ['a', 'b', 'c']), 'abc');
});

test('CONCAT two arguments', () => {
  assert.equal(call('CONCAT', ['hello', 'world']), 'helloworld');
});

test('CONCAT single argument', () => {
  assert.equal(call('CONCAT', ['single']), 'single');
});

test('CONCAT with numbers', () => {
  assert.equal(call('CONCAT', [1, 2, 3]), '123');
});

test('CONCAT with mixed types', () => {
  assert.equal(call('CONCAT', ['a', 1, true, 'b']), 'a1trueb');
});

test('CONCAT empty string', () => {
  assert.equal(call('CONCAT', ['a', '', 'b']), 'ab');
});

test('CONCAT no arguments returns empty string', () => {
  assert.equal(call('CONCAT', []), '');
});

// ============================================================================
// LEFT Tests
// ============================================================================

test('LEFT basic', () => {
  assert.equal(call('LEFT', ['hello', 2]), 'he');
});

test('LEFT default num_chars=1', () => {
  assert.equal(call('LEFT', ['hello']), 'h');
});

test('LEFT num_chars=0 returns empty', () => {
  assert.equal(call('LEFT', ['hello', 0]), '');
});

test('LEFT num_chars > length returns full string', () => {
  assert.equal(call('LEFT', ['hi', 10]), 'hi');
});

test('LEFT negative num_chars returns #VALUE!', () => {
  assert.equal(call('LEFT', ['hello', -1]), valueError());
});

test('LEFT with number', () => {
  assert.equal(call('LEFT', [12345, 2]), '12');
});

// ============================================================================
// RIGHT Tests
// ============================================================================

test('RIGHT basic', () => {
  assert.equal(call('RIGHT', ['hello', 2]), 'lo');
});

test('RIGHT default num_chars=1', () => {
  assert.equal(call('RIGHT', ['hello']), 'o');
});

test('RIGHT num_chars=0 returns empty', () => {
  assert.equal(call('RIGHT', ['hello', 0]), '');
});

test('RIGHT num_chars > length returns full string', () => {
  assert.equal(call('RIGHT', ['hi', 10]), 'hi');
});

test('RIGHT negative num_chars returns #VALUE!', () => {
  assert.equal(call('RIGHT', ['hello', -1]), valueError());
});

// ============================================================================
// MID Tests
// ============================================================================

test('MID basic', () => {
  assert.equal(call('MID', ['hello', 2, 2]), 'el');
});

test('MID start at 1', () => {
  assert.equal(call('MID', ['hello', 1, 3]), 'hel');
});

test('MID start beyond length returns empty', () => {
  assert.equal(call('MID', ['hi', 5, 2]), '');
});

test('MID num_chars=0 returns empty', () => {
  assert.equal(call('MID', ['hello', 2, 0]), '');
});

test('MID negative start_num returns #VALUE!', () => {
  assert.equal(call('MID', ['hello', -1, 2]), valueError());
});

test('MID start_num=0 returns #VALUE!', () => {
  assert.equal(call('MID', ['hello', 0, 2]), valueError());
});

test('MID negative num_chars returns #VALUE!', () => {
  assert.equal(call('MID', ['hello', 2, -1]), valueError());
});

test('MID extends beyond string length', () => {
  assert.equal(call('MID', ['hello', 4, 10]), 'lo');
});

// ============================================================================
// LEN Tests
// ============================================================================

test('LEN basic', () => {
  assert.equal(call('LEN', ['hello']), 5);
});

test('LEN empty string', () => {
  assert.equal(call('LEN', ['']), 0);
});

test('LEN number', () => {
  assert.equal(call('LEN', [12345]), 5);
});

test('LEN with spaces', () => {
  assert.equal(call('LEN', ['hello world']), 11);
});

// ============================================================================
// UPPER Tests
// ============================================================================

test('UPPER basic', () => {
  assert.equal(call('UPPER', ['hello']), 'HELLO');
});

test('UPPER already uppercase', () => {
  assert.equal(call('UPPER', ['HELLO']), 'HELLO');
});

test('UPPER mixed case', () => {
  assert.equal(call('UPPER', ['HeLlO']), 'HELLO');
});

test('UPPER with numbers and symbols', () => {
  assert.equal(call('UPPER', ['a1b2!@#']), 'A1B2!@#');
});

// ============================================================================
// LOWER Tests
// ============================================================================

test('LOWER basic', () => {
  assert.equal(call('LOWER', ['HELLO']), 'hello');
});

test('LOWER already lowercase', () => {
  assert.equal(call('LOWER', ['hello']), 'hello');
});

test('LOWER mixed case', () => {
  assert.equal(call('LOWER', ['HeLlO']), 'hello');
});

test('LOWER with numbers and symbols', () => {
  assert.equal(call('LOWER', ['A1B2!@#']), 'a1b2!@#');
});

// ============================================================================
// TRIM Tests
// ============================================================================

test('TRIM leading and trailing spaces', () => {
  assert.equal(call('TRIM', ['  hello  ']), 'hello');
});

test('TRIM multiple internal spaces', () => {
  assert.equal(call('TRIM', ['hello   world']), 'hello world');
});

test('TRIM tabs and newlines', () => {
  assert.equal(call('TRIM', ['\thello\nworld\t']), 'hello world');
});

test('TRIM no extra spaces', () => {
  assert.equal(call('TRIM', ['hello world']), 'hello world');
});

test('TRIM empty string', () => {
  assert.equal(call('TRIM', ['']), '');
});

test('TRIM only spaces', () => {
  assert.equal(call('TRIM', ['   ']), '');
});

// ============================================================================
// TEXT Tests
// ============================================================================

test('TEXT number with decimal format', () => {
  assert.equal(call('TEXT', [1234.5, '#,##0.00']), '1,234.50');
});

test('TEXT number with fixed decimals', () => {
  assert.equal(call('TEXT', [3.14159, '0.00']), '3.14');
});

test('TEXT number with no decimals', () => {
  assert.equal(call('TEXT', [3.14159, '0']), '3');
});

test('TEXT number with thousands separator', () => {
  assert.equal(call('TEXT', [1000000, '#,##0']), '1,000,000');
});

test('TEXT percentage format', () => {
  assert.equal(call('TEXT', [0.123, '0%']), '12%');
});

test('TEXT percentage with decimals', () => {
  assert.equal(call('TEXT', [0.1234, '0.00%']), '12.34%');
});

test('TEXT date format - mmm dd, yyyy', () => {
  const date = new Date(2024, 0, 15); // Jan 15, 2024
  assert.equal(call('TEXT', [date, 'mmm dd, yyyy']), 'Jan 15, 2024');
});

test('TEXT date format - mmmm d, yyyy', () => {
  const date = new Date(2024, 0, 15);
  assert.equal(call('TEXT', [date, 'mmmm d, yyyy']), 'January 15, 2024');
});

test('TEXT date format - dd/mm/yyyy', () => {
  const date = new Date(2024, 0, 15);
  assert.equal(call('TEXT', [date, 'dd/mm/yyyy']), '15/01/2024');
});

test('TEXT date format - m/d/yy', () => {
  const date = new Date(2024, 0, 15);
  assert.equal(call('TEXT', [date, 'm/d/yy']), '1/15/24');
});

test('TEXT time format - hh:mm:ss', () => {
  const date = new Date(2024, 0, 15, 14, 30, 45);
  assert.equal(call('TEXT', [date, 'hh:mm:ss']), '02:30:45');
});

test('TEXT time format - h:mm AM/PM', () => {
  const date = new Date(2024, 0, 15, 14, 30, 45);
  assert.equal(call('TEXT', [date, 'h:mm AM/PM']), '2:30 PM');
});

test('TEXT time format - HH:mm (24-hour)', () => {
  const date = new Date(2024, 0, 15, 14, 30, 45);
  assert.equal(call('TEXT', [date, 'HH:mm']), '14:30');
});

test('TEXT scientific notation', () => {
  assert.equal(call('TEXT', [1234.5, '0.00E+00']), '1.23E+03');
});

test('TEXT negative number', () => {
  assert.equal(call('TEXT', [-1234.5, '#,##0.00']), '-1,234.50');
});

test('TEXT zero', () => {
  assert.equal(call('TEXT', [0, '0.00']), '0.00');
});

test('TEXT string value', () => {
  assert.equal(call('TEXT', ['hello', '@']), 'hello');
});

test('TEXT boolean', () => {
  assert.equal(call('TEXT', [true, 'General']), 'TRUE');
});

test('TEXT missing format returns value as string', () => {
  assert.equal(call('TEXT', [123, '']), '123');
});

// ============================================================================
// Error propagation tests
// ============================================================================

test('VLOOKUP propagates error in lookup_value', () => {
  assert.equal(call('VLOOKUP', [valueError(), [[1,'a']], 2, false]), valueError());
});

test('HLOOKUP propagates error', () => {
  assert.equal(call('HLOOKUP', [valueError(), [[1],['a']], 2, false]), valueError());
});

test('XLOOKUP propagates error', () => {
  assert.equal(call('XLOOKUP', [valueError(), [1], ['a']]), valueError());
});

test('INDEX propagates error', () => {
  assert.equal(call('INDEX', [valueError(), 1, 1]), valueError());
});

test('MATCH propagates error', () => {
  assert.equal(call('MATCH', [valueError(), [1], 0]), valueError());
});

test('CONCAT propagates error', () => {
  assert.equal(call('CONCAT', ['a', valueError()]), valueError());
});

test('LEFT propagates error', () => {
  assert.equal(call('LEFT', [valueError(), 1]), valueError());
});

test('RIGHT propagates error', () => {
  assert.equal(call('RIGHT', [valueError(), 1]), valueError());
});

test('MID propagates error', () => {
  assert.equal(call('MID', [valueError(), 1, 1]), valueError());
});

test('LEN propagates error', () => {
  assert.equal(call('LEN', [valueError()]), valueError());
});

test('UPPER propagates error', () => {
  assert.equal(call('UPPER', [valueError()]), valueError());
});

test('LOWER propagates error', () => {
  assert.equal(call('LOWER', [valueError()]), valueError());
});

test('TRIM propagates error', () => {
  assert.equal(call('TRIM', [valueError()]), valueError());
});

test('TEXT propagates error', () => {
  assert.equal(call('TEXT', [valueError(), '0']), valueError());
});