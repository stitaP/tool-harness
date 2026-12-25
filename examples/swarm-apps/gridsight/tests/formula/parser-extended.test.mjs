/**
 * Extended tests for formula parser - ranges, absolute refs, cross-sheet refs.
 * These tests verify the enhanced parser functionality for US00211.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../../src/formula/parser.mjs';
import { NodeType } from '../../src/formula/ast.mjs';

// Helper to find nodes of a specific type in AST
function findNodes(node, type) {
  const results = [];
  function traverse(n) {
    if (!n) return;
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
    }
  }
  traverse(node);
  return results;
}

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

test('parse: mixed absolute reference A$1 (relative col, absolute row)', async () => {
  const ast = await parse('A$1');
  const ref = ast;
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
  assert.equal(ref.absoluteColumn, false);
  assert.equal(ref.absoluteRow, true);
});

test('parse: mixed absolute reference $A1 (absolute col, relative row)', async () => {
  const ast = await parse('$A1');
  const ref = ast;
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
  assert.equal(ref.absoluteColumn, true);
  assert.equal(ref.absoluteRow, false);
});

test('parse: cross-sheet reference Sheet2!A1', async () => {
  const ast = await parse('Sheet2!A1');
  const ref = ast;
  assert.equal(ref.sheet, 'Sheet2');
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
});

test('parse: quoted cross-sheet reference \'Sales Data\'!A1:B10', async () => {
  const ast = await parse("'Sales Data'!A1:B10");
  const range = ast;
  assert.equal(range.type, NodeType.Range);
  assert.equal(range.sheet, 'Sales Data');
  assert.equal(range.startColumn, 'A');
  assert.equal(range.startRow, 1);
  assert.equal(range.endColumn, 'B');
  assert.equal(range.endRow, 10);
});

test('parse: function with range SUM(A1:B9)', async () => {
  const ast = await parse('SUM(A1:B9)');
  const func = ast;
  assert.equal(func.type, NodeType.FunctionCall);
  assert.equal(func.name, 'SUM');
  assert.equal(func.args.length, 1);
  const arg = func.args[0];
  assert.equal(arg.type, NodeType.Range);
  assert.equal(arg.startColumn, 'A');
  assert.equal(arg.startRow, 1);
  assert.equal(arg.endColumn, 'B');
  assert.equal(arg.endRow, 9);
});

test('parse: absolute range $A$1:$B$2', async () => {
  const ast = await parse('$A$1:$B$2');
  const range = ast;
  assert.equal(range.startAbsoluteColumn, true);
  assert.equal(range.startAbsoluteRow, true);
  assert.equal(range.endAbsoluteColumn, true);
  assert.equal(range.endAbsoluteRow, true);
});

test('parse: cross-sheet absolute range Sheet2!$A$1:$B$2', async () => {
  const ast = await parse('Sheet2!$A$1:$B$2');
  const range = ast;
  assert.equal(range.sheet, 'Sheet2');
  assert.equal(range.startAbsoluteColumn, true);
  assert.equal(range.startAbsoluteRow, true);
  assert.equal(range.endAbsoluteColumn, true);
  assert.equal(range.endAbsoluteRow, true);
});

test('parse: complex formula with cross-sheet range SUM(\'Sheet 2\'!A1:B10)', async () => {
  const ast = await parse("SUM('Sheet 2'!A1:B10)");
  const func = ast;
  assert.equal(func.name, 'SUM');
  const arg = func.args[0];
  assert.equal(arg.type, NodeType.Range);
  assert.equal(arg.sheet, 'Sheet 2');
  assert.equal(arg.startColumn, 'A');
  assert.equal(arg.startRow, 1);
  assert.equal(arg.endColumn, 'B');
  assert.equal(arg.endRow, 10);
});

test('parse: mixed absolute in range A$1:$B2', async () => {
  const ast = await parse('A$1:$B2');
  const range = ast;
  assert.equal(range.startAbsoluteColumn, false);
  assert.equal(range.startAbsoluteRow, true);
  assert.equal(range.endAbsoluteColumn, true);
  assert.equal(range.endAbsoluteRow, false);
});

test('parse: relative reference A1', async () => {
  const ast = await parse('A1');
  const ref = ast;
  assert.equal(ref.column, 'A');
  assert.equal(ref.row, 1);
  assert.equal(ref.absoluteColumn, false);
  assert.equal(ref.absoluteRow, false);
});

test('parse: cross-sheet relative reference Sheet3!C5', async () => {
  const ast = await parse('Sheet3!C5');
  const ref = ast;
  assert.equal(ref.sheet, 'Sheet3');
  assert.equal(ref.column, 'C');
  assert.equal(ref.row, 5);
  assert.equal(ref.absoluteColumn, false);
  assert.equal(ref.absoluteRow, false);
});