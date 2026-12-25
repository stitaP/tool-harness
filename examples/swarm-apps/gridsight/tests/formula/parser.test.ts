/**
 * Tests for formula tokenizer and parser.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize } from '../../src/formula/tokenizer.ts';
import { parse, Parser } from '../../src/formula/parser.ts';
import { TokenType, NodeType } from '../../src/formula/ast.ts';

// Helper to extract token values for comparison
function tokenValues(tokens: ReturnType<typeof tokenize>) {
  return tokens.map(t => `${t.type}(${t.value})`);
}

// Helper to find nodes of a specific type in AST
function findNodes(node: any, type: string) {
  const results: any[] = [];
  function traverse(n: any) {
    if (n.type === type) results.push(n);
    if (n.type === NodeType.BinaryOp) {
      traverse(n.left);
      traverse(n.right);
    } else if (n.type === NodeType.UnaryOp) {
      traverse(n.operand);
    } else if (n.type === NodeType.Paren) {
      traverse(n.expression);
    } else if (n.type === NodeType.FunctionCall) {
      for (const arg of n.args) traverse(arg);
    } else if (n.type === NodeType.Range) {
      // Range nodes don't have child nodes to traverse
    }
  }
  traverse(node);
  return results;
}

test('tokenize: simple cell reference', () => {
  const tokens = tokenize('A1');
  assert.equal(tokens.length, 2); // IDENTIFIER + EOF
  assert.equal(tokens[0].type, TokenType.Identifier);
  assert.equal(tokens[0].value, 'A1');
  assert.equal(tokens[1].type, TokenType.EOF);
});

test('tokenize: arithmetic expression', () => {
  const tokens = tokenize('A1+B2');
  const types = tokens.map(t => t.type);
  assert.deepEqual(types.slice(0, 5), [
    TokenType.Identifier, // A1
    TokenType.Operator,   // +
    TokenType.Identifier, // B2
    TokenType.EOF,
  ]);
  assert.equal(tokens[0].value, 'A1');
  assert.equal(tokens[1].value, '+');
  assert.equal(tokens[2].value, 'B2');
});

test('tokenize: complex formula SUM(A1:B9)+Sheet2!$C$3*2', () => {
  const tokens = tokenize('SUM(A1:B9)+Sheet2!$C$3*2');
  const values = tokens.map(t => `${t.type}:${t.value}`);
  // SUM, (, A1, :, B9, ), +, Sheet2, !, $, C, $, 3, *, 2, EOF
  assert.ok(values.some(v => v.startsWith('Identifier:SUM')));
  assert.ok(values.some(v => v.startsWith('ParenOpen')));
  assert.ok(values.some(v => v.startsWith('Identifier:A1')));
  assert.ok(values.some(v => v.startsWith('Colon')));
  assert.ok(values.some(v => v.startsWith('Identifier:B9')));
  assert.ok(values.some(v => v.startsWith('ParenClose')));
  assert.ok(values.some(v => v.startsWith('Operator:+')));
  assert.ok(values.some(v => v.startsWith('Identifier:Sheet2')));
  assert.ok(values.some(v => v.startsWith('Bang')));
  assert.ok(values.some(v => v.startsWith('Dollar')));
  assert.ok(values.some(v => v.startsWith('Identifier:C')));
  assert.ok(values.some(v => v.startsWith('Dollar')));
  assert.ok(values.some(v => v.startsWith('Number:3')));
  assert.ok(values.some(v => v.startsWith('Operator:*')));
  assert.ok(values.some(v => v.startsWith('Number:2')));
  assert.equal(tokens[tokens.length - 1].type, TokenType.EOF);
});

test('tokenize: quoted sheet name', () => {
  const tokens = tokenize("'Sheet Name'!A1");
  const values = tokens.map(t => `${t.type}:${t.value}`);
  assert.ok(values.some(v => v === `SheetName:Sheet Name`));
  assert.ok(values.some(v => v.startsWith('Bang')));
  assert.ok(values.some(v => v === 'Identifier:A1'));
});

test('tokenize: string literal', () => {
  const tokens = tokenize('"hello world"');
  assert.equal(tokens[0].type, TokenType.String);
  assert.equal(tokens[0].value, 'hello world');
});

test('tokenize: number literals', () => {
  const tokens = tokenize('123 45.67 .5');
  const numbers = tokens.filter(t => t.type === TokenType.Number).map(t => t.value);
  assert.deepEqual(numbers, ['123', '45.67', '.5']);
});

test('tokenize: operators', () => {
  const tokens = tokenize('+ - * / ^ = <> <= >= & : , ( ) ! $');
  const ops = tokens.filter(t => t.type === TokenType.Operator || t.type === TokenType.ParenOpen || t.type === TokenType.ParenClose || t.type === TokenType.Comma || t.type === TokenType.Colon || t.type === TokenType.Bang || t.type === TokenType.Dollar);
  assert.ok(ops.length >= 15);
});

test('tokenize: error on unterminated string', () => {
  assert.throws(() => tokenize('"unterminated'), /Unterminated string/);
});

test('tokenize: error on unterminated sheet name', () => {
  assert.throws(() => tokenize("'unterminated"), /Unterminated sheet name/);
});

test('parse: simple arithmetic precedence', async () => {
  const ast = await parse('1+2*3');
  // Should parse as 1 + (2 * 3)
  const binaryOps = findNodes(ast, NodeType.BinaryOp);
  assert.equal(binaryOps.length, 2);
  // Root should be +
  const root = ast;
  assert.equal(root.operator, '+');
  // Right child should be *
  const right = root.right;
  assert.equal(right.operator, '*');
});

test('parse: parentheses override precedence', async () => {
  const ast = await parse('(1+2)*3');
  const root = ast;
  assert.equal(root.operator, '*');
  const left = root.left;
  assert.equal(left.type, NodeType.Paren);
  assert.equal(left.expression.operator, '+');
});

test('parse: absolute reference $A$1', async () => {
  const ast = await parse('$A$1');
  const ref = ast;
  assert.equal(ref.type, NodeType.Reference);
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
  assert.equal(ref.absoluteColumn, true);
  assert.equal(ref.absoluteRow, true);
  assert.equal(ref.sheet, null);
});

test('parse: mixed absolute reference A$1', async () => {
  const ast = await parse('A$1');
  const ref = ast;
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
  assert.equal(ref.absoluteColumn, false);
  assert.equal(ref.absoluteRow, true);
});

test('parse: mixed absolute reference $A1', async () => {
  const ast = await parse('$A1');
  const ref = ast;
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
  assert.equal(ref.absoluteColumn, true);
  assert.equal(ref.absoluteRow, false);
});

test('parse: relative reference A1', async () => {
  const ast = await parse('A1');
  const ref = ast;
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
  assert.equal(ref.absoluteColumn, false);
  assert.equal(ref.absoluteRow, false);
});

test('parse: cross-sheet reference Sheet2!A1', async () => {
  const ast = await parse('Sheet2!A1');
  const ref = ast;
  assert.equal(ref.sheet, 'Sheet2');
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
});

test('parse: quoted cross-sheet reference', async () => {
  const ast = await parse("'Sheet Name'!A1");
  const ref = ast;
  assert.equal(ref.sheet, 'Sheet Name');
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
});

test('parse: range reference A1:B9', async () => {
  const ast = await parse('A1:B9');
  const range = ast;
  assert.equal(range.type, NodeType.Range);
  assert.equal(range.startColumn, 'A');
  assert.equal(range.startRow, 1);
  assert.equal(range.endColumn, 'B');
  assert.equal(range.endRow, 9);
  assert.equal(range.sheet, null);
});

test('parse: cross-sheet range Sheet2!A1:B2', async () => {
  const ast = await parse('Sheet2!A1:B2');
  const range = ast;
  assert.equal(range.sheet, 'Sheet2');
  assert.equal(range.startColumn, 'A');
  assert.equal(range.startRow, 1);
  assert.equal(range.endColumn, 'B');
  assert.equal(range.endRow, 2);
});

test('parse: absolute range $A$1:$B$2', async () => {
  const ast = await parse('$A$1:$B$2');
  const range = ast;
  assert.equal(range.startAbsoluteColumn, true);
  assert.equal(range.startAbsoluteRow, true);
  assert.equal(range.endAbsoluteColumn, true);
  assert.equal(range.endAbsoluteRow, true);
});

test('parse: function call SUM(A1:A10)', async () => {
  const ast = await parse('SUM(A1:A10)');
  const func = ast;
  assert.equal(func.type, NodeType.FunctionCall);
  assert.equal(func.name, 'SUM');
  assert.equal(func.args.length, 1);
  const arg = func.args[0];
  assert.equal(arg.type, NodeType.Range);
  assert.equal(arg.startColumn, 'A');
  assert.equal(arg.startRow, 1);
  assert.equal(arg.endColumn, 'A');
  assert.equal(arg.endRow, 10);
});

test('parse: function call with multiple args IF(A1>0, "yes", "no")', async () => {
  const ast = await parse('IF(A1>0, "yes", "no")');
  const func = ast;
  assert.equal(func.name, 'IF');
  assert.equal(func.args.length, 3);
  // First arg is comparison A1>0
  const arg0 = func.args[0];
  assert.equal(arg0.operator, '>');
  // Second arg is string "yes"
  const arg1 = func.args[1];
  assert.equal(arg1.type, NodeType.Literal);
  assert.equal(arg1.value, 'yes');
  // Third arg is string "no"
  const arg2 = func.args[2];
  assert.equal(arg2.value, 'no');
});

test('parse: nested function calls SUM(A1, AVERAGE(B1:B5))', async () => {
  const ast = await parse('SUM(A1, AVERAGE(B1:B5))');
  const func = ast;
  assert.equal(func.name, 'SUM');
  assert.equal(func.args.length, 2);
  const arg1 = func.args[1];
  assert.equal(arg1.name, 'AVERAGE');
  assert.equal(arg1.args.length, 1);
});

test('parse: unary minus -A1', async () => {
  const ast = await parse('-A1');
  const unary = ast;
  assert.equal(unary.type, NodeType.UnaryOp);
  assert.equal(unary.operator, '-');
  const operand = unary.operand;
  assert.equal(operand.type, NodeType.Reference);
  assert.equal(operand.column, 'A');
  assert.equal(operand.row, 1);
});

test('parse: unary plus +5', async () => {
  const ast = await parse('+5');
  const unary = ast;
  assert.equal(unary.type, NodeType.UnaryOp);
  assert.equal(unary.operator, '+');
});

test('parse: power operator right-associative 2^3^2', async () => {
  const ast = await parse('2^3^2');
  // Should parse as 2^(3^2)
  const root = ast;
  assert.equal(root.operator, '^');
  const right = root.right;
  assert.equal(right.operator, '^');
});

test('parse: comparison operators', async () => {
  const ast = await parse('A1>B2');
  const binary = ast;
  assert.equal(binary.operator, '>');
});

test('parse: string concatenation', async () => {
  const ast = await parse('"hello" & "world"');
  const binary = ast;
  assert.equal(binary.operator, '&');
});

test('parse: parentheses node', async () => {
  const ast = await parse('(A1)');
  // Should have ParenNode wrapping the reference
  const paren = ast;
  assert.equal(paren.type, NodeType.Paren);
  const inner = paren.expression;
  assert.equal(inner.type, NodeType.Reference);
  assert.equal(inner.column, 'A');
  assert.equal(inner.row, 1);
});

test('parse: complex expression with all features', async () => {
  const ast = await parse('SUM(A1:B9)+Sheet2!$C$3*2');
  const root = ast;
  assert.equal(root.operator, '+');
  // Left: SUM(A1:B9)
  const left = root.left;
  assert.equal(left.name, 'SUM');
  // Right: Sheet2!$C$3*2
  const right = root.right;
  assert.equal(right.operator, '*');
  const rightLeft = right.left;
  assert.equal(rightLeft.sheet, 'Sheet2');
  assert.equal(rightLeft.column, 'C');
  assert.equal(rightLeft.row, 3);
  assert.equal(rightLeft.absoluteColumn, true);
  assert.equal(rightLeft.absoluteRow, true);
  const rightRight = right.right;
  assert.equal(rightRight.value, 2);
});

test('parse: error on empty formula', async () => {
  await assert.rejects(parse(''), /Unexpected token/);
});

test('parse: error on invalid reference', async () => {
  await assert.rejects(parse('A1:'), /Invalid cell reference/);
});

test('parse: error on unmatched parenthesis', async () => {
  await assert.rejects(parse('(A1'), /Expected ParenClose/);
});

test('parse: error on unknown token', async () => {
  await assert.rejects(parse('@'), /Unexpected character/);
});

test('parse: error on trailing tokens', async () => {
  await assert.rejects(parse('A1 B2'), /Unexpected trailing tokens/);
});