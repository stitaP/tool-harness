/**
 * Unit tests for formula engine (tokenizer, parser, evaluator, errors)
 * Run with: node --test tests/unit/formula.test.mjs
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

// Import formula modules
import { tokenize } from '../../src/formula/tokenizer.mjs';
import { TokenType } from '../../src/formula/ast.mjs';
import { parse, Parser } from '../../src/formula/parser.mjs';
import { ParseError } from '../../src/formula/ast.mjs';
import { Evaluator } from '../../src/formula/evaluator.mjs';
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

describe('Formula Engine - Tokenizer', () => {
  test('tokenizes simple arithmetic', () => {
    const tokens = tokenize('1+2');
    assert.equal(tokens.length, 4); // Number, Operator, Number, EOF
    assert.equal(tokens[0].type, TokenType.Number);
    assert.equal(tokens[0].value, '1');
    assert.equal(tokens[1].type, TokenType.Operator);
    assert.equal(tokens[1].value, '+');
    assert.equal(tokens[2].type, TokenType.Number);
    assert.equal(tokens[2].value, '2');
    assert.equal(tokens[3].type, TokenType.EOF);
  });

  test('tokenizes cell references', () => {
    const tokens = tokenize('A1');
    assert.equal(tokens.length, 2); // Identifier, EOF
    assert.equal(tokens[0].type, TokenType.Identifier);
    assert.equal(tokens[0].value, 'A1');
  });

  test('tokenizes absolute references', () => {
    const tokens = tokenize('$A$1');
    assert.equal(tokens[0].type, TokenType.Dollar);
    assert.equal(tokens[1].type, TokenType.Identifier);
    assert.equal(tokens[1].value, 'A');
    assert.equal(tokens[2].type, TokenType.Dollar);
    assert.equal(tokens[3].type, TokenType.Number);
    assert.equal(tokens[3].value, '1');
  });

  test('tokenizes ranges', () => {
    const tokens = tokenize('A1:B10');
    assert.equal(tokens[0].type, TokenType.Identifier);
    assert.equal(tokens[0].value, 'A1');
    assert.equal(tokens[1].type, TokenType.Colon);
    assert.equal(tokens[2].type, TokenType.Identifier);
    assert.equal(tokens[2].value, 'B10');
  });

  test('tokenizes function calls', () => {
    const tokens = tokenize('SUM(A1:A10)');
    assert.equal(tokens[0].type, TokenType.Identifier);
    assert.equal(tokens[0].value, 'SUM');
    assert.equal(tokens[1].type, TokenType.ParenOpen);
    assert.equal(tokens[2].type, TokenType.Identifier);
    assert.equal(tokens[2].value, 'A1');
    assert.equal(tokens[3].type, TokenType.Colon);
    assert.equal(tokens[4].type, TokenType.Identifier);
    assert.equal(tokens[4].value, 'A10');
    assert.equal(tokens[5].type, TokenType.ParenClose);
  });

  test('tokenizes string literals', () => {
    const tokens = tokenize('"hello world"');
    assert.equal(tokens[0].type, TokenType.String);
    assert.equal(tokens[0].value, 'hello world');
  });

  test('tokenizes cross-sheet references', () => {
    const tokens = tokenize('Sheet2!A1');
    assert.equal(tokens[0].type, TokenType.Identifier);
    assert.equal(tokens[0].value, 'Sheet2');
    assert.equal(tokens[1].type, TokenType.Bang);
    assert.equal(tokens[2].type, TokenType.Identifier);
    assert.equal(tokens[2].value, 'A1');
  });

  test('tokenizes comparison operators', () => {
    const tokens = tokenize('A1<>B1');
    assert.equal(tokens[1].type, TokenType.Operator);
    assert.equal(tokens[1].value, '<>');
  });

  test('tokenizes quoted sheet names', () => {
    const tokens = tokenize("'Sheet 1'!A1");
    assert.equal(tokens[0].type, TokenType.SheetName);
    assert.equal(tokens[0].value, 'Sheet 1');
    assert.equal(tokens[1].type, TokenType.Bang);
    assert.equal(tokens[2].type, TokenType.Identifier);
    assert.equal(tokens[2].value, 'A1');
  });
});

describe('Formula Engine - Parser', () => {
  test('parses simple arithmetic', async () => {
    const ast = await parse('1+2');
    assert.equal(ast.type, 'BinaryOp');
    assert.equal(ast.operator, '+');
    assert.equal(ast.left.type, 'Literal');
    assert.equal(ast.left.value, 1);
    assert.equal(ast.right.type, 'Literal');
    assert.equal(ast.right.value, 2);
  });

  test('parses cell reference', async () => {
    const ast = await parse('A1');
    assert.equal(ast.type, 'Reference');
    assert.equal(ast.column, 'A');
    assert.equal(ast.row, 1);
  });

  test('parses absolute reference', async () => {
    const ast = await parse('$A$1');
    assert.equal(ast.type, 'Reference');
    assert.equal(ast.column, 'A');
    assert.equal(ast.row, 1);
    assert.equal(ast.absoluteColumn, true);
    assert.equal(ast.absoluteRow, true);
  });

  test('parses range', async () => {
    const ast = await parse('A1:B10');
    assert.equal(ast.type, 'Range');
    assert.equal(ast.startColumn, 'A');
    assert.equal(ast.startRow, 1);
    assert.equal(ast.endColumn, 'B');
    assert.equal(ast.endRow, 10);
  });

  test('parses function call', async () => {
    const ast = await parse('SUM(A1:A10)');
    assert.equal(ast.type, 'FunctionCall');
    assert.equal(ast.name, 'SUM');
    assert.equal(ast.args.length, 1);
    assert.equal(ast.args[0].type, 'Range');
  });

  test('parses nested function calls', async () => {
    const ast = await parse('IF(A1>0, "positive", "negative")');
    assert.equal(ast.type, 'FunctionCall');
    assert.equal(ast.name, 'IF');
    assert.equal(ast.args.length, 3);
    assert.equal(ast.args[0].type, 'BinaryOp');
    assert.equal(ast.args[0].operator, '>');
  });

  test('parses cross-sheet reference', async () => {
    const ast = await parse('Sheet2!A1');
    assert.equal(ast.type, 'Reference');
    assert.equal(ast.sheet, 'Sheet2');
    assert.equal(ast.column, 'A');
    assert.equal(ast.row, 1);
  });

  test('parses cross-sheet range', async () => {
    const ast = await parse('Sheet2!A1:B10');
    assert.equal(ast.type, 'Range');
    assert.equal(ast.sheet, 'Sheet2');
    assert.equal(ast.startColumn, 'A');
    assert.equal(ast.startRow, 1);
    assert.equal(ast.endColumn, 'B');
    assert.equal(ast.endRow, 10);
  });

  test('parses string literal', async () => {
    const ast = await parse('"hello"');
    assert.equal(ast.type, 'Literal');
    assert.equal(ast.value, 'hello');
    assert.equal(ast.valueType, 'string');
  });

  test('parses unary minus', async () => {
    const ast = await parse('-5');
    assert.equal(ast.type, 'UnaryOp');
    assert.equal(ast.operator, '-');
    assert.equal(ast.operand.type, 'Literal');
    assert.equal(ast.operand.value, 5);
  });

  test('parses parentheses', async () => {
    const ast = await parse('(1+2)*3');
    assert.equal(ast.type, 'BinaryOp');
    assert.equal(ast.operator, '*');
    assert.equal(ast.left.type, 'Paren');
    assert.equal(ast.left.expression.type, 'BinaryOp');
    assert.equal(ast.left.expression.operator, '+');
  });

  test('throws on invalid syntax', async () => {
    await assert.rejects(() => parse('1+'), ParseError);
  });

  test('throws on unterminated string', async () => {
    await assert.rejects(() => parse('"hello'), ParseError);
  });
});

describe('Formula Engine - Evaluator', () => {
  // Create a simple evaluator instance
  const evaluator = new Evaluator();

  // Mock workbook for evaluation
  const mockWorkbook = {
    getSheet: (name) => ({
      name: name || 'Sheet1',
      getCell: (row, col) => {
        const values = {
          '0,0': { value: 10, formula: undefined },  // A1
          '0,1': { value: 20, formula: undefined },  // B1
          '1,0': { value: 5, formula: undefined },   // A2
          '1,1': { value: 15, formula: undefined },  // B2
        };
        return values[`${row},${col}`] || { value: 0, formula: undefined };
      },
    }),
  };

  test('evaluates simple arithmetic', async () => {
    const ast = await parse('1+2');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 3);
  });

  test('evaluates multiplication and division', async () => {
    const ast = await parse('10*2');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 20);

    const ast2 = await parse('20/4');
    const result2 = evaluator.evaluate(ast2, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result2, 5);
  });

  test('evaluates cell reference', async () => {
    const ast = await parse('A1');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 10);
  });

  test('evaluates range reference', async () => {
    const ast = await parse('A1:B2');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    // The evaluator returns a flat array with __rows and __cols properties
    assert.ok(Array.isArray(result));
    assert.equal(result.length, 4);
    assert.equal(result[0], 10);
    assert.equal(result[1], 20);
    assert.equal(result[2], 5);
    assert.equal(result[3], 15);
    assert.equal(result.__rows, 2);
    assert.equal(result.__cols, 2);
  });

  test('evaluates SUM function', async () => {
    const ast = await parse('SUM(A1:B2)');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 50); // 10+20+5+15
  });

  test('evaluates AVERAGE function', async () => {
    const ast = await parse('AVERAGE(A1:B2)');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 12.5); // 50/4
  });

  test('evaluates MIN/MAX functions', async () => {
    const astMin = await parse('MIN(A1:B2)');
    const resultMin = evaluator.evaluate(astMin, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(resultMin, 5);

    const astMax = await parse('MAX(A1:B2)');
    const resultMax = evaluator.evaluate(astMax, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(resultMax, 20);
  });

  test('evaluates COUNT function', async () => {
    const ast = await parse('COUNT(A1:B2)');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 4);
  });

  test('evaluates IF function', async () => {
    const ast = await parse('IF(A1>5, "yes", "no")');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 'yes');

    const ast2 = await parse('IF(A1<5, "yes", "no")');
    const result2 = evaluator.evaluate(ast2, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result2, 'no');
  });

  test('evaluates comparison operators', async () => {
    const ast = await parse('A1=B1');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, false);

    const ast2 = await parse('A1<B1');
    const result2 = evaluator.evaluate(ast2, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result2, true);
  });

  test('evaluates string concatenation', async () => {
    const ast = await parse('"hello" & " world"');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 'hello world');
  });

  test('evaluates power operator', async () => {
    const ast = await parse('2^3');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 8);
  });

  test('evaluates unary minus', async () => {
    const ast = await parse('-5');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, -5);
  });

  test('evaluates parentheses precedence', async () => {
    const ast = await parse('(1+2)*3');
    const result = evaluator.evaluate(ast, {
      workbook: mockWorkbook,
      currentSheet: 'Sheet1',
      currentAddress: { sheet: 'Sheet1', row: 0, col: 0 },
      functionRegistry: evaluator.functionRegistry,
      dependencyGraph: evaluator.dependencyGraph,
    });
    assert.equal(result, 9);
  });
});

describe('Formula Engine - Errors', () => {
  test('ErrorType constants', () => {
    assert.equal(ErrorType.DIV_ZERO, '#DIV/0!');
    assert.equal(ErrorType.REF, '#REF!');
    assert.equal(ErrorType.NAME, '#NAME?');
    assert.equal(ErrorType.VALUE, '#VALUE!');
    assert.equal(ErrorType.NA, '#N/A');
    assert.equal(ErrorType.CYCLE, '#CYCLE!');
    assert.equal(ErrorType.SPILL, '#SPILL!');
  });

  test('ErrorValue creation and toString', () => {
    const err = divZero();
    assert.equal(err.type, '#DIV/0!');
    assert.equal(err.toString(), '#DIV/0!');
    assert.equal(err.message, 'Division by zero');
  });

  test('ErrorValue equals', () => {
    const err1 = divZero();
    const err2 = divZero();
    const err3 = refError();
    assert.ok(err1.equals(err2));
    assert.ok(!err1.equals(err3));
    assert.ok(err1.equals('#DIV/0!'));
  });

  test('ErrorValue toJSON', () => {
    const err = divZero();
    assert.equal(err.toJSON(), '#DIV/0!');
  });

  test('isError detects ErrorValue', () => {
    assert.ok(isError(divZero()));
    assert.ok(isError('#DIV/0!'));
    assert.ok(!isError(5));
    assert.ok(!isError('hello'));
  });

  test('isErrorType checks specific error', () => {
    const err = divZero();
    assert.ok(isErrorType(err, '#DIV/0!'));
    assert.ok(isErrorType(err, ErrorType.DIV_ZERO));
    assert.ok(!isErrorType(err, '#REF!'));
  });

  test('getErrorType returns numeric codes', () => {
    assert.equal(getErrorType(divZero()), 2);
    assert.equal(getErrorType(refError()), 4);
    assert.equal(getErrorType(nameError()), 5);
    assert.equal(getErrorType(valueError()), 3);
    assert.equal(getErrorType(naError()), 7);
    assert.equal(getErrorType(cycleError()), 1);
    assert.equal(getErrorType(spillError()), 8);
    assert.equal(getErrorType(5), 0);
  });

  test('propagateError returns first error', () => {
    const err = divZero();
    const result = propagateError([1, 2, err, 3]);
    assert.equal(result, err);

    const result2 = propagateError([1, 2, 3]);
    assert.equal(result2, null);
  });

  test('propagateError checks nested arrays', () => {
    const err = divZero();
    const result = propagateError([1, [2, err], 3]);
    assert.equal(result, err);
  });

  test('ISERROR function', () => {
    assert.equal(isErrorFn([divZero()]), true);
    assert.equal(isErrorFn([5]), false);
  });

  test('ISERR function (excludes #N/A)', () => {
    assert.equal(isErrFn([divZero()]), true);
    assert.equal(isErrFn([naError()]), false);
    assert.equal(isErrFn([5]), false);
  });

  test('ISNA function', () => {
    assert.equal(isNaFn([naError()]), true);
    assert.equal(isNaFn([divZero()]), false);
    assert.equal(isNaFn([5]), false);
  });

  test('ERROR.TYPE function', () => {
    assert.equal(errorTypeFn([divZero()]), 2);
    assert.equal(errorTypeFn([naError()]), 7);
    assert.equal(errorTypeFn([5]), '#N/A');
  });

  test('NA function', () => {
    const result = naFn();
    assert.ok(result instanceof ErrorValue);
    assert.equal(result.type, '#N/A');
  });

  test('Error factory functions', () => {
    assert.equal(divZero().type, '#DIV/0!');
    assert.equal(refError().type, '#REF!');
    assert.equal(nameError().type, '#NAME?');
    assert.equal(valueError().type, '#VALUE!');
    assert.equal(naError().type, '#N/A');
    assert.equal(cycleError().type, '#CYCLE!');
    assert.equal(spillError().type, '#SPILL!');
  });
});