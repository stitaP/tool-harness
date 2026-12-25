/**
 * GridSight Workbook class (US0021).
 * Manages sheets map, active sheet, and serialization to/from JSON for SQLite storage.
 */

// globalThis.crypto works in browsers and Node 19+, so the grid modules load in the page too (US0242)
const randomUUID = () => globalThis.crypto.randomUUID();
import { Sheet } from './sheet.mjs';

export class Workbook {
  constructor(name = 'Untitled workbook', id = undefined) {
    this.id = id ?? randomUUID();
    this.name = name;
    this.sheets = new Map();
    this._activeSheetId = '';
    this.createdAt = new Date();
    this.updatedAt = new Date();
    
    // Create default sheet
    this.addSheet('Sheet1');
  }

  // Get the active sheet ID
  get activeSheetId() {
    return this._activeSheetId;
  }

  // Set the active sheet by ID or name
  setActiveSheet(sheetIdOrName) {
    // Try by ID first
    if (this.sheets.has(sheetIdOrName)) {
      this._activeSheetId = sheetIdOrName;
      this.updatedAt = new Date();
      return true;
    }
    // Try by name
    for (const [id, sheet] of this.sheets.entries()) {
      if (sheet.name === sheetIdOrName) {
        this._activeSheetId = id;
        this.updatedAt = new Date();
        return true;
      }
    }
    return false;
  }

  // Get the active sheet
  getActiveSheet() {
    return this.sheets.get(this._activeSheetId);
  }

  // Add a new sheet
  addSheet(name, id = undefined) {
    const sheetId = id ?? randomUUID();
    const sheet = new Sheet(sheetId, name);
    this.sheets.set(sheetId, sheet);
    
    // If this is the first sheet, make it active
    if (this.sheets.size === 1) {
      this._activeSheetId = sheetId;
    }
    
    this.updatedAt = new Date();
    return sheet;
  }

  // Get a sheet by ID or name
  getSheet(sheetIdOrName) {
    // Try by ID first
    let sheet = this.sheets.get(sheetIdOrName);
    if (sheet) return sheet;
    
    // Try by name
    for (const s of this.sheets.values()) {
      if (s.name === sheetIdOrName) return s;
    }
    
    return undefined;
  }

  // Get a sheet by ID or name, creating it if it doesn't exist
  getOrCreateSheet(sheetIdOrName) {
    let sheet = this.getSheet(sheetIdOrName);
    if (!sheet) {
      sheet = this.addSheet(sheetIdOrName);
    }
    return sheet;
  }

  // Delete a sheet by ID or name
  deleteSheet(sheetIdOrName) {
    if (this.sheets.size <= 1) {
      // Don't allow deleting the last sheet
      return false;
    }
    
    // Find the sheet ID
    let sheetId = sheetIdOrName;
    if (!this.sheets.has(sheetIdOrName)) {
      // Try to find by name
      for (const [id, sheet] of this.sheets.entries()) {
        if (sheet.name === sheetIdOrName) {
          sheetId = id;
          break;
        }
      }
    }
    
    const deleted = this.sheets.delete(sheetId);
    
    if (deleted && this._activeSheetId === sheetId) {
      // Switch to first available sheet
      this._activeSheetId = this.sheets.keys().next().value ?? '';
    }
    
    this.updatedAt = new Date();
    return deleted;
  }

  // Get all sheet IDs
  getSheetIds() {
    return Array.from(this.sheets.keys());
  }

  // Get all sheets
  getSheets() {
    return Array.from(this.sheets.values());
  }

  // Get sheet count
  get sheetCount() {
    return this.sheets.size;
  }

  // Set a cell value on the active sheet (or specified sheet)
  setCell(sheetIdOrName, row, col, value, format = undefined) {
    const sheet = this.getOrCreateSheet(sheetIdOrName);
    this.updatedAt = new Date();
    return sheet.setCell(row, col, value, format);
  }

  // Set a formula on a sheet
  setFormula(sheetIdOrName, row, col, formula, format = undefined) {
    const sheet = this.getOrCreateSheet(sheetIdOrName);
    this.updatedAt = new Date();
    return sheet.setFormula(row, col, formula, format);
  }

  // Get a cell value from a sheet
  getValue(sheetIdOrName, row, col) {
    const sheet = this.getSheet(sheetIdOrName);
    return sheet?.getValue(row, col);
  }

  // Get a cell from a sheet
  getCell(sheetIdOrName, row, col) {
    const sheet = this.getSheet(sheetIdOrName);
    return sheet?.getCell(row, col);
  }

  // Set a cell using A1-style reference (e.g., "A1", "Sheet2!B2")
  setCellByRef(ref, value, format = undefined) {
    const parsed = Sheet.parseReference(ref);
    
    if (parsed.start && parsed.end) {
      // It's a range - for now just set the start cell
      const addr = parsed.start;
      const sheet = this.getOrCreateSheet(addr.sheet ?? this._activeSheetId);
      this.updatedAt = new Date();
      return sheet.setCell(addr.row, addr.col, value, format);
    } else {
      const addr = parsed;
      const sheet = this.getOrCreateSheet(addr.sheet ?? this._activeSheetId);
      this.updatedAt = new Date();
      return sheet.setCell(addr.row, addr.col, value, format);
    }
  }

  // Get a cell value using A1-style reference
  getValueByRef(ref) {
    const parsed = Sheet.parseReference(ref);
    
    if (parsed.start && parsed.end) {
      // Range - return undefined for now
      return undefined;
    } else {
      const addr = parsed;
      const sheet = this.getSheet(addr.sheet ?? this._activeSheetId);
      return sheet?.getValue(addr.row, addr.col);
    }
  }

  // Serialize to JSON for storage
  toJSON() {
    return {
      id: this.id,
      name: this.name,
      sheets: Array.from(this.sheets.values()).map(sheet => sheet.toJSON()),
      activeSheetId: this._activeSheetId,
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.updatedAt.toISOString(),
    };
  }

  // Create a Workbook from serialized JSON
  static fromJSON(data) {
    const workbook = new Workbook(data.name, data.id);
    workbook.createdAt = new Date(data.createdAt);
    workbook.updatedAt = new Date(data.updatedAt);
    workbook._activeSheetId = data.activeSheetId;
    workbook.sheets.clear();
    
    for (const sheetData of data.sheets) {
      const sheet = Sheet.fromJSON(sheetData);
      workbook.sheets.set(sheet.id, sheet);
    }
    
    // Ensure active sheet exists
    if (!workbook.sheets.has(workbook._activeSheetId)) {
      workbook._activeSheetId = workbook.sheets.keys().next().value ?? '';
    }
    
    return workbook;
  }

  // Create a new empty workbook
  static create(name = 'Untitled workbook') {
    return new Workbook(name);
  }

  // Clone the workbook (deep copy) with a new ID
  clone() {
    const json = this.toJSON();
    // Generate a new ID for the clone
    delete json.id;
    return Workbook.fromJSON(json);
  }
}