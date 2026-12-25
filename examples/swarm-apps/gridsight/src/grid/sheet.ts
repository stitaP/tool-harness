// TypeScript class - see sheet.mjs for implementation
import { Cell } from './cell.js';
import { CellAddress, CellRange, CellValue, CellFormat, SerializedCell, SheetName } from './types.js';

export interface SheetData {
  id: string;
  name: SheetName;
  cells: Map<string, Cell>;
  rowCount: number;
  colCount: number;
}

export interface SerializedSheet {
  id: string;
  name: SheetName;
  cells: Record<string, SerializedCell>;
  rowCount: number;
  colCount: number;
}

function makeKey(row: number, col: number): string { return `${row},${col}`; }
function parseKey(key: string): { row: number; col: number } {
  const [rowStr, colStr] = key.split(',');
  return { row: parseInt(rowStr, 10), col: parseInt(colStr, 10) };
}

export class Sheet {
  public readonly id: string;
  public name: SheetName;
  private cells: Map<string, Cell>;
  private _rowCount: number;
  private _colCount: number;

  constructor(id: string, name: SheetName = 'Sheet1') {
    this.id = id; this.name = name; this.cells = new Map(); this._rowCount = 0; this._colCount = 0;
  }

  get rowCount(): number { return this._rowCount; }
  get colCount(): number { return this._colCount; }
  get cellCount(): number { return this.cells.size; }

  getCell(row: number, col: number): Cell | undefined { return this.cells.get(makeKey(row, col)); }
  getValue(row: number, col: number): CellValue | undefined { return this.getCell(row, col)?.value; }

  setCell(row: number, col: number, value: CellValue, format?: CellFormat): Cell {
    const key = makeKey(row, col);
    let cell = this.cells.get(key);
    if (!cell) { cell = new Cell(value, format); this.cells.set(key, cell); }
    else { cell.value = value; if (format) cell.format = format; }
    this._rowCount = Math.max(this._rowCount, row + 1);
    this._colCount = Math.max(this._colCount, col + 1);
    return cell;
  }

  setFormula(row: number, col: number, formula: string, format?: CellFormat): Cell {
    const cell = this.setCell(row, col, formula, format);
    cell.formula = formula;
    return cell;
  }

  setError(row: number, col: number, error: string): Cell { return this.setCell(row, col, error); }
  deleteCell(row: number, col: number): boolean {
    const deleted = this.cells.delete(makeKey(row, col));
    if (deleted) this.recalculateDimensions();
    return deleted;
  }
  clear(): void { this.cells.clear(); this._rowCount = 0; this._colCount = 0; }
  private recalculateDimensions(): void {
    let maxRow = 0, maxCol = 0;
    for (const key of this.cells.keys()) {
      const { row, col } = parseKey(key);
      maxRow = Math.max(maxRow, row + 1); maxCol = Math.max(maxCol, col + 1);
    }
    this._rowCount = maxRow; this._colCount = maxCol;
  }
  getAllCells(): Array<[string, Cell]> { return Array.from(this.cells.entries()); }
  getCellsInRange(range: CellRange): Map<string, Cell> {
    const result = new Map<string, Cell>();
    const { start, end } = range;
    for (const [key, cell] of this.cells.entries()) {
      const { row, col } = parseKey(key);
      if (row >= start.row && row <= end.row && col >= start.col && col <= end.col) result.set(key, cell);
    }
    return result;
  }

  toJSON(): SerializedSheet {
    const cells: Record<string, SerializedCell> = {};
    for (const [key, cell] of this.cells.entries()) cells[key] = cell.toJSON();
    return { id: this.id, name: this.name, cells, rowCount: this._rowCount, colCount: this._colCount };
  }

  static fromJSON(data: SerializedSheet): Sheet {
    const sheet = new Sheet(data.id, data.name);
    sheet._rowCount = data.rowCount; sheet._colCount = data.colCount;
    for (const [key, cellData] of Object.entries(data.cells)) sheet.cells.set(key, Cell.fromJSON(cellData));
    return sheet;
  }

  static parseReference(ref: string): CellAddress | CellRange {
    if (ref.includes(':')) {
      const [startRef, endRef] = ref.split(':');
      return { start: Sheet.parseSingleReference(startRef), end: Sheet.parseSingleReference(endRef) };
    }
    return Sheet.parseSingleReference(ref);
  }

  static parseSingleReference(ref: string): CellAddress {
    let sheet: string | undefined; let cellRef = ref;
    const sheetMatch = ref.match(/^'?([^'!]+)'?!(.+)$/);
    if (sheetMatch) { sheet = sheetMatch[1]; cellRef = sheetMatch[2]; }
    let rowAbsolute = false, colAbsolute = false, cleanRef = cellRef;
    if (cellRef.startsWith('$')) { colAbsolute = true; cleanRef = cellRef.slice(1); }
    const rowDollarIndex = cleanRef.indexOf('$', 1);
    if (rowDollarIndex > 0) { rowAbsolute = true; cleanRef = cleanRef.slice(0, rowDollarIndex) + cleanRef.slice(rowDollarIndex + 1); }
    const match = /^([A-Za-z]+)(\d+)$/.exec(cleanRef);
    if (!match) throw new Error(`Invalid cell reference: ${ref}`);
    let col = 0; for (const ch of match[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64); col -= 1;
    const row = parseInt(match[2], 10) - 1;
    if (!Number.isInteger(row) || row < 0) throw new Error(`Invalid cell reference: ${ref}`);
    return { sheet, row, col, rowAbsolute, colAbsolute };
  }

  static addressToString(addr: CellAddress): string {
    let result = '';
    if (addr.sheet) result += `'${addr.sheet}'!`;
    if (addr.colAbsolute) result += '$';
    let col = addr.col + 1; let letters = '';
    while (col > 0) { const rem = (col - 1) % 26; letters = String.fromCharCode(65 + rem) + letters; col = Math.floor((col - 1) / 26); }
    result += letters;
    if (addr.rowAbsolute) result += '$';
    result += (addr.row + 1).toString();
    return result;
  }

  static rangeToString(range: CellRange): string {
    return `${Sheet.addressToString(range.start)}:${Sheet.addressToString(range.end)}`;
  }
}