/**
 * Tests for GridSight Workbook, Sheet, and Cell classes (US0021).
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Workbook } from '../../src/grid/workbook.mjs';
import { Sheet } from '../../src/grid/sheet.mjs';
import { Cell } from '../../src/grid/cell.mjs';
import { CellError } from '../../src/grid/types.mjs';

describe('Cell', () => {
  it('creates a cell with a number value', () => {
    const cell = new Cell(42);
    assert.equal(cell.value, 42);
    assert.equal(cell.displayValue, 42);
  });

  it('creates a cell with a string value', () => {
    const cell = new Cell('hello');
    assert.equal(cell.value, 'hello');
  });

  it('creates a cell with a Date value', () => {
    const date = new Date('2024-01-15');
    const cell = new Cell(date);
    assert.ok(cell.value instanceof Date);
    assert.equal(cell.value.getTime(), date.getTime());
  });

  it('creates a cell with a boolean value', () => {
    const cell = new Cell(true);
    assert.equal(cell.value, true);
  });

  it('creates a cell with a formula', () => {
    const cell = Cell.formula('=SUM(A1:B2)');
    assert.ok(cell.isFormula);
    assert.equal(cell.formula, '=SUM(A1:B2)');
    assert.equal(cell.value.expression, '=SUM(A1:B2)');
  });

  it('creates a cell with an error', () => {
    const cell = Cell.error(CellError.DIV_ZERO);
    assert.equal(cell.value, '#DIV/0!');
    assert.ok(cell.isError);
  });

  it('serializes and deserializes correctly', () => {
    const cell = new Cell(42, { bold: true });
    cell.formula = '=A1+B1';
    cell.computedValue = 100;

    const json = cell.toJSON();
    const restored = Cell.fromJSON(json);

    // After setting formula, value becomes a FormulaValue object
    assert.ok(restored.value && restored.value.__formula === true);
    assert.equal(restored.value.expression, '=A1+B1');
    assert.equal(restored.formula, '=A1+B1');
    assert.equal(restored.computedValue, 100);
    assert.equal(restored.format.bold, true);
  });

  it('displayValue returns computedValue when available', () => {
    const cell = new Cell('=A1+B1');
    cell.computedValue = 42;
    assert.equal(cell.displayValue, 42);
  });

  it('displayValue returns value when no computedValue', () => {
    const cell = new Cell('hello');
    assert.equal(cell.displayValue, 'hello');
  });
});

describe('Sheet', () => {
  let sheet;

  before(() => {
    sheet = new Sheet('sheet-1', 'TestSheet');
  });

  it('starts empty with zero dimensions', () => {
    assert.equal(sheet.cellCount, 0);
    assert.equal(sheet.rowCount, 0);
    assert.equal(sheet.colCount, 0);
  });

  it('sets and gets a cell value', () => {
    sheet.setCell(0, 0, 42);
    assert.equal(sheet.getValue(0, 0), 42);
    assert.equal(sheet.cellCount, 1);
    assert.equal(sheet.rowCount, 1);
    assert.equal(sheet.colCount, 1);
  });

  it('sets and gets a cell at high coordinates (sparse storage)', () => {
    sheet.setCell(1000000, 16384, 'test');
    assert.equal(sheet.getValue(1000000, 16384), 'test');
    assert.equal(sheet.cellCount, 2); // previous cell + this one
    assert.equal(sheet.rowCount, 1000001);
    assert.equal(sheet.colCount, 16385);
  });

  it('sets a formula and keeps formula string separate from computed value', () => {
    sheet.setFormula(1, 1, '=SUM(A1:B2)');
    const cell = sheet.getCell(1, 1);
    assert.ok(cell.isFormula);
    assert.equal(cell.formula, '=SUM(A1:B2)');
    // The raw value should be a FormulaValue object
    assert.ok(cell.value && cell.value.__formula === true);
    assert.equal(cell.value.expression, '=SUM(A1:B2)');
  });

  it('sets an error value', () => {
    sheet.setError(2, 2, CellError.DIV_ZERO);
    assert.equal(sheet.getValue(2, 2), '#DIV/0!');
    const cell = sheet.getCell(2, 2);
    assert.ok(cell.isError);
  });

  it('deletes a cell', () => {
    sheet.setCell(5, 5, 'delete me');
    assert.ok(sheet.getCell(5, 5));
    sheet.deleteCell(5, 5);
    assert.equal(sheet.getCell(5, 5), undefined);
  });

  it('clears all cells', () => {
    sheet.setCell(10, 10, 'test');
    sheet.clear();
    assert.equal(sheet.cellCount, 0);
    assert.equal(sheet.rowCount, 0);
    assert.equal(sheet.colCount, 0);
  });

  it('serializes and deserializes correctly', () => {
    const sheet2 = new Sheet('sheet-2', 'SerializeTest');
    sheet2.setCell(0, 0, 100);
    sheet2.setFormula(1, 1, '=A1*2');
    sheet2.getCell(1, 1).computedValue = 200;
    sheet2.setError(2, 2, CellError.NA);

    const json = sheet2.toJSON();
    const restored = Sheet.fromJSON(json);

    assert.equal(restored.id, sheet2.id);
    assert.equal(restored.name, sheet2.name);
    assert.equal(restored.getValue(0, 0), 100);
    assert.ok(restored.getCell(1, 1).isFormula);
    assert.equal(restored.getCell(1, 1).formula, '=A1*2');
    assert.equal(restored.getCell(1, 1).computedValue, 200);
    assert.equal(restored.getValue(2, 2), '#N/A');
    assert.equal(restored.cellCount, 3);
  });

  it('parses A1-style references', () => {
    const addr = Sheet.parseSingleReference('A1');
    assert.equal(addr.row, 0);
    assert.equal(addr.col, 0);
    assert.equal(addr.rowAbsolute, false);
    assert.equal(addr.colAbsolute, false);
  });

  it('parses absolute references', () => {
    const addr = Sheet.parseSingleReference('$A$1');
    assert.equal(addr.row, 0);
    assert.equal(addr.col, 0);
    assert.equal(addr.rowAbsolute, true);
    assert.equal(addr.colAbsolute, true);
  });

  it('parses mixed absolute references', () => {
    const addr = Sheet.parseSingleReference('A$1');
    assert.equal(addr.row, 0);
    assert.equal(addr.col, 0);
    assert.equal(addr.rowAbsolute, true);
    assert.equal(addr.colAbsolute, false);
  });

  it('parses cross-sheet references', () => {
    const addr = Sheet.parseSingleReference("Sheet2!A1");
    assert.equal(addr.sheet, 'Sheet2');
    assert.equal(addr.row, 0);
    assert.equal(addr.col, 0);
  });

  it('parses cross-sheet absolute references', () => {
    const addr = Sheet.parseSingleReference("Sheet2!$A$1");
    assert.equal(addr.sheet, 'Sheet2');
    assert.equal(addr.row, 0);
    assert.equal(addr.col, 0);
    assert.equal(addr.rowAbsolute, true);
    assert.equal(addr.colAbsolute, true);
  });

  it('parses ranges', () => {
    const range = Sheet.parseReference('A1:B9');
    assert.equal(range.start.row, 0);
    assert.equal(range.start.col, 0);
    assert.equal(range.end.row, 8);
    assert.equal(range.end.col, 1);
  });

  it('parses cross-sheet ranges with absolute flags', () => {
    const range = Sheet.parseReference("Sheet2!$A$1:B9");
    assert.equal(range.start.sheet, 'Sheet2');
    assert.equal(range.start.rowAbsolute, true);
    assert.equal(range.start.colAbsolute, true);
    assert.equal(range.end.row, 8);
    assert.equal(range.end.col, 1);
  });

  it('converts address to string', () => {
    const addr = { row: 0, col: 0 };
    assert.equal(Sheet.addressToString(addr), 'A1');
  });

  it('converts absolute address to string', () => {
    const addr = { row: 0, col: 0, rowAbsolute: true, colAbsolute: true };
    assert.equal(Sheet.addressToString(addr), '$A$1');
  });

  it('converts cross-sheet address to string', () => {
    const addr = { sheet: 'Sheet2', row: 0, col: 0 };
    assert.equal(Sheet.addressToString(addr), "'Sheet2'!A1");
  });

  it('converts range to string', () => {
    const range = {
      start: { row: 0, col: 0 },
      end: { row: 8, col: 1 },
    };
    assert.equal(Sheet.rangeToString(range), 'A1:B9');
  });
});

describe('Workbook', () => {
  let workbook;

  before(() => {
    workbook = Workbook.create('Test Workbook');
  });

  it('creates a workbook with default sheet', () => {
    assert.equal(workbook.name, 'Test Workbook');
    assert.equal(workbook.sheetCount, 1);
    assert.ok(workbook.getActiveSheet());
    assert.equal(workbook.getActiveSheet().name, 'Sheet1');
  });

  it('creates workbook with 3 sheets', () => {
    const wb = Workbook.create('Three Sheets');
    wb.addSheet('Sheet2');
    wb.addSheet('Sheet3');
    assert.equal(wb.sheetCount, 3);
  });

  it('sets cell A1=42 on Sheet1 and verifies JSON round-trip', () => {
    const wb = Workbook.create('Round Trip Test');
    wb.setCell('Sheet1', 0, 0, 42);

    const json = wb.toJSON();
    const restored = Workbook.fromJSON(json);

    assert.equal(restored.name, 'Round Trip Test');
    assert.equal(restored.sheetCount, 1);
    assert.equal(restored.getValue('Sheet1', 0, 0), 42);
  });

  it('sets formula and verifies formula string stored separately from computed value', () => {
    const wb = Workbook.create('Formula Test');
    wb.setFormula('Sheet1', 1, 1, '=SUM(A1:B2)');
    const cell = wb.getCell('Sheet1', 1, 1);
    
    assert.ok(cell.isFormula);
    assert.equal(cell.formula, '=SUM(A1:B2)');
    // The raw value should be a FormulaValue object
    assert.ok(cell.value && cell.value.__formula === true);
    assert.equal(cell.value.expression, '=SUM(A1:B2)');
    
    // Set computed value
    cell.computedValue = 100;
    assert.equal(cell.computedValue, 100);
    assert.equal(cell.displayValue, 100);
  });

  it('creates #DIV/0! error cell and verifies error type and display string', () => {
    const wb = Workbook.create('Error Test');
    wb.setCell('Sheet1', 2, 2, CellError.DIV_ZERO);
    
    const value = wb.getValue('Sheet1', 2, 2);
    assert.equal(value, '#DIV/0!');
    
    const cell = wb.getCell('Sheet1', 2, 2);
    assert.ok(cell.isError);
    assert.equal(cell.displayValue, '#DIV/0!');
  });

  it('parses Sheet2!$A$1:B9 into CellRange with absolute flags', () => {
    const range = Sheet.parseReference("Sheet2!$A$1:B9");
    
    assert.equal(range.start.sheet, 'Sheet2');
    assert.equal(range.start.row, 0);
    assert.equal(range.start.col, 0);
    assert.equal(range.start.rowAbsolute, true);
    assert.equal(range.start.colAbsolute, true);
    
    assert.equal(range.end.row, 8);
    assert.equal(range.end.col, 1);
    assert.equal(range.end.rowAbsolute, false);
    assert.equal(range.end.colAbsolute, false);
  });

  it('sets cell at (1000000, 16384) and retrieves it, verifies Map size is 1', () => {
    const wb = Workbook.create('Sparse Test');
    wb.setCell('Sheet1', 1000000, 16384, 'sparse value');
    
    const value = wb.getValue('Sheet1', 1000000, 16384);
    assert.equal(value, 'sparse value');
    
    const sheet = wb.getSheet('Sheet1');
    assert.ok(sheet);
    assert.equal(sheet.cellCount, 1);
  });

  it('serializes and deserializes workbook with multiple sheets', () => {
    const wb = Workbook.create('Multi Sheet');
    wb.addSheet('Sheet2');
    wb.addSheet('Sheet3');
    
    wb.setCell('Sheet1', 0, 0, 'Sheet1 data');
    wb.setCell('Sheet2', 1, 1, 'Sheet2 data');
    wb.setFormula('Sheet3', 2, 2, '=A1+B1');
    
    const json = wb.toJSON();
    const restored = Workbook.fromJSON(json);
    
    assert.equal(restored.name, 'Multi Sheet');
    assert.equal(restored.sheetCount, 3);
    assert.equal(restored.getValue('Sheet1', 0, 0), 'Sheet1 data');
    assert.equal(restored.getValue('Sheet2', 1, 1), 'Sheet2 data');
    assert.ok(restored.getCell('Sheet3', 2, 2).isFormula);
  });

  it('sets active sheet', () => {
    const wb = Workbook.create('Active Sheet Test');
    wb.addSheet('Sheet2');
    wb.addSheet('Sheet3');
    
    assert.ok(wb.setActiveSheet('Sheet2'));
    assert.equal(wb.getActiveSheet().name, 'Sheet2');
    
    assert.ok(wb.setActiveSheet('Sheet3'));
    assert.equal(wb.getActiveSheet().name, 'Sheet3');
  });

  it('gets sheet by name', () => {
    const wb = Workbook.create('Get Sheet Test');
    wb.addSheet('MySheet');
    
    const sheet = wb.getSheet('MySheet');
    assert.ok(sheet);
    assert.equal(sheet.name, 'MySheet');
  });

  it('deletes sheet but not the last one', () => {
    const wb = Workbook.create('Delete Test');
    wb.addSheet('Sheet2');
    
    assert.ok(wb.deleteSheet('Sheet2'));
    assert.equal(wb.sheetCount, 1);
    
    // Cannot delete last sheet
    assert.equal(wb.deleteSheet('Sheet1'), false);
    assert.equal(wb.sheetCount, 1);
  });

  it('uses setCellByRef and getValueByRef with A1 references', () => {
    const wb = Workbook.create('Ref Test');
    wb.setCellByRef('A1', 100);
    wb.setCellByRef('B2', 200);
    
    assert.equal(wb.getValueByRef('A1'), 100);
    assert.equal(wb.getValueByRef('B2'), 200);
  });

  it('uses setCellByRef with cross-sheet references', () => {
    const wb = Workbook.create('Cross Sheet Ref');
    wb.addSheet('Sheet2');
    wb.setCellByRef("Sheet2!A1", 'cross sheet');
    
    assert.equal(wb.getValueByRef("Sheet2!A1"), 'cross sheet');
  });

  it('clones workbook correctly', () => {
    const wb = Workbook.create('Clone Test');
    wb.setCell('Sheet1', 0, 0, 'original');
    wb.addSheet('Sheet2');
    wb.setCell('Sheet2', 1, 1, 'sheet2 data');
    
    const clone = wb.clone();
    
    assert.equal(clone.name, 'Clone Test');
    assert.equal(clone.sheetCount, 2);
    assert.equal(clone.getValue('Sheet1', 0, 0), 'original');
    assert.equal(clone.getValue('Sheet2', 1, 1), 'sheet2 data');
    assert.notEqual(clone.id, wb.id); // Different IDs
  });
});