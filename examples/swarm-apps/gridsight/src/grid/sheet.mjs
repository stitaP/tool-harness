/**
 * GridSight Sheet class (US0021).
 * Manages 2D cell array via sparse Map (key: `${row},${col}`), dimensions, name, and cell get/set.
 */

import { Cell } from './cell.mjs';
import { CellError } from './types.mjs';

function makeKey(row, col) {
  return `${row},${col}`;
}

function parseKey(key) {
  const [rowStr, colStr] = key.split(',');
  return { row: parseInt(rowStr, 10), col: parseInt(colStr, 10) };
}

export class Sheet {
  constructor(id, name = 'Sheet1') {
    this.id = id;
    this.name = name;
    this.cells = new Map();
    this._rowCount = 0;
    this._colCount = 0;
  }

  // Get the number of rows that have at least one cell
  get rowCount() {
    return this._rowCount;
  }

  // Get the number of columns that have at least one cell
  get colCount() {
    return this._colCount;
  }

  // Get the total number of cells stored
  get cellCount() {
    return this.cells.size;
  }

  // Get a cell at (row, col) - returns undefined if not set
  getCell(row, col) {
    return this.cells.get(makeKey(row, col));
  }

  // Get a cell value at (row, col) - returns undefined if not set
  getValue(row, col) {
    const cell = this.getCell(row, col);
    return cell?.value;
  }

  // Set a cell at (row, col) with a value
  setCell(row, col, value, format = undefined) {
    const key = makeKey(row, col);
    let cell = this.cells.get(key);
    
    if (!cell) {
      cell = new Cell(value, format);
      this.cells.set(key, cell);
    } else {
      cell.value = value;
      if (format) cell.format = format;
    }
    
    // Update dimensions
    this._rowCount = Math.max(this._rowCount, row + 1);
    this._colCount = Math.max(this._colCount, col + 1);
    
    return cell;
  }

  // Set a cell with a formula
  setFormula(row, col, formula, format = undefined) {
    const cell = this.setCell(row, col, formula, format);
    cell.formula = formula;
    return cell;
  }

  // Set an error value
  setError(row, col, error) {
    return this.setCell(row, col, error);
  }

  // Delete a cell at (row, col)
  deleteCell(row, col) {
    const key = makeKey(row, col);
    const deleted = this.cells.delete(key);
    
    if (deleted) {
      // Recalculate dimensions if needed
      this.recalculateDimensions();
    }
    
    return deleted;
  }

  // Clear all cells
  clear() {
    this.cells.clear();
    this._rowCount = 0;
    this._colCount = 0;
  }

  // Recalculate row/col counts from existing cells
  recalculateDimensions() {
    let maxRow = 0;
    let maxCol = 0;
    
    for (const key of this.cells.keys()) {
      const { row, col } = parseKey(key);
      maxRow = Math.max(maxRow, row + 1);
      maxCol = Math.max(maxCol, col + 1);
    }
    
    this._rowCount = maxRow;
    this._colCount = maxCol;
  }

  // Get all cells as an array of [key, Cell] pairs
  getAllCells() {
    return Array.from(this.cells.entries());
  }

  // Get cells in a range
  getCellsInRange(range) {
    const result = new Map();
    const startRow = range.start.row;
    const startCol = range.start.col;
    const endRow = range.end.row;
    const endCol = range.end.col;
    
    for (const [key, cell] of this.cells.entries()) {
      const { row, col } = parseKey(key);
      if (row >= startRow && row <= endRow && col >= startCol && col <= endCol) {
        result.set(key, cell);
      }
    }
    
    return result;
  }

  // Serialize to JSON for storage
  toJSON() {
    const cells = {};
    
    for (const [key, cell] of this.cells.entries()) {
      cells[key] = cell.toJSON();
    }
    
    return {
      id: this.id,
      name: this.name,
      cells,
      rowCount: this._rowCount,
      colCount: this._colCount,
    };
  }

  // Create a Sheet from serialized JSON
  static fromJSON(data) {
    const sheet = new Sheet(data.id, data.name);
    sheet._rowCount = data.rowCount;
    sheet._colCount = data.colCount;
    
    for (const [key, cellData] of Object.entries(data.cells)) {
      sheet.cells.set(key, Cell.fromJSON(cellData));
    }
    
    return sheet;
  }

  // Parse A1-style reference (e.g., "A1", "$A$1", "Sheet2!A1", "A1:B9")
  static parseReference(ref) {
    // Handle range (contains ':')
    if (ref.includes(':')) {
      const [startRef, endRef] = ref.split(':');
      return {
        start: Sheet.parseSingleReference(startRef),
        end: Sheet.parseSingleReference(endRef),
      };
    }
    
    return Sheet.parseSingleReference(ref);
  }

  // Parse a single cell reference (e.g., "A1", "$A$1", "Sheet2!A1")
  static parseSingleReference(ref) {
    let sheet = undefined;
    let cellRef = ref;
    
    // Check for sheet prefix (e.g., "Sheet2!A1")
    const sheetMatch = ref.match(/^'?([^'!]+)'?!(.+)$/);
    if (sheetMatch) {
      sheet = sheetMatch[1];
      cellRef = sheetMatch[2];
    }
    
    // Parse absolute flags and cell reference
    let rowAbsolute = false;
    let colAbsolute = false;
    let cleanRef = cellRef;
    
    if (cellRef.startsWith('$')) {
      colAbsolute = true;
      cleanRef = cellRef.slice(1);
    }
    
    // Check for $ in row part (e.g., "A$1" or "$A$1")
    const rowDollarIndex = cleanRef.indexOf('$', 1);
    if (rowDollarIndex > 0) {
      rowAbsolute = true;
      cleanRef = cleanRef.slice(0, rowDollarIndex) + cleanRef.slice(rowDollarIndex + 1);
    }
    
    // Parse column letters and row number
    const match = /^([A-Za-z]+)(\d+)$/.exec(cleanRef);
    if (!match) {
      throw new Error(`Invalid cell reference: ${ref}`);
    }
    
    let col = 0;
    const letters = match[1].toUpperCase();
    for (const ch of letters) {
      col = col * 26 + (ch.charCodeAt(0) - 64);
    }
    col -= 1; // Convert to 0-based
    
    const row = parseInt(match[2], 10) - 1; // Convert to 0-based
    
    if (!Number.isInteger(row) || row < 0) {
      throw new Error(`Invalid cell reference: ${ref}`);
    }
    
    return { sheet, row, col, rowAbsolute, colAbsolute };
  }

  // Convert a CellAddress to A1-style string
  static addressToString(addr) {
    let result = '';
    
    if (addr.sheet) {
      result += `'${addr.sheet}'!`;
    }
    
    if (addr.colAbsolute) result += '$';
    
    // Convert column number to letters
    let col = addr.col + 1; // Convert to 1-based
    let letters = '';
    while (col > 0) {
      const rem = (col - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      col = Math.floor((col - 1) / 26);
    }
    result += letters;
    
    if (addr.rowAbsolute) result += '$';
    result += (addr.row + 1).toString(); // Convert to 1-based
    
    return result;
  }

  // Convert a CellRange to A1-style string
  static rangeToString(range) {
    return `${Sheet.addressToString(range.start)}:${Sheet.addressToString(range.end)}`;
  }
}