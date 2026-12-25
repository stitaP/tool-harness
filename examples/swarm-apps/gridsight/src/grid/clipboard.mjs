/**
 * GridSight Clipboard Operations (US00214).
 * Copy/paste with relative reference shifting.
 */

import { Sheet } from './sheet.mjs';
import { Workbook } from './workbook.mjs';

/**
 * Clipboard data structure for copied range.
 */
export class ClipboardData {
  constructor(cells = new Map(), startRow = 0, startCol = 0, endRow = 0, endCol = 0, sheetName = '') {
    this.cells = cells; // Map of "row,col" -> { value, formula, format }
    this.startRow = startRow;
    this.startCol = startCol;
    this.endRow = endRow;
    this.endCol = endCol;
    this.sheetName = sheetName;
    this.rowCount = endRow - startRow + 1;
    this.colCount = endCol - startCol + 1;
  }

  /**
   * Get the value at a relative position within the copied range.
   */
  getRelative(rowOffset, colOffset) {
    const key = `${this.startRow + rowOffset},${this.startCol + colOffset}`;
    return this.cells.get(key);
  }

  /**
   * Serialize to JSON for system clipboard.
   */
  toJSON() {
    const cells = {};
    for (const [key, cellData] of this.cells.entries()) {
      cells[key] = cellData;
    }
    return {
      cells,
      startRow: this.startRow,
      startCol: this.startCol,
      endRow: this.endRow,
      endCol: this.endCol,
      sheetName: this.sheetName,
    };
  }

  /**
   * Create ClipboardData from JSON.
   */
  static fromJSON(data) {
    const cells = new Map();
    for (const [key, cellData] of Object.entries(data.cells)) {
      cells.set(key, cellData);
    }
    return new ClipboardData(cells, data.startRow, data.startCol, data.endRow, data.endCol, data.sheetName);
  }
}

/**
 * Adjust a cell reference by row/col offsets.
 * Handles absolute references ($A$1, A$1, $A1) correctly.
 */
export function adjustReference(ref, rowOffset, colOffset) {
  // Parse the reference to extract sheet, column, row, and absolute flags
  const parsed = Sheet.parseSingleReference(ref);
  if (!parsed) return ref;

  let { sheet, row, col, rowAbsolute, colAbsolute } = parsed;

  // Adjust row if not absolute
  if (!rowAbsolute) {
    row += rowOffset;
  }

  // Adjust column if not absolute
  if (!colAbsolute) {
    col += colOffset;
  }

  // Reconstruct the reference
  let result = '';
  if (sheet) {
    result += `'${sheet}'!`;
  }
  if (colAbsolute) result += '$';
  
  // Convert column number to letters
  let colNum = col + 1; // Convert to 1-based
  let letters = '';
  while (colNum > 0) {
    const rem = (colNum - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    colNum = Math.floor((colNum - 1) / 26);
  }
  result += letters;

  if (rowAbsolute) result += '$';
  result += (row + 1).toString(); // Convert to 1-based

  return result;
}

/**
 * Adjust all references in a formula string by row/col offsets.
 */
export function adjustFormulaReferences(formula, rowOffset, colOffset) {
  if (!formula || !formula.startsWith('=')) return formula;

  // Remove leading '=' for processing
  const expr = formula.slice(1);
  
  // Pattern to match cell references (including sheet references and absolute refs)
  // Matches: Sheet1!A1, $A$1, A$1, $A1, A1, AA100, etc.
  const refPattern = /'?[^'!\s]+'?!\$?[A-Za-z]+\$?\d+|\$?[A-Za-z]+\$?\d+/g;
  
  return '=' + expr.replace(refPattern, (match) => {
    return adjustReference(match, rowOffset, colOffset);
  });
}

/**
 * Copy a range of cells from a workbook.
 */
export function copyRange(workbook, sheetId, startRow, startCol, endRow, endCol) {
  const sheet = workbook.getSheet(sheetId);
  if (!sheet) throw new Error(`Sheet not found: ${sheetId}`);

  const cells = new Map();
  
  for (let row = startRow; row <= endRow; row++) {
    for (let col = startCol; col <= endCol; col++) {
      const cell = sheet.getCell(row, col);
      if (cell) {
        const key = `${row},${col}`;
        cells.set(key, {
          value: cell.value,
          formula: cell.formula,
          format: cell.format,
        });
      }
    }
  }

  return new ClipboardData(cells, startRow, startCol, endRow, endCol, sheet.name);
}

/**
 * Paste clipboard data to a target position with reference adjustment.
 * Returns a CommandBatch for undo/redo support.
 */
export function pasteRange(workbook, clipboardData, targetSheetId, targetRow, targetCol, commandClasses = {}) {
  const { SetValueCommand, SetFormulaCommand, CommandBatch } = commandClasses;
  
  const sheet = workbook.getSheet(targetSheetId);
  if (!sheet) throw new Error(`Sheet not found: ${targetSheetId}`);

  const rowOffset = targetRow - clipboardData.startRow;
  const colOffset = targetCol - clipboardData.startCol;

  const commands = [];

  for (let row = clipboardData.startRow; row <= clipboardData.endRow; row++) {
    for (let col = clipboardData.startCol; col <= clipboardData.endCol; col++) {
      const key = `${row},${col}`;
      const cellData = clipboardData.cells.get(key);
      
      if (!cellData) continue;

      const targetRowPos = row + rowOffset;
      const targetColPos = col + colOffset;

      if (cellData.formula) {
        // Adjust formula references
        const adjustedFormula = adjustFormulaReferences(cellData.formula, rowOffset, colOffset);
        
        if (SetFormulaCommand) {
          commands.push(new SetFormulaCommand(
            workbook, targetSheetId, targetRowPos, targetColPos, 
            adjustedFormula, cellData.format
          ));
        } else {
          sheet.setFormula(targetRowPos, targetColPos, adjustedFormula, cellData.format);
        }
      } else if (cellData.value !== undefined && cellData.value !== '') {
        if (SetValueCommand) {
          commands.push(new SetValueCommand(
            workbook, targetSheetId, targetRowPos, targetColPos,
            cellData.value, cellData.format
          ));
        } else {
          sheet.setCell(targetRowPos, targetColPos, cellData.value, cellData.format);
        }
      }
    }
  }

  if (CommandBatch && commands.length > 0) {
    return new CommandBatch(commands, `Paste ${clipboardData.rowCount}x${clipboardData.colCount} range`);
  }

  workbook.updatedAt = new Date();
  return null;
}

/**
 * Simple clipboard manager for the application.
 */
export class ClipboardManager {
  constructor() {
    this._clipboard = null;
  }

  get clipboard() {
    return this._clipboard;
  }

  set clipboard(data) {
    this._clipboard = data;
  }

  /**
   * Copy range to clipboard.
   */
  copy(workbook, sheetId, startRow, startCol, endRow, endCol) {
    this._clipboard = copyRange(workbook, sheetId, startRow, startCol, endRow, endCol);
    return this._clipboard;
  }

  /**
   * Paste from clipboard to target position.
   */
  paste(workbook, targetSheetId, targetRow, targetCol, commandClasses = {}) {
    if (!this._clipboard) return null;
    const batch = pasteRange(workbook, this._clipboard, targetSheetId, targetRow, targetCol, commandClasses);
    if (batch) {
      batch.execute();
    }
    return batch;
  }

  /**
   * Check if clipboard has data.
   */
  hasData() {
    return this._clipboard !== null;
  }

  /**
   * Clear clipboard.
   */
  clear() {
    this._clipboard = null;
  }

  /**
   * Get clipboard data as text (for system clipboard).
   */
  getText() {
    if (!this._clipboard) return '';
    
    const lines = [];
    for (let row = this._clipboard.startRow; row <= this._clipboard.endRow; row++) {
      const rowData = [];
      for (let col = this._clipboard.startCol; col <= this._clipboard.endCol; col++) {
        const key = `${row},${col}`;
        const cellData = this._clipboard.cells.get(key);
        if (cellData && cellData.formula) {
          rowData.push(cellData.formula);
        } else if (cellData && cellData.value !== undefined) {
          rowData.push(String(cellData.value));
        } else {
          rowData.push('');
        }
      }
      lines.push(rowData.join('\t'));
    }
    return lines.join('\n');
  }

  /**
   * Set clipboard from text (for system clipboard paste).
   */
  setText(text, sheetName = '') {
    const lines = text.trim().split('\n');
    const cells = new Map();
    let startRow = 0, startCol = 0, endRow = lines.length - 1, endCol = 0;

    for (let row = 0; row < lines.length; row++) {
      const cols = lines[row].split('\t');
      endCol = Math.max(endCol, cols.length - 1);
      for (let col = 0; col < cols.length; col++) {
        const value = cols[col];
        if (value !== '') {
          const key = `${row},${col}`;
          cells.set(key, {
            value: value.startsWith('=') ? undefined : value,
            formula: value.startsWith('=') ? value : undefined,
            format: undefined,
          });
        }
      }
    }

    this._clipboard = new ClipboardData(cells, startRow, startCol, endRow, endCol, sheetName);
    return this._clipboard;
  }
}

// Export singleton instance
export const clipboardManager = new ClipboardManager();