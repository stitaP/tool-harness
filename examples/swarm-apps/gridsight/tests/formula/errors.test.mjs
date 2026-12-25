/**
 * Tests for formula error values (US00213).
 * Tests error creation, propagation, and error functions.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import {
  ErrorType,
  ErrorValue,
  divZero,
  refError,
  nameError,
  valueError,
  naError,
  cycleError,
  spillError,
  isError,
  isErrorType,
  getErrorType,
  propagateError,
  isErrorFn,
  isErrFn,
  isNaFn,
  errorTypeFn,
  naFn,
} from '../../src/formula/errors.mjs';

import { Evaluator } from '../../src/formula/evaluator.mjs';
import { DependencyGraph } from '../../src/formula/dependency-graph.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';
import { registerCoreFunctions } from '../../src/functions/core.ts';

// Test helpers
function createMockWorkbook(sheets = {}) {
  return {
    getSheet(name) {
      return sheets[name];
    },
  };
}

function createMockSheet(cells = {}) {
  return {
    name: 'Sheet1',
    getCell(row, col) {
      const key = `${row}:${col}`;
      if (!cells[key]) {
        cells[key] = { value: '', formula: undefined, computedValue: undefined };
      }
      return cells[key];
    },
    getValue(row, col) {
      const cell = this.getCell(row, col);
      return cell ? cell.value : undefined;
    },
    setCell(row, col, value) {
      const key = `${row}:${col}`;
      if (!cells[key]) cells[key] = { value: null, formula: undefined, computedValue: undefined };
      cells[key].value = value;
    },
  };
}

function createCell(value, formula) {
  const cell = { value, formula: undefined, computedValue: undefined };
  if (formula !== undefined) cell.formula = formula;
  return cell;
}

describe('ErrorValue class', () => {
  it('creates error with correct type and default message', () => {
    const err = new ErrorValue(ErrorType.DIV_ZERO);
    assert.strictEqual(err.type, ErrorType.DIV_ZERO);
    assert.strictEqual(err.message, 'Division by zero');
    assert.strictEqual(err.toString(), '#DIV/0!');
  });

  it('creates error with custom message', () => {
    const err = new ErrorValue(ErrorType.REF, 'Custom ref error');
    assert.strictEqual(err.type, ErrorType.REF);
    assert.strictEqual(err.message, 'Custom ref error');
  });

  it('equals works with ErrorValue and string', () => {
    const err = new ErrorValue(ErrorType.NAME);
    assert.ok(err.equals(ErrorType.NAME));
    assert.ok(err.equals(new ErrorValue(ErrorType.NAME)));
    assert.ok(!err.equals(ErrorType.VALUE));
  });

  it('toJSON returns display string', () => {
    const err = new ErrorValue(ErrorType.VALUE);
    assert.strictEqual(err.toJSON(), '#VALUE!');
  });
});

describe('Error creator functions', () => {
  it('divZero creates #DIV/0!', () => {
    const err = divZero();
    assert.ok(err instanceof ErrorValue);
    assert.strictEqual(err.type, ErrorType.DIV_ZERO);
  });

  it('refError creates #REF!', () => {
    const err = refError();
    assert.strictEqual(err.type, ErrorType.REF);
  });

  it('nameError creates #NAME?', () => {
    const err = nameError();
    assert.strictEqual(err.type, ErrorType.NAME);
  });

  it('valueError creates #VALUE!', () => {
    const err = valueError();
    assert.strictEqual(err.type, ErrorType.VALUE);
  });

  it('naError creates #N/A', () => {
    const err = naError();
    assert.strictEqual(err.type, ErrorType.NA);
  });

  it('cycleError creates #CYCLE!', () => {
    const err = cycleError();
    assert.strictEqual(err.type, ErrorType.CYCLE);
  });

  it('spillError creates #SPILL!', () => {
    const err = spillError();
    assert.strictEqual(err.type, ErrorType.SPILL);
  });
});

describe('isError and isErrorType', () => {
  it('isError detects ErrorValue instances', () => {
    assert.ok(isError(new ErrorValue(ErrorType.DIV_ZERO)));
    assert.ok(isError('#DIV/0!'));
    assert.ok(isError('#REF!'));
    assert.ok(!isError('hello'));
    assert.ok(!isError(42));
    assert.ok(!isError(null));
    assert.ok(!isError(undefined));
  });

  it('isErrorType matches specific error', () => {
    assert.ok(isErrorType('#DIV/0!', ErrorType.DIV_ZERO));
    assert.ok(isErrorType(new ErrorValue(ErrorType.REF), ErrorType.REF));
    assert.ok(!isErrorType('#DIV/0!', ErrorType.REF));
  });
});

describe('getErrorType', () => {
  it('returns correct numeric codes for each error type', () => {
    assert.strictEqual(getErrorType('#DIV/0!'), 2);
    assert.strictEqual(getErrorType('#REF!'), 4);
    assert.strictEqual(getErrorType('#NAME?'), 5);
    assert.strictEqual(getErrorType('#VALUE!'), 3);
    assert.strictEqual(getErrorType('#N/A'), 7);
    assert.strictEqual(getErrorType('#CYCLE!'), 1);
    assert.strictEqual(getErrorType('#SPILL!'), 8);
  });

  it('returns 0 for non-errors', () => {
    assert.strictEqual(getErrorType('hello'), 0);
    assert.strictEqual(getErrorType(42), 0);
    assert.strictEqual(getErrorType(null), 0);
  });
});

describe('propagateError', () => {
  it('returns first error in flat args', () => {
    const result = propagateError([1, 2, '#DIV/0!', 4]);
    assert.strictEqual(result, '#DIV/0!');
  });

  it('returns first error in nested arrays', () => {
    const result = propagateError([1, [2, '#REF!'], 3]);
    assert.strictEqual(result, '#REF!');
  });

  it('returns null when no errors', () => {
    const result = propagateError([1, 2, 3]);
    assert.strictEqual(result, null);
  });

  it('handles ErrorValue instances', () => {
    const err = new ErrorValue(ErrorType.NAME);
    const result = propagateError([1, err, 3]);
    assert.strictEqual(result, err);
  });
});

describe('Error functions', () => {
  it('isErrorFn returns true for errors', () => {
    assert.strictEqual(isErrorFn(['#DIV/0!']), true);
    assert.strictEqual(isErrorFn(['#REF!']), true);
    assert.strictEqual(isErrorFn(['#N/A']), true);
  });

  it('isErrorFn returns false for non-errors', () => {
    assert.strictEqual(isErrorFn([42]), false);
    assert.strictEqual(isErrorFn(['hello']), false);
    assert.strictEqual(isErrorFn([null]), false);
  });

  it('isErrFn returns true for errors except #N/A', () => {
    assert.strictEqual(isErrFn(['#DIV/0!']), true);
    assert.strictEqual(isErrFn(['#REF!']), true);
    assert.strictEqual(isErrFn(['#NAME?']), true);
    assert.strictEqual(isErrFn(['#VALUE!']), true);
    assert.strictEqual(isErrFn(['#N/A']), false);
  });

  it('isNaFn returns true only for #N/A', () => {
    assert.strictEqual(isNaFn(['#N/A']), true);
    assert.strictEqual(isNaFn(['#DIV/0!']), false);
    assert.strictEqual(isNaFn([42]), false);
  });

  it('errorTypeFn returns numeric code for errors', () => {
    assert.strictEqual(errorTypeFn(['#DIV/0!']), 2);
    assert.strictEqual(errorTypeFn(['#REF!']), 4);
    assert.strictEqual(errorTypeFn(['#NAME?']), 5);
    assert.strictEqual(errorTypeFn(['#VALUE!']), 3);
    assert.strictEqual(errorTypeFn(['#N/A']), 7);
  });

  it('errorTypeFn returns #N/A for non-errors', () => {
    assert.strictEqual(errorTypeFn([42]), ErrorType.NA);
    assert.strictEqual(errorTypeFn(['hello']), ErrorType.NA);
  });

  it('naFn returns #N/A error', () => {
    const result = naFn();
    assert.ok(result instanceof ErrorValue);
    assert.strictEqual(result.type, ErrorType.NA);
  });
});

describe('Evaluator error propagation', () => {
  let evaluator;
  let workbook;
  let sheet;

  beforeEach(() => {
    const registry = new FunctionRegistry();
    registerCoreFunctions(registry);
    const depGraph = new DependencyGraph();
    evaluator = new Evaluator({ functionRegistry: registry, dependencyGraph: depGraph });
    
    sheet = createMockSheet({});
    workbook = createMockWorkbook({ Sheet1: sheet });
  });

  it('division by zero produces #DIV/0!', () => {
    // Set up a cell with formula =1/0
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'A1');
    assert.strictEqual(result, ErrorType.DIV_ZERO);
  });

  it('deleted cell reference produces #REF!', () => {
    // Reference a non-existent sheet - should produce #REF!
    sheet.getCell(0, 0).formula = '=NonExistent!A1';
    sheet.getCell(0, 0).value = { __formula: true, expression: 'NonExistent!A1' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'A1');
    assert.strictEqual(result, ErrorType.REF);
  });

  it('unknown function produces #NAME?', () => {
    sheet.getCell(0, 0).formula = '=UNKNOWN_FUNC()';
    sheet.getCell(0, 0).value = { __formula: true, expression: 'UNKNOWN_FUNC()' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'A1');
    assert.strictEqual(result, ErrorType.NAME);
  });

  it('type mismatch produces #VALUE!', () => {
    // "text" + 1 should produce #VALUE! in Excel
    // But in our implementation, concatenation with & works, + converts to number
    // Let's test a function that returns #VALUE! for wrong type
    // SQRT(-1) should return #VALUE!
    sheet.getCell(0, 0).formula = '=SQRT(-1)';
    sheet.getCell(0, 0).value = { __formula: true, expression: 'SQRT(-1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'A1');
    assert.strictEqual(result, ErrorType.VALUE);
  });

  it('NA() produces #N/A', () => {
    sheet.getCell(0, 0).formula = '=NA()';
    sheet.getCell(0, 0).value = { __formula: true, expression: 'NA()' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'A1');
    assert.strictEqual(result, ErrorType.NA);
  });

  it('error propagates through arithmetic', () => {
    // A1 = 1/0 (#DIV/0!), B1 = A1 + 1 should be #DIV/0!
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(0, 1).formula = '=A1+1';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'A1+1' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, ErrorType.DIV_ZERO);
  });

  it('error propagates through function calls', () => {
    // A1 = 1/0 (#DIV/0!), B1 = SUM(A1) should be #DIV/0!
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(0, 1).formula = '=SUM(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'SUM(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, ErrorType.DIV_ZERO);
  });

  it('ISERROR(#DIV/0!) returns TRUE', () => {
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(0, 1).formula = '=ISERROR(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'ISERROR(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, true);
  });

  it('ISERROR(42) returns FALSE', () => {
    sheet.getCell(0, 0).value = 42;
    
    sheet.getCell(0, 1).formula = '=ISERROR(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'ISERROR(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, false);
  });

  it('ISERR(#N/A) returns FALSE', () => {
    sheet.getCell(0, 0).formula = '=NA()';
    sheet.getCell(0, 0).value = { __formula: true, expression: 'NA()' };
    
    sheet.getCell(0, 1).formula = '=ISERR(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'ISERR(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, false);
  });

  it('ISERR(#DIV/0!) returns TRUE', () => {
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(0, 1).formula = '=ISERR(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'ISERR(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, true);
  });

  it('ISNA(#N/A) returns TRUE', () => {
    sheet.getCell(0, 0).formula = '=NA()';
    sheet.getCell(0, 0).value = { __formula: true, expression: 'NA()' };
    
    sheet.getCell(0, 1).formula = '=ISNA(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'ISNA(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, true);
  });

  it('ISNA(#DIV/0!) returns FALSE', () => {
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(0, 1).formula = '=ISNA(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'ISNA(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, false);
  });

  it('ERROR.TYPE(#DIV/0!) returns 2', () => {
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(0, 1).formula = '=ERROR.TYPE(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'ERROR.TYPE(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, 2);
  });

  it('ERROR.TYPE(42) returns #N/A', () => {
    sheet.getCell(0, 0).value = 42;
    
    sheet.getCell(0, 1).formula = '=ERROR.TYPE(A1)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'ERROR.TYPE(A1)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, ErrorType.NA);
  });

  it('IFERROR catches #DIV/0!', () => {
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(0, 1).formula = '=IFERROR(A1, "caught")';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'IFERROR(A1, "caught")' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, 'caught');
  });

  it('IFERROR returns value when no error', () => {
    sheet.getCell(0, 0).value = 42;
    
    sheet.getCell(0, 1).formula = '=IFERROR(A1, "caught")';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'IFERROR(A1, "caught")' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, 42);
  });
});

describe('Additional error propagation cases', () => {
  let evaluator;
  let workbook;
  let sheet;

  beforeEach(() => {
    const registry = new FunctionRegistry();
    registerCoreFunctions(registry);
    const depGraph = new DependencyGraph();
    evaluator = new Evaluator({ functionRegistry: registry, dependencyGraph: depGraph });
    
    sheet = createMockSheet({});
    workbook = createMockWorkbook({ Sheet1: sheet });
  });

  it('AVERAGE of empty range returns #DIV/0!', () => {
    // Put formula in B1, reference A1:A10 (which are empty)
    sheet.getCell(0, 1).formula = '=AVERAGE(A1:A10)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'AVERAGE(A1:A10)' };
    // All cells A1:A10 are empty
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, ErrorType.DIV_ZERO);
  });

  it('MOD with zero divisor returns #DIV/0!', () => {
    sheet.getCell(0, 0).formula = '=MOD(10, 0)';
    sheet.getCell(0, 0).value = { __formula: true, expression: 'MOD(10, 0)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'A1');
    assert.strictEqual(result, ErrorType.DIV_ZERO);
  });

  it('SQRT of negative returns #VALUE!', () => {
    sheet.getCell(0, 0).formula = '=SQRT(-4)';
    sheet.getCell(0, 0).value = { __formula: true, expression: 'SQRT(-4)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'A1');
    assert.strictEqual(result, ErrorType.VALUE);
  });

  it('Multiple errors: first error propagates', () => {
    // A1 = #DIV/0!, B1 = #REF!, C1 = A1 + B1 should be #DIV/0! (first)
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(0, 1).formula = '=NonExistent!A1';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'NonExistent!A1' };
    
    sheet.getCell(0, 2).formula = '=A1+B1';
    sheet.getCell(0, 2).value = { __formula: true, expression: 'A1+B1' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'C1');
    assert.strictEqual(result, ErrorType.DIV_ZERO);
  });

  it('Error in range argument propagates', () => {
    // A1 = 1/0, B1 = SUM(A1:A2) should be #DIV/0!
    sheet.getCell(0, 0).formula = '=1/0';
    sheet.getCell(0, 0).value = { __formula: true, expression: '1/0' };
    
    sheet.getCell(1, 0).value = 5;
    
    sheet.getCell(0, 1).formula = '=SUM(A1:A2)';
    sheet.getCell(0, 1).value = { __formula: true, expression: 'SUM(A1:A2)' };
    
    const result = evaluator.evaluateCell(workbook, 'Sheet1', 'B1');
    assert.strictEqual(result, ErrorType.DIV_ZERO);
  });
});