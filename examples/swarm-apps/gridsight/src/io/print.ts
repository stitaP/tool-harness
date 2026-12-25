// PDF-ready HTML print view (US0029).
// TODO_OWNER: replace the local number-format subset with src/utils/format.ts
// when the shared formatter from E2-S5/E2-S8 is available.

import type { Sheet } from '../grid/sheet.js';
import type { CellFormat, CellValue } from '../grid/types.js';

export interface PrintMargins {
  top: string | number;
  right: string | number;
  bottom: string | number;
  left: string | number;
}

export interface PrintOptions {
  pageSize?: 'A4' | 'Letter';
  orientation?: 'portrait' | 'landscape';
  margins?: PrintMargins;
  showGridlines?: boolean;
  repeatHeaders?: boolean;
  /** Number of leading rows to repeat; defaults to one when repeatHeaders is true. */
  headerRows?: number;
  /** Optional explicit widths in characters, indexed from column zero. */
  columnWidths?: number[];
}

export interface PrintableCell {
  row?: number;
  col?: number;
  value?: CellValue | null;
  displayValue?: CellValue | null;
  computedValue?: CellValue | null;
  format?: CellFormat;
  numberFormat?: string;
}

export interface PrintableSheet {
  name?: string;
  rowCount?: number;
  colCount?: number;
  cells?: Map<string, PrintableCell> | PrintableCell[] | Record<string, PrintableCell>;
  getCell?: (row: number, col: number) => PrintableCell | undefined;
  getAllCells?: () => Array<[string, PrintableCell]>;
  headerRows?: number;
  frozenRows?: number;
  columnWidths?: number[];
}

const DEFAULT_MARGINS: PrintMargins = { top: '2cm', right: '2cm', bottom: '2cm', left: '2cm' };
const AVERAGE_CHARACTER_WIDTH_PX = 8;
const MIN_COLUMN_WIDTH_PX = 24;
const MAX_COLUMN_WIDTH_PX = 480;

function escapeHTML(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function margin(value: string | number): string {
  if (typeof value === 'number') return `${value}px`;
  const trimmed = value.trim();
  if (!/^(?:0|\d+(?:\.\d+)?(?:px|pt|pc|in|cm|mm))$/.test(trimmed)) {
    throw new Error(`Invalid print margin: ${value}`);
  }
  return trimmed;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Convert an Excel serial date without inheriting the host timezone. */
function excelDate(serial: number): Date {
  // GridSight's print contract uses the serial convention in US0029:
  // 45310 with mm/dd/yyyy is 01/15/2024. Keep the conversion UTC-based so
  // server timezone cannot change the printed date.
  return new Date(Date.UTC(1899, 11, 26) + serial * 86_400_000);
}

function formatDate(value: number | Date, format: string): string {
  const date = value instanceof Date ? value : excelDate(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  const hour = date.getUTCHours();
  const minute = date.getUTCMinutes();
  const second = date.getUTCSeconds();
  const tokens: Record<string, string> = {
    yyyy: String(year).padStart(4, '0'),
    yy: pad(year % 100),
    mm: pad(month),
    m: String(month),
    dd: pad(day),
    d: String(day),
    hh: pad(hour),
    h: String(hour),
    ss: pad(second),
  };
  // Minute tokens are distinguished from month tokens by their position after
  // an hour token (or before a seconds token), as in spreadsheet formats.
  let result = '';
  let index = 0;
  let previousDateToken = '';
  while (index < format.length) {
    const rest = format.slice(index).toLowerCase();
    const token = ['yyyy', 'yy', 'mm', 'dd', 'hh', 'ss', 'm', 'd', 'h'].find((part) => rest.startsWith(part));
    if (!token) {
      result += format[index];
      index += 1;
      continue;
    }
    if (token === 'mm' || token === 'm') {
      const isMinute = previousDateToken.startsWith('h') || /^:\s*s/i.test(format.slice(index + token.length));
      result += isMinute ? (token === 'mm' ? pad(minute) : String(minute)) : tokens[token];
    } else {
      result += tokens[token];
    }
    previousDateToken = token;
    index += token.length;
  }
  return result;
}

function addThousandsGrouping(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatNumber(value: number, format: string): string {
  const percent = format.includes('%');
  const scaled = percent ? value * 100 : value;
  const decimalMatch = format.replace(/^\[[^\]]+\]/, '').match(/0\.([0#]+)/);
  const decimals = decimalMatch ? decimalMatch[1].length : 0;
  const grouped = format.includes(',');
  const negative = scaled < 0;
  const fixed = Math.abs(scaled).toFixed(decimals);
  const [integer, fraction] = fixed.split('.');
  let output = grouped ? addThousandsGrouping(integer) : integer;
  if (decimals > 0) output += `.${fraction}`;
  if (negative) output = `-${output}`;
  if (format.startsWith('$')) output = `$${output}`;
  else {
    const currency = format.match(/^\[([^\]]+)\]/)?.[1];
    if (currency) output = `${currency}${output}`;
  }
  if (percent) output += '%';
  return output;
}

/** Format the display value of a cell using its spreadsheet number format. */
export function formatPrintValue(value: CellValue | null | undefined, format?: CellFormat | string): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && !(value instanceof Date)) {
    if ('__formula' in value) return value.expression;
  }
  const numberFormat = typeof format === 'string' ? format : format?.numberFormat;
  if (value instanceof Date) return numberFormat ? formatDate(value, numberFormat) : value.toISOString();
  if (typeof value === 'number' && numberFormat) {
    const normalized = numberFormat.toLowerCase();
    if (/[ymdhs]/.test(normalized) && !/0[.,]0/.test(normalized)) return formatDate(value, numberFormat);
    return formatNumber(value, numberFormat);
  }
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

function cellValue(cell?: PrintableCell): CellValue | null | undefined {
  if (!cell) return '';
  if ('displayValue' in cell) return cell.displayValue;
  if (cell.computedValue !== undefined && cell.computedValue !== null) return cell.computedValue;
  return cell.value;
}

function cellFormat(cell?: PrintableCell): CellFormat | string | undefined {
  return cell?.format ?? cell?.numberFormat;
}

function entries(sheet: PrintableSheet): PrintableCell[] {
  if (sheet.getAllCells) return sheet.getAllCells().map(([, cell]) => cell);
  if (sheet.cells instanceof Map) return [...sheet.cells.values()];
  if (Array.isArray(sheet.cells)) return sheet.cells;
  if (sheet.cells) return Object.values(sheet.cells);
  return [];
}

function coordinates(key: string): { row: number; col: number } {
  const [row, col] = key.split(',').map(Number);
  return { row, col };
}

function makeCellLookup(sheet: PrintableSheet): (row: number, col: number) => PrintableCell | undefined {
  if (sheet.getCell) return (row, col) => sheet.getCell!(row, col);
  const lookup = new Map<string, PrintableCell>();
  if (sheet.cells instanceof Map) {
    for (const [key, cell] of sheet.cells) lookup.set(key, cell);
  } else if (sheet.cells && !Array.isArray(sheet.cells)) {
    for (const [key, cell] of Object.entries(sheet.cells)) lookup.set(key, cell);
  }
  for (const cell of entries(sheet)) {
    if (cell.row !== undefined && cell.col !== undefined) {
      // API cells are one-based; plain printable cells may opt into zero-based
      // coordinates by also supplying rowCount/colCount and no API-style rows.
      const oneBased = cell.row >= 1 && cell.col >= 1;
      lookup.set(`${oneBased ? cell.row - 1 : cell.row},${oneBased ? cell.col - 1 : cell.col}`, cell);
    }
  }
  return (row, col) => lookup.get(`${row},${col}`);
}

function dimensions(sheet: PrintableSheet): { rows: number; cols: number } {
  let rows = Math.max(0, Math.floor(sheet.rowCount ?? 0));
  let cols = Math.max(0, Math.floor(sheet.colCount ?? 0));
  if (sheet.getAllCells) {
    for (const [key] of sheet.getAllCells()) {
      const { row, col } = coordinates(key);
      rows = Math.max(rows, row + 1);
      cols = Math.max(cols, col + 1);
    }
  }
  for (const cell of entries(sheet)) {
    if (cell.row !== undefined && cell.col !== undefined) {
      rows = Math.max(rows, cell.row);
      cols = Math.max(cols, cell.col);
    }
  }
  return { rows, cols };
}

function displayedRows(sheet: PrintableSheet, getCell: (row: number, col: number) => PrintableCell | undefined, rows: number, cols: number): string[][] {
  const result: string[][] = [];
  for (let row = 0; row < rows; row += 1) {
    const values: string[] = [];
    for (let col = 0; col < cols; col += 1) {
      const cell = getCell(row, col);
      values.push(formatPrintValue(cellValue(cell), cellFormat(cell)));
    }
    result.push(values);
  }
  return result;
}

function widths(rows: string[][], cols: number, explicit: number[]): number[] {
  const result: number[] = [];
  for (let col = 0; col < cols; col += 1) {
    const longest = rows.reduce((max, row) => Math.max(max, row[col]?.length ?? 0), 1);
    const characters = explicit[col] && explicit[col] > 0 ? explicit[col] : longest;
    result.push(Math.min(MAX_COLUMN_WIDTH_PX, Math.max(MIN_COLUMN_WIDTH_PX, Math.ceil(characters * AVERAGE_CHARACTER_WIDTH_PX))));
  }
  return result;
}

function renderRows(rows: string[][], start: number, end: number, header: boolean): string {
  const tag = header ? 'th' : 'td';
  return rows.slice(start, end).map((row, offset) => {
    const cells = row.map((value) => `<${tag} scope="${header ? 'col' : 'row'}">${escapeHTML(value)}</${tag}>`).join('');
    return `<tr data-row="${start + offset + 1}">${cells}</tr>`;
  }).join('\n');
}

/** Generate a standalone HTML document suitable for the browser print dialog. */
export function generatePrintHTML(sheet: Sheet | PrintableSheet, options: PrintOptions = {}): string {
  const printable = sheet as PrintableSheet;
  const pageSize = options.pageSize ?? 'A4';
  const orientation = options.orientation ?? 'portrait';
  if (pageSize !== 'A4' && pageSize !== 'Letter') throw new Error(`Unsupported page size: ${pageSize}`);
  if (orientation !== 'portrait' && orientation !== 'landscape') throw new Error(`Unsupported orientation: ${orientation}`);
  const margins = { ...DEFAULT_MARGINS, ...options.margins };
  const showGridlines = options.showGridlines ?? true;
  const repeatHeaders = options.repeatHeaders ?? true;
  const { rows: rowCount, cols: colCount } = dimensions(printable);
  const getCell = makeCellLookup(printable);
  const rows = displayedRows(printable, getCell, rowCount, colCount);
  const requestedHeaders = options.headerRows ?? printable.headerRows ?? printable.frozenRows ?? 1;
  const headerCount = repeatHeaders ? Math.min(rowCount, Math.max(0, Math.floor(requestedHeaders))) : 0;
  const columnWidths = widths(rows, colCount, options.columnWidths ?? printable.columnWidths ?? []);
  const totalWidth = columnWidths.reduce((sum, width) => sum + width, 0);
  const colgroup = columnWidths.map((width) => `<col style="width:${width}px">`).join('');
  const border = showGridlines ? '1px solid #b7b7b7' : '0';
  const title = escapeHTML(printable.name ?? 'Sheet1');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Print</title>
<style>
@page { size: ${pageSize} ${orientation}; margin: ${margin(margins.top)} ${margin(margins.right)} ${margin(margins.bottom)} ${margin(margins.left)}; }
* { box-sizing: border-box; }
body { margin: 0; color: #111; background: #fff; font-family: Arial, Helvetica, sans-serif; font-size: 10pt; }
.print-toolbar { padding: 12px; background: #f3f3f3; }
.print-sheet { width: 100%; overflow: hidden; }
table { width: ${totalWidth}px; max-width: 100%; border-collapse: collapse; table-layout: fixed; }
th, td { border: ${border}; padding: 4px 6px; overflow-wrap: anywhere; vertical-align: top; }
th { background: #f0f0f0; font-weight: 700; text-align: left; }
tr { page-break-inside: avoid; break-inside: avoid; }
thead { display: table-header-group; }
tfoot { display: table-footer-group; }
@media print {
  .no-print { display: none; }
  thead { display: table-header-group; }
  .print-sheet { overflow: visible; }
  table { width: 100%; max-width: none; }
  tr { page-break-inside: avoid; break-inside: avoid; }
}
</style>
</head>
<body>
<div class="print-toolbar no-print"><button type="button" onclick="window.print()">Print / Save as PDF</button></div>
<main class="print-sheet" data-gridlines="${showGridlines}" data-page-size="${pageSize}" data-orientation="${orientation}">
<table aria-label="${title}">
<colgroup>${colgroup}</colgroup>
${headerCount > 0 ? `<thead>\n${renderRows(rows, 0, headerCount, true)}\n</thead>` : ''}
<tbody>
${renderRows(rows, headerCount, rowCount, false)}
</tbody>
</table>
</main>
</body>
</html>`;
}

export default generatePrintHTML;
