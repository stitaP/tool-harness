// TypeScript class - see workbook.mjs for implementation
import { randomUUID } from 'node:crypto';
import { Sheet } from './sheet.js';
import { CellValue, CellFormat, SerializedSheet, SheetName, CellAddress, CellRange } from './types.js';

export interface SerializedWorkbook {
  id: string;
  name: string;
  sheets: SerializedSheet[];
  activeSheetId: string;
  createdAt: string;
  updatedAt: string;
}

export class Workbook {
  public readonly id: string;
  public name: string;
  private sheets: Map<string, Sheet>;
  private _activeSheetId: string;
  public readonly createdAt: Date;
  public updatedAt: Date;

  constructor(name: string = 'Untitled workbook', id?: string) {
    this.id = id ?? randomUUID();
    this.name = name;
    this.sheets = new Map();
    this._activeSheetId = '';
    this.createdAt = new Date();
    this.updatedAt = new Date();
    this.addSheet('Sheet1');
  }

  get activeSheetId(): string { return this._activeSheetId; }
  setActiveSheet(sheetIdOrName: string): boolean {
    if (this.sheets.has(sheetIdOrName)) { this._activeSheetId = sheetIdOrName; this.updatedAt = new Date(); return true; }
    for (const [id, sheet] of this.sheets.entries()) {
      if (sheet.name === sheetIdOrName) { this._activeSheetId = id; this.updatedAt = new Date(); return true; }
    }
    return false;
  }
  getActiveSheet(): Sheet | undefined { return this.sheets.get(this._activeSheetId); }

  addSheet(name: SheetName, id?: string): Sheet {
    const sheetId = id ?? randomUUID();
    const sheet = new Sheet(sheetId, name);
    this.sheets.set(sheetId, sheet);
    if (this.sheets.size === 1) this._activeSheetId = sheetId;
    this.updatedAt = new Date();
    return sheet;
  }

  getSheet(sheetIdOrName: string): Sheet | undefined {
    let sheet = this.sheets.get(sheetIdOrName);
    if (sheet) return sheet;
    for (const s of this.sheets.values()) if (s.name === sheetIdOrName) return s;
    return undefined;
  }

  getOrCreateSheet(sheetIdOrName: string): Sheet {
    let sheet = this.getSheet(sheetIdOrName);
    if (!sheet) sheet = this.addSheet(sheetIdOrName);
    return sheet;
  }

  deleteSheet(sheetIdOrName: string): boolean {
    if (this.sheets.size <= 1) return false;
    let sheetId = sheetIdOrName;
    if (!this.sheets.has(sheetIdOrName)) {
      for (const [id, sheet] of this.sheets.entries()) {
        if (sheet.name === sheetIdOrName) { sheetId = id; break; }
      }
    }
    const deleted = this.sheets.delete(sheetId);
    if (deleted && this._activeSheetId === sheetId) this._activeSheetId = this.sheets.keys().next().value ?? '';
    this.updatedAt = new Date();
    return deleted;
  }

  getSheetIds(): string[] { return Array.from(this.sheets.keys()); }
  getSheets(): Sheet[] { return Array.from(this.sheets.values()); }
  get sheetCount(): number { return this.sheets.size; }

  setCell(sheetIdOrName: string, row: number, col: number, value: CellValue, format?: CellFormat): Cell {
    const sheet = this.getOrCreateSheet(sheetIdOrName);
    this.updatedAt = new Date();
    return sheet.setCell(row, col, value, format);
  }

  setFormula(sheetIdOrName: string, row: number, col: number, formula: string, format?: CellFormat): Cell {
    const sheet = this.getOrCreateSheet(sheetIdOrName);
    this.updatedAt = new Date();
    return sheet.setFormula(row, col, formula, format);
  }

  getValue(sheetIdOrName: string, row: number, col: number): CellValue | undefined {
    return this.getSheet(sheetIdOrName)?.getValue(row, col);
  }

  getCell(sheetIdOrName: string, row: number, col: number): import('./cell.js').Cell | undefined {
    return this.getSheet(sheetIdOrName)?.getCell(row, col);
  }

  setCellByRef(ref: string, value: CellValue, format?: CellFormat): Cell {
    const parsed = Sheet.parseReference(ref);
    if ('start' in parsed && 'end' in parsed) {
      const addr = parsed.start;
      const sheet = this.getOrCreateSheet(addr.sheet ?? this._activeSheetId);
      this.updatedAt = new Date();
      return sheet.setCell(addr.row, addr.col, value, format);
    } else {
      const addr = parsed as CellAddress;
      const sheet = this.getOrCreateSheet(addr.sheet ?? this._activeSheetId);
      this.updatedAt = new Date();
      return sheet.setCell(addr.row, addr.col, value, format);
    }
  }

  getValueByRef(ref: string): CellValue | undefined {
    const parsed = Sheet.parseReference(ref);
    if ('start' in parsed && 'end' in parsed) return undefined;
    const addr = parsed as CellAddress;
    return this.getSheet(addr.sheet ?? this._activeSheetId)?.getValue(addr.row, addr.col);
  }

  toJSON(): SerializedWorkbook {
    return {
      id: this.id, name: this.name,
      sheets: Array.from(this.sheets.values()).map(s => s.toJSON()),
      activeSheetId: this._activeSheetId,
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.updatedAt.toISOString(),
    };
  }

  static fromJSON(data: SerializedWorkbook): Workbook {
    const wb = new Workbook(data.name, data.id);
    wb.createdAt = new Date(data.createdAt);
    wb.updatedAt = new Date(data.updatedAt);
    wb._activeSheetId = data.activeSheetId;
    wb.sheets.clear();
    for (const sd of data.sheets) wb.sheets.set(sd.id, Sheet.fromJSON(sd));
    if (!wb.sheets.has(wb._activeSheetId)) wb._activeSheetId = wb.sheets.keys().next().value ?? '';
    return wb;
  }

  static create(name: string = 'Untitled workbook'): Workbook { return new Workbook(name); }

  clone(): Workbook {
    const json = this.toJSON();
    delete json.id;
    return Workbook.fromJSON(json);
  }
}