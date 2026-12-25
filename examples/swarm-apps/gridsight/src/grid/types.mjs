/**
 * GridSight core grid model types (US0021).
 * JavaScript types for Workbook, Sheet, Cell, CellValue, CellError, and cell addressing.
 */

// CellError enum matching spec error values
export const CellError = Object.freeze({
  DIV_ZERO: '#DIV/0!',
  REF: '#REF!',
  NAME: '#NAME?',
  VALUE: '#VALUE!',
  NA: '#N/A',
  CYCLE: '#CYCLE!',
});

// Formula value wrapper to distinguish formulas from plain strings
export function isFormulaValue(val) {
  return val && typeof val === 'object' && val.__formula === true;
}

export function createFormulaValue(expression) {
  return Object.freeze({ __formula: true, expression });
}

// Cell address with optional absolute flags for row/column
export function createCellAddress(row, col, options = {}) {
  return Object.freeze({
    sheet: options.sheet,
    row,
    col,
    rowAbsolute: options.rowAbsolute || false,
    colAbsolute: options.colAbsolute || false,
  });
}

// Cell range (e.g., A1:B9, Sheet2!$A$1:B9)
export function createCellRange(start, end) {
  return Object.freeze({ start, end });
}

// Cell format options
export function createCellFormat(options = {}) {
  return Object.freeze({
    numberFormat: options.numberFormat,
    bold: options.bold,
    italic: options.italic,
    underline: options.underline,
    fontSize: options.fontSize,
    fontFamily: options.fontFamily,
    textColor: options.textColor,
    backgroundColor: options.backgroundColor,
    horizontalAlign: options.horizontalAlign,
    verticalAlign: options.verticalAlign,
  });
}