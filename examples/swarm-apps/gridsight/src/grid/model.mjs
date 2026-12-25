/**
 * GridSight GridModel with Undo/Redo Stack (US00214).
 * Wraps Workbook and provides command history with max depth.
 */

import { Workbook } from './workbook.mjs';
import { Sheet } from './sheet.mjs';
import { Cell } from './cell.mjs';
import { 
  Command, 
  SetValueCommand, 
  SetFormulaCommand, 
  InsertRowCommand, 
  DeleteRowCommand,
  InsertColumnCommand,
  DeleteColumnCommand,
  SetFormatCommand,
  CommandBatch
} from './commands.mjs';
import { clipboardManager, copyRange, pasteRange } from './clipboard.mjs';
import { fillDown, fillRight, autoFill, detectPattern, generatePatternValues } from './fill.mjs';
import { FormatParser, BuiltInFormats, formatValue, detectFormat } from './formats.mjs';

/**
 * Default maximum undo stack depth.
 */
const DEFAULT_MAX_UNDO_DEPTH = 100;

/**
 * GridModel - Main spreadsheet model with undo/redo support.
 */
export class GridModel {
  constructor(options = {}) {
    this.workbook = options.workbook || new Workbook(options.name, options.id);
    this.maxUndoDepth = options.maxUndoDepth || DEFAULT_MAX_UNDO_DEPTH;
    
    // Undo/redo stacks
    this.undoStack = [];
    this.redoStack = [];
    
    // Current sheet tracking
    this._activeSheetId = this.workbook.activeSheetId;
    
    // Clipboard
    this.clipboard = clipboardManager;
    
    // Format parser cache
    this._formatParsers = new Map();
  }

  // ===== Workbook/Sheet Access =====

  get id() {
    return this.workbook.id;
  }

  get name() {
    return this.workbook.name;
  }

  set name(value) {
    this.workbook.name = value;
  }

  get activeSheetId() {
    return this._activeSheetId;
  }

  get activeSheet() {
    return this.workbook.getSheet(this._activeSheetId);
  }

  get sheets() {
    return this.workbook.getSheets();
  }

  get sheetCount() {
    return this.workbook.sheetCount;
  }

  // ===== Sheet Management =====

  setActiveSheet(sheetIdOrName) {
    const result = this.workbook.setActiveSheet(sheetIdOrName);
    if (result) {
      this._activeSheetId = this.workbook.activeSheetId;
    }
    return result;
  }

  addSheet(name, id = undefined) {
    const sheet = this.workbook.addSheet(name, id);
    return sheet;
  }

  deleteSheet(sheetIdOrName) {
    return this.workbook.deleteSheet(sheetIdOrName);
  }

  getSheet(sheetIdOrName) {
    return this.workbook.getSheet(sheetIdOrName);
  }

  // ===== Cell Operations (with undo/redo) =====

  /**
   * Set a cell value with undo support.
   */
  setCell(sheetIdOrName, row, col, value, format = undefined) {
    const sheet = this.workbook.getOrCreateSheet(sheetIdOrName);
    const sheetId = sheet.id;
    
    const command = new SetValueCommand(this.workbook, sheetId, row, col, value, format);
    return this.executeCommand(command);
  }

  /**
   * Set a cell formula with undo support.
   */
  setFormula(sheetIdOrName, row, col, formula, format = undefined) {
    const sheet = this.workbook.getOrCreateSheet(sheetIdOrName);
    const sheetId = sheet.id;
    
    const command = new SetFormulaCommand(this.workbook, sheetId, row, col, formula, format);
    return this.executeCommand(command);
  }

  /**
   * Set cell format with undo support.
   */
  setFormat(sheetIdOrName, row, col, format) {
    const sheet = this.workbook.getOrCreateSheet(sheetIdOrName);
    const sheetId = sheet.id;
    
    const command = new SetFormatCommand(this.workbook, sheetId, row, col, format);
    return this.executeCommand(command);
  }

  /**
   * Get cell value.
   */
  getValue(sheetIdOrName, row, col) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    return sheet?.getValue(row, col);
  }

  /**
   * Get cell object.
   */
  getCell(sheetIdOrName, row, col) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    return sheet?.getCell(row, col);
  }

  /**
   * Get formatted display value for a cell.
   */
  getDisplayValue(sheetIdOrName, row, col) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    const cell = sheet?.getCell(row, col);
    if (!cell) return '';
    
    // Get the display value - if it's a formula object, use the formula string
    let value = cell.computedValue ?? cell.value;
    if (value && typeof value === 'object' && value.__formula === true) {
      value = cell.formula;
    }
    const format = cell.format;
    
    if (format) {
      const parser = this.getFormatParser(format);
      return parser.format(value);
    }
    
    return value !== undefined && value !== null ? String(value) : '';
  }

  // ===== Row/Column Operations (with undo/redo) =====

  /**
   * Insert a row.
   */
  insertRow(sheetIdOrName, rowIndex) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    const command = new InsertRowCommand(this.workbook, sheet.id, rowIndex);
    return this.executeCommand(command);
  }

  /**
   * Delete a row.
   */
  deleteRow(sheetIdOrName, rowIndex) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    const command = new DeleteRowCommand(this.workbook, sheet.id, rowIndex);
    return this.executeCommand(command);
  }

  /**
   * Insert a column.
   */
  insertColumn(sheetIdOrName, colIndex) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    const command = new InsertColumnCommand(this.workbook, sheet.id, colIndex);
    return this.executeCommand(command);
  }

  /**
   * Delete a column.
   */
  deleteColumn(sheetIdOrName, colIndex) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    const command = new DeleteColumnCommand(this.workbook, sheet.id, colIndex);
    return this.executeCommand(command);
  }

  // ===== Undo/Redo Stack Management =====

  /**
   * Execute a command and add to undo stack.
   */
  executeCommand(command) {
    command.execute();
    
    // Add to undo stack
    this.undoStack.push(command);
    
    // Limit stack depth
    if (this.undoStack.length > this.maxUndoDepth) {
      this.undoStack.shift();
    }
    
    // Clear redo stack on new action
    this.redoStack = [];
    
    this.workbook.updatedAt = new Date();
    return true;
  }

  /**
   * Undo the last command.
   */
  undo() {
    if (this.undoStack.length === 0) return false;
    
    const command = this.undoStack.pop();
    command.undo();
    this.redoStack.push(command);
    
    this.workbook.updatedAt = new Date();
    return true;
  }

  /**
   * Redo the last undone command.
   */
  redo() {
    if (this.redoStack.length === 0) return false;
    
    const command = this.redoStack.pop();
    command.redo();
    this.undoStack.push(command);
    
    this.workbook.updatedAt = new Date();
    return true;
  }

  /**
   * Check if undo is available.
   */
  canUndo() {
    return this.undoStack.length > 0;
  }

  /**
   * Check if redo is available.
   */
  canRedo() {
    return this.redoStack.length > 0;
  }

  /**
   * Get undo stack depth.
   */
  getUndoDepth() {
    return this.undoStack.length;
  }

  /**
   * Get redo stack depth.
   */
  getRedoDepth() {
    return this.redoStack.length;
  }

  /**
   * Clear undo/redo stacks.
   */
  clearHistory() {
    this.undoStack = [];
    this.redoStack = [];
  }

  /**
   * Get undo stack descriptions (for UI).
   */
  getUndoHistory() {
    return this.undoStack.map(cmd => cmd.description);
  }

  /**
   * Get redo stack descriptions (for UI).
   */
  getRedoHistory() {
    return this.redoStack.map(cmd => cmd.description);
  }

  // ===== Clipboard Operations =====

  /**
   * Copy a range to clipboard.
   */
  copy(sheetIdOrName, startRow, startCol, endRow, endCol) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    return this.clipboard.copy(this.workbook, sheet.id, startRow, startCol, endRow, endCol);
  }

  /**
   * Paste from clipboard.
   */
  paste(targetSheetIdOrName, targetRow, targetCol) {
    const sheet = this.workbook.getSheet(targetSheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${targetSheetIdOrName}`);
    
    const commandClasses = {
      SetValueCommand,
      SetFormulaCommand,
      CommandBatch,
    };
    
    const batch = this.clipboard.paste(this.workbook, sheet.id, targetRow, targetCol, commandClasses);
    if (batch) {
      this.undoStack.push(batch);
      if (this.undoStack.length > this.maxUndoDepth) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }
    return batch;
  }

  /**
   * Copy as text (for system clipboard).
   */
  copyAsText(sheetIdOrName, startRow, startCol, endRow, endCol) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    this.clipboard.copy(this.workbook, sheet.id, startRow, startCol, endRow, endCol);
    return this.clipboard.getText();
  }

  /**
   * Paste from text (from system clipboard).
   */
  pasteFromText(text, targetSheetIdOrName, targetRow, targetCol) {
    const sheet = this.workbook.getSheet(targetSheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${targetSheetIdOrName}`);
    
    this.clipboard.setText(text, sheet.name);
    
    const commandClasses = {
      SetValueCommand,
      SetFormulaCommand,
      CommandBatch,
    };
    
    return this.clipboard.paste(this.workbook, sheet.id, targetRow, targetCol, commandClasses);
  }

  // ===== Fill Operations =====

  /**
   * Fill down from a source range.
   */
  fillDown(sheetIdOrName, startRow, startCol, endRow, endCol, targetEndRow) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    const commandClasses = {
      SetValueCommand,
      SetFormulaCommand,
      CommandBatch,
    };
    
    const batch = fillDown(this.workbook, sheet.id, startRow, startCol, endRow, endCol, targetEndRow, commandClasses);
    if (batch) {
      batch.execute();
      this.undoStack.push(batch);
      if (this.undoStack.length > this.maxUndoDepth) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }
    return batch;
  }

  /**
   * Fill right from a source range.
   */
  fillRight(sheetIdOrName, startRow, startCol, endRow, endCol, targetEndCol) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    const commandClasses = {
      SetValueCommand,
      SetFormulaCommand,
      CommandBatch,
    };
    
    const batch = fillRight(this.workbook, sheet.id, startRow, startCol, endRow, endCol, targetEndCol, commandClasses);
    if (batch) {
      batch.execute();
      this.undoStack.push(batch);
      if (this.undoStack.length > this.maxUndoDepth) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }
    return batch;
  }

  /**
   * Auto-fill in any direction.
   */
  autoFill(sheetIdOrName, startRow, startCol, endRow, endCol, targetRow, targetCol) {
    const sheet = this.workbook.getSheet(sheetIdOrName);
    if (!sheet) throw new Error(`Sheet not found: ${sheetIdOrName}`);
    
    const commandClasses = {
      SetValueCommand,
      SetFormulaCommand,
      CommandBatch,
    };
    
    const batch = autoFill(this.workbook, sheet.id, startRow, startCol, endRow, endCol, targetRow, targetCol, commandClasses);
    if (batch) {
      batch.execute();
      this.undoStack.push(batch);
      if (this.undoStack.length > this.maxUndoDepth) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }
    return batch;
  }

  // ===== Format Operations =====

  /**
   * Get or create a FormatParser for a format string.
   */
  getFormatParser(formatString) {
    if (!this._formatParsers.has(formatString)) {
      this._formatParsers.set(formatString, new FormatParser(formatString));
    }
    return this._formatParsers.get(formatString);
  }

  /**
   * Apply a built-in format to a cell.
   */
  applyBuiltInFormat(sheetIdOrName, row, col, formatName) {
    const formatString = BuiltInFormats[formatName.toUpperCase()] || formatName;
    return this.setFormat(sheetIdOrName, row, col, formatString);
  }

  /**
   * Detect and apply best format for a cell value.
   */
  autoFormat(sheetIdOrName, row, col) {
    const cell = this.getCell(sheetIdOrName, row, col);
    if (!cell) return;
    
    const value = cell.computedValue ?? cell.value;
    const format = detectFormat(value);
    return this.setFormat(sheetIdOrName, row, col, format);
  }

  // ===== Serialization =====

  /**
   * Serialize to JSON.
   */
  toJSON() {
    return {
      workbook: this.workbook.toJSON(),
      activeSheetId: this._activeSheetId,
      maxUndoDepth: this.maxUndoDepth,
      // Note: undo/redo stacks are not serialized (session only)
    };
  }

  /**
   * Create GridModel from JSON.
   */
  static fromJSON(data) {
    const workbook = Workbook.fromJSON(data.workbook);
    const model = new GridModel({ 
      workbook, 
      maxUndoDepth: data.maxUndoDepth 
    });
    model._activeSheetId = data.activeSheetId || workbook.activeSheetId;
    return model;
  }

  /**
   * Clone the model (deep copy with new ID).
   */
  clone() {
    const json = this.toJSON();
    delete json.workbook.id;
    return GridModel.fromJSON(json);
  }
}

/**
 * Create a new GridModel with default workbook.
 */
export function createGridModel(name = 'Untitled workbook') {
  return new GridModel({ name });
}

export default GridModel;