/**
 * GridSight Command Pattern for Undo/Redo (US00214).
 * Defines Command interface and concrete command implementations for all mutations.
 */

import { Workbook } from './workbook.mjs';
import { Sheet } from './sheet.mjs';
import { Cell } from './cell.mjs';

/**
 * Base Command interface.
 * All commands must implement execute(), undo(), and redo().
 */
export class Command {
  constructor(description = 'Command') {
    this.description = description;
  }

  /**
   * Execute the command (apply the change).
   * @returns {any} Result of the command execution
   */
  execute() {
    throw new Error('execute() must be implemented by subclass');
  }

  /**
   * Undo the command (revert the change).
   */
  undo() {
    throw new Error('undo() must be implemented by subclass');
  }

  /**
   * Redo the command (re-apply the change after undo).
   * Default implementation just calls execute().
   */
  redo() {
    return this.execute();
  }
}

/**
 * Command to set a cell value.
 */
export class SetValueCommand extends Command {
  constructor(workbook, sheetId, row, col, newValue, newFormat = undefined, description = 'Set cell value') {
    super(description);
    this.workbook = workbook;
    this.sheetId = sheetId;
    this.row = row;
    this.col = col;
    this.newValue = newValue;
    this.newFormat = newFormat;
    this.oldValue = undefined;
    this.oldFormula = undefined;
    this.oldFormat = undefined;
    this.oldComputedValue = undefined;
  }

  execute() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) throw new Error(`Sheet not found: ${this.sheetId}`);

    const cell = sheet.getCell(this.row, this.col);
    if (cell) {
      this.oldValue = cell.value;
      this.oldFormula = cell.formula;
      this.oldFormat = cell.format;
      this.oldComputedValue = cell.computedValue;
    } else {
      this.oldValue = undefined;
      this.oldFormula = undefined;
      this.oldFormat = undefined;
      this.oldComputedValue = undefined;
    }

    if (this.newValue !== undefined && String(this.newValue).startsWith('=')) {
      sheet.setFormula(this.row, this.col, this.newValue, this.newFormat);
    } else {
      sheet.setCell(this.row, this.col, this.newValue, this.newFormat);
    }

    this.workbook.updatedAt = new Date();
    return true;
  }

  undo() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) return;

    if (this.oldValue === undefined) {
      sheet.deleteCell(this.row, this.col);
    } else if (this.oldFormula !== undefined) {
      sheet.setFormula(this.row, this.col, this.oldFormula, this.oldFormat);
      const cell = sheet.getCell(this.row, this.col);
      if (cell) cell.computedValue = this.oldComputedValue;
    } else {
      sheet.setCell(this.row, this.col, this.oldValue, this.oldFormat);
    }

    this.workbook.updatedAt = new Date();
  }
}

/**
 * Command to set a cell formula.
 */
export class SetFormulaCommand extends Command {
  constructor(workbook, sheetId, row, col, formula, format = undefined, description = 'Set cell formula') {
    super(description);
    this.workbook = workbook;
    this.sheetId = sheetId;
    this.row = row;
    this.col = col;
    this.formula = formula;
    this.format = format;
    this.oldValue = undefined;
    this.oldFormula = undefined;
    this.oldFormat = undefined;
    this.oldComputedValue = undefined;
  }

  execute() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) throw new Error(`Sheet not found: ${this.sheetId}`);

    const cell = sheet.getCell(this.row, this.col);
    if (cell) {
      this.oldValue = cell.value;
      this.oldFormula = cell.formula;
      this.oldFormat = cell.format;
      this.oldComputedValue = cell.computedValue;
    }

    sheet.setFormula(this.row, this.col, this.formula, this.format);
    this.workbook.updatedAt = new Date();
    return true;
  }

  undo() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) return;

    if (this.oldValue === undefined) {
      sheet.deleteCell(this.row, this.col);
    } else if (this.oldFormula !== undefined) {
      sheet.setFormula(this.row, this.col, this.oldFormula, this.oldFormat);
      const cell = sheet.getCell(this.row, this.col);
      if (cell) cell.computedValue = this.oldComputedValue;
    } else {
      sheet.setCell(this.row, this.col, this.oldValue, this.oldFormat);
    }

    this.workbook.updatedAt = new Date();
  }
}

/**
 * Command to insert a row.
 */
export class InsertRowCommand extends Command {
  constructor(workbook, sheetId, rowIndex, description = 'Insert row') {
    super(description);
    this.workbook = workbook;
    this.sheetId = sheetId;
    this.rowIndex = rowIndex;
    this.shiftedCells = new Map(); // key -> { row, col, cell }
  }

  execute() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) throw new Error(`Sheet not found: ${this.sheetId}`);

    // Collect all cells at or below the insertion row
    for (const [key, cell] of sheet.cells.entries()) {
      const { row, col } = Sheet.parseKey(key);
      if (row >= this.rowIndex) {
        // Create a proper Cell instance to preserve methods
        const cellCopy = new Cell(cell.value, cell.format);
        cellCopy._formula = cell.formula;
        cellCopy._computedValue = cell.computedValue;
        this.shiftedCells.set(key, { row, col, cell: cellCopy });
      }
    }

    // Remove shifted cells from original positions
    for (const key of this.shiftedCells.keys()) {
      sheet.cells.delete(key);
    }

    // Re-insert at new positions (row + 1)
    for (const [, { row, col, cell }] of this.shiftedCells.entries()) {
      const newKey = `${row + 1},${col}`;
      sheet.cells.set(newKey, cell);
    }

    sheet._rowCount = Math.max(sheet._rowCount, this.rowIndex + 1);
    this.workbook.updatedAt = new Date();
    return true;
  }

  undo() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) return;

    // Remove cells at shifted positions
    for (const [, { row, col }] of this.shiftedCells.entries()) {
      const shiftedKey = `${row + 1},${col}`;
      sheet.cells.delete(shiftedKey);
    }

    // Restore cells to original positions
    for (const [key, { row, col, cell }] of this.shiftedCells.entries()) {
      sheet.cells.set(key, cell);
    }

    sheet.recalculateDimensions();
    this.workbook.updatedAt = new Date();
  }
}

/**
 * Command to delete a row.
 */
export class DeleteRowCommand extends Command {
  constructor(workbook, sheetId, rowIndex, description = 'Delete row') {
    super(description);
    this.workbook = workbook;
    this.sheetId = sheetId;
    this.rowIndex = rowIndex;
    this.deletedCells = new Map(); // key -> cell
    this.shiftedCells = new Map(); // key -> { row, col, cell }
  }

  execute() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) throw new Error(`Sheet not found: ${this.sheetId}`);

    // Collect cells in the deleted row
    for (const [key, cell] of sheet.cells.entries()) {
      const { row, col } = Sheet.parseKey(key);
      if (row === this.rowIndex) {
        // Create a proper Cell instance to preserve methods
        const cellCopy = new Cell(cell.value, cell.format);
        cellCopy._formula = cell.formula;
        cellCopy._computedValue = cell.computedValue;
        this.deletedCells.set(key, cellCopy);
      } else if (row > this.rowIndex) {
        // Create a proper Cell instance to preserve methods
        const cellCopy = new Cell(cell.value, cell.format);
        cellCopy._formula = cell.formula;
        cellCopy._computedValue = cell.computedValue;
        this.shiftedCells.set(key, { row, col, cell: cellCopy });
      }
    }

    // Remove deleted row cells
    for (const key of this.deletedCells.keys()) {
      sheet.cells.delete(key);
    }

    // Remove shifted cells from original positions
    for (const key of this.shiftedCells.keys()) {
      sheet.cells.delete(key);
    }

    // Re-insert shifted cells at new positions (row - 1)
    for (const [, { row, col, cell }] of this.shiftedCells.entries()) {
      const newKey = `${row - 1},${col}`;
      sheet.cells.set(newKey, cell);
    }

    sheet.recalculateDimensions();
    this.workbook.updatedAt = new Date();
    return true;
  }

  undo() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) return;

    // Remove shifted cells from current positions
    for (const [, { row, col }] of this.shiftedCells.entries()) {
      const shiftedKey = `${row - 1},${col}`;
      sheet.cells.delete(shiftedKey);
    }

    // Restore shifted cells to original positions
    for (const [key, { row, col, cell }] of this.shiftedCells.entries()) {
      sheet.cells.set(key, cell);
    }

    // Restore deleted row cells
    for (const [key, cell] of this.deletedCells.entries()) {
      sheet.cells.set(key, cell);
    }

    sheet.recalculateDimensions();
    this.workbook.updatedAt = new Date();
  }
}

/**
 * Command to insert a column.
 */
export class InsertColumnCommand extends Command {
  constructor(workbook, sheetId, colIndex, description = 'Insert column') {
    super(description);
    this.workbook = workbook;
    this.sheetId = sheetId;
    this.colIndex = colIndex;
    this.shiftedCells = new Map();
  }

  execute() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) throw new Error(`Sheet not found: ${this.sheetId}`);

    for (const [key, cell] of sheet.cells.entries()) {
      const { row, col } = Sheet.parseKey(key);
      if (col >= this.colIndex) {
        this.shiftedCells.set(key, { row, col, cell: { ...cell } });
      }
    }

    for (const key of this.shiftedCells.keys()) {
      sheet.cells.delete(key);
    }

    for (const [, { row, col, cell }] of this.shiftedCells.entries()) {
      const newKey = `${row},${col + 1}`;
      sheet.cells.set(newKey, cell);
    }

    sheet._colCount = Math.max(sheet._colCount, this.colIndex + 1);
    this.workbook.updatedAt = new Date();
    return true;
  }

  undo() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) return;

    for (const [, { row, col }] of this.shiftedCells.entries()) {
      const shiftedKey = `${row},${col + 1}`;
      sheet.cells.delete(shiftedKey);
    }

    for (const [key, { row, col, cell }] of this.shiftedCells.entries()) {
      sheet.cells.set(key, cell);
    }

    sheet.recalculateDimensions();
    this.workbook.updatedAt = new Date();
  }
}

/**
 * Command to delete a column.
 */
export class DeleteColumnCommand extends Command {
  constructor(workbook, sheetId, colIndex, description = 'Delete column') {
    super(description);
    this.workbook = workbook;
    this.sheetId = sheetId;
    this.colIndex = colIndex;
    this.deletedCells = new Map();
    this.shiftedCells = new Map();
  }

  execute() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) throw new Error(`Sheet not found: ${this.sheetId}`);

    for (const [key, cell] of sheet.cells.entries()) {
      const { row, col } = Sheet.parseKey(key);
      if (col === this.colIndex) {
        this.deletedCells.set(key, cell);
      } else if (col > this.colIndex) {
        this.shiftedCells.set(key, { row, col, cell: { ...cell } });
      }
    }

    for (const key of this.deletedCells.keys()) {
      sheet.cells.delete(key);
    }

    for (const key of this.shiftedCells.keys()) {
      sheet.cells.delete(key);
    }

    for (const [, { row, col, cell }] of this.shiftedCells.entries()) {
      const newKey = `${row},${col - 1}`;
      sheet.cells.set(newKey, cell);
    }

    sheet.recalculateDimensions();
    this.workbook.updatedAt = new Date();
    return true;
  }

  undo() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) return;

    for (const [, { row, col }] of this.shiftedCells.entries()) {
      const shiftedKey = `${row},${col - 1}`;
      sheet.cells.delete(shiftedKey);
    }

    for (const [key, { row, col, cell }] of this.shiftedCells.entries()) {
      sheet.cells.set(key, cell);
    }

    for (const [key, cell] of this.deletedCells.entries()) {
      sheet.cells.set(key, cell);
    }

    sheet.recalculateDimensions();
    this.workbook.updatedAt = new Date();
  }
}

/**
 * Command to set cell format.
 */
export class SetFormatCommand extends Command {
  constructor(workbook, sheetId, row, col, format, description = 'Set cell format') {
    super(description);
    this.workbook = workbook;
    this.sheetId = sheetId;
    this.row = row;
    this.col = col;
    this.newFormat = format;
    this.oldFormat = undefined;
  }

  execute() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) throw new Error(`Sheet not found: ${this.sheetId}`);

    const cell = sheet.getCell(this.row, this.col);
    if (cell) {
      this.oldFormat = cell.format;
      cell.format = this.newFormat;
    } else {
      sheet.setCell(this.row, this.col, '', this.newFormat);
    }

    this.workbook.updatedAt = new Date();
    return true;
  }

  undo() {
    const sheet = this.workbook.getSheet(this.sheetId);
    if (!sheet) return;

    const cell = sheet.getCell(this.row, this.col);
    if (cell) {
      cell.format = this.oldFormat;
    }

    this.workbook.updatedAt = new Date();
  }
}

/**
 * Command batch for grouping multiple commands (e.g., for paste operations).
 */
export class CommandBatch extends Command {
  constructor(commands = [], description = 'Batch command') {
    super(description);
    this.commands = commands;
  }

  addCommand(command) {
    this.commands.push(command);
  }

  execute() {
    for (const cmd of this.commands) {
      cmd.execute();
    }
    return true;
  }

  undo() {
    // Undo in reverse order
    for (let i = this.commands.length - 1; i >= 0; i--) {
      this.commands[i].undo();
    }
  }

  redo() {
    for (const cmd of this.commands) {
      cmd.redo();
    }
  }
}

// Helper function to parse key (copied from sheet.mjs for use in commands)
function parseKey(key) {
  const [rowStr, colStr] = key.split(',');
  return { row: parseInt(rowStr, 10), col: parseInt(colStr, 10) };
}

// Attach to Sheet for use in commands
Sheet.parseKey = parseKey;

// Also add makeKey function
function makeKey(row, col) {
  return `${row},${col}`;
}
Sheet.makeKey = makeKey;