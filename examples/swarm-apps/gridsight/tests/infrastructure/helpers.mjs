// Test helpers for GridSight unit tests: mock workbooks, mock grids and
// assertion helpers for cell values and formula results.
import assert from 'node:assert/strict';

/**
 * Build a mock workbook: { id, name, sheets: [...] }.
 * Each sheet: { id, workbookId, name, position, cells: Map("row,col" -> cell) }.
 * A cell: { row, col, value, formula }.
 */
export function mockWorkbook(options = {}) {
  const id = options.id ?? 'wb-mock';
  const name = options.name ?? 'Mock Workbook';
  const workbook = { id, name, sheets: [] };
  const sheetSpecs = options.sheets ?? [{ name: 'Sheet1' }];
  sheetSpecs.forEach((spec, position) => {
    workbook.sheets.push(mockSheet({ ...spec, workbookId: id, position }));
  });
  return workbook;
}

/**
 * Build a mock sheet. `cells` may be an array of { row, col, value?, formula? }
 * or an object map of "row,col" -> { value?, formula? }.
 */
export function mockSheet(options = {}) {
  const sheet = {
    id: options.id ?? `sh-${(options.position ?? 0) + 1}`,
    workbookId: options.workbookId ?? 'wb-mock',
    name: options.name ?? 'Sheet1',
    position: options.position ?? 0,
    cells: new Map(),
  };
  const cells = options.cells ?? [];
  const entries = Array.isArray(cells)
    ? cells.map((c) => [`${c.row},${c.col}`, c])
    : Object.entries(cells);
  for (const [key, c] of entries) {
    const [row, col] = key.split(',').map(Number);
    sheet.cells.set(key, { row, col, value: c.value, formula: c.formula });
  }
  return sheet;
}

/**
 * Build a mock grid: a 2D array of cell values plus lookup helpers.
 * `rows` is an array of arrays (row-major). Cell refs are 1-based A1 style.
 */
export function mockGrid(rows = []) {
  const data = rows.map((row) => [...row]);
  const colName = (col) => {
    let name = '';
    let n = col;
    while (n > 0) {
      const rem = (n - 1) % 26;
      name = String.fromCharCode(65 + rem) + name;
      n = Math.floor((n - 1) / 26);
    }
    return name;
  };
  return {
    rows: data,
    get rowCount() { return data.length; },
    get colCount() { return data.reduce((max, r) => Math.max(max, r.length), 0); },
    cell(row, col) {
      return data[row - 1]?.[col - 1];
    },
    ref(row, col) {
      return `${colName(col)}${row}`;
    },
    set(row, col, value) {
      while (data.length < row) data.push([]);
      data[row - 1][col - 1] = value;
    },
  };
}

/**
 * Assert the value of a cell in a mock sheet.
 * Call as assertCellValue(sheet, row, col, expected) or
 * assertCellValue(sheet, "row,col", expected).
 */
export function assertCellValue(sheet, row, col, expected) {
  const key = typeof row === 'string' ? row : `${row},${col}`;
  const expectedValue = typeof row === 'string' ? col : expected;
  const cell = sheet.cells.get(key);
  assert.ok(cell, `expected cell ${key} to exist in sheet ${sheet.name}`);
  assert.deepEqual(cell.value, expectedValue, `cell ${key} value mismatch`);
}

/**
 * Assert the evaluated result of a formula cell.
 * Call as assertFormulaResult(sheet, row, col, expected) or
 * assertFormulaResult(sheet, "row,col", expected).
 */
export function assertFormulaResult(sheet, row, col, expected) {
  const key = typeof row === 'string' ? row : `${row},${col}`;
  const expectedValue = typeof row === 'string' ? col : expected;
  const cell = sheet.cells.get(key);
  assert.ok(cell, `expected cell ${key} to exist in sheet ${sheet.name}`);
  assert.ok(cell.formula, `cell ${key} has no formula`);
  assert.deepEqual(cell.value, expected, `formula ${cell.formula} result mismatch at ${key}`);
}
