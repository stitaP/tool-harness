/**
 * Tests for GridSight core grid model types (US0021).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { CellError, isFormulaValue, createFormulaValue, createCellAddress, createCellRange, createCellFormat } from '../../src/grid/types.mjs';

describe('CellError', () => {
  it('has all required error values', () => {
    assert.equal(CellError.DIV_ZERO, '#DIV/0!');
    assert.equal(CellError.REF, '#REF!');
    assert.equal(CellError.NAME, '#NAME?');
    assert.equal(CellError.VALUE, '#VALUE!');
    assert.equal(CellError.NA, '#N/A');
    assert.equal(CellError.CYCLE, '#CYCLE!');
  });

  it('has exactly 6 error values', () => {
    const values = Object.values(CellError);
    assert.equal(values.length, 6);
  });

  it('all values are unique', () => {
    const values = Object.values(CellError);
    const unique = new Set(values);
    assert.equal(unique.size, values.length);
  });
});

describe('FormulaValue', () => {
  it('creates a formula value', () => {
    const formula = createFormulaValue('=SUM(A1:B2)');
    assert.equal(formula.expression, '=SUM(A1:B2)');
    assert.equal(formula.__formula, true);
  });

  it('identifies formula values', () => {
    const formula = createFormulaValue('=A1+B1');
    assert.ok(isFormulaValue(formula));
    assert.ok(!isFormulaValue('hello'));
    assert.ok(!isFormulaValue(42));
    assert.ok(!isFormulaValue(null));
  });
});

describe('CellAddress', () => {
  it('creates a basic address', () => {
    const addr = createCellAddress(0, 0);
    assert.equal(addr.row, 0);
    assert.equal(addr.col, 0);
  });

  it('creates address with sheet name', () => {
    const addr = createCellAddress(5, 10, { sheet: 'Sheet2' });
    assert.equal(addr.sheet, 'Sheet2');
    assert.equal(addr.row, 5);
    assert.equal(addr.col, 10);
  });

  it('creates address with absolute flags', () => {
    const addr = createCellAddress(0, 0, { rowAbsolute: true, colAbsolute: true });
    assert.equal(addr.rowAbsolute, true);
    assert.equal(addr.colAbsolute, true);
  });
});

describe('CellRange', () => {
  it('creates a range from two addresses', () => {
    const range = createCellRange(
      createCellAddress(0, 0),
      createCellAddress(9, 1)
    );
    assert.equal(range.start.row, 0);
    assert.equal(range.start.col, 0);
    assert.equal(range.end.row, 9);
    assert.equal(range.end.col, 1);
  });

  it('creates a cross-sheet range', () => {
    const range = createCellRange(
      createCellAddress(0, 0, { sheet: 'Sheet2', colAbsolute: true, rowAbsolute: true }),
      createCellAddress(8, 1)
    );
    assert.equal(range.start.sheet, 'Sheet2');
    assert.equal(range.start.colAbsolute, true);
    assert.equal(range.start.rowAbsolute, true);
  });
});

describe('CellFormat', () => {
  it('creates a format with all options', () => {
    const fmt = createCellFormat({
      numberFormat: 'currency',
      bold: true,
      italic: false,
      underline: true,
      fontSize: 12,
      fontFamily: 'Arial',
      textColor: '#000000',
      backgroundColor: '#FFFFFF',
      horizontalAlign: 'center',
      verticalAlign: 'middle',
    });
    assert.equal(fmt.numberFormat, 'currency');
    assert.equal(fmt.bold, true);
    assert.equal(fmt.horizontalAlign, 'center');
  });
});