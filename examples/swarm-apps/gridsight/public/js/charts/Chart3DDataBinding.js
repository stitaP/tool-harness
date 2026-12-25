// GridSight live workbook binding for 3D charts (US0054).
// Chart3DRenderer owns mesh generation and WebGL buffer allocation; this
// adapter owns workbook events, formula recalculation and frame scheduling.

const CELL = /^(\$?)([A-Za-z]+)(\$?)(\d+)$/;
const RANGE = /^(?:'((?:[^']|'')+)'|([^'!]+))?!?(\$?[A-Za-z]+\$?\d+):(\$?[A-Za-z]+\$?\d+)$/;

function columnIndex(label) {
  let result = 0;
  for (const letter of label.toUpperCase()) result = result * 26 + letter.charCodeAt(0) - 64;
  return result - 1;
}

function cellAddress(reference) {
  const match = CELL.exec(reference);
  if (!match) throw new Error(`Invalid chart range: ${reference}`);
  return { row: Number(match[4]) - 1, col: columnIndex(match[2]) };
}

/** Parse an A1 range into zero-based, inclusive coordinates. */
export function parseRange(reference) {
  const match = RANGE.exec(reference?.trim() ?? '');
  if (!match) throw new Error(`Invalid chart range: ${reference}`);
  const start = cellAddress(match[3]);
  const end = cellAddress(match[4]);
  return {
    sheet: match[1]?.replaceAll("''", "'") ?? match[2]?.trim() ?? undefined,
    startRow: Math.min(start.row, end.row),
    startCol: Math.min(start.col, end.col),
    endRow: Math.max(start.row, end.row),
    endCol: Math.max(start.col, end.col),
  };
}

function numericValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.getTime();
  if (value === null || value === undefined || value === '') return 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function eventDetail(event) {
  return event?.detail ?? event ?? {};
}

/**
 * Bind a chart tile's sheet range to a Chart3DRenderer-compatible renderer.
 * The workbook may use on/off, addEventListener/removeEventListener, or an
 * EventTarget event bus. Formula recalculation is deliberately a full pass:
 * it is correct for direct edits and for formulas depending on edited cells.
 */
export class Chart3DDataBinding {
  constructor(options = {}) {
    const { workbook, renderer, config = {} } = options;
    if (!workbook) throw new TypeError('Chart3DDataBinding requires a workbook');
    if (!renderer || typeof renderer.setData !== 'function' || typeof renderer.render !== 'function') {
      throw new TypeError('Chart3DDataBinding requires a renderer with setData() and render()');
    }
    this.workbook = workbook;
    this.renderer = renderer;
    this.config = config;
    this.evaluator = options.formulaEvaluator ?? options.evaluator ?? workbook.evaluator;
    this.eventBus = options.eventBus ?? workbook;
    this.requestAnimationFrame = options.requestAnimationFrame
      ?? globalThis.requestAnimationFrame?.bind(globalThis);
    this.cancelAnimationFrame = options.cancelAnimationFrame
      ?? globalThis.cancelAnimationFrame?.bind(globalThis);
    if (!this.requestAnimationFrame) {
      this.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 16);
      this.cancelAnimationFrame = clearTimeout;
    }
    this.range = parseRange(config.range ?? config.dataRange ?? config.sheetRange);
    if (config.sheet) this.range.sheet = config.sheet;
    this.seriesMapping = config.seriesMapping ?? config.series ?? {};
    this.frame = null;
    this.destroyed = false;
    this.unsubscribers = [];
    this.bufferShape = null;
    this._onChange = (event) => this.handleWorkbookChange(eventDetail(event));
    this.subscribe();
    // Initial data is prepared immediately, but all drawing (including the
    // first draw) uses the same frame scheduler as subsequent live updates.
    this.recalculate();
    this.renderer.setData(this.extractData(), this.config.chartType ?? 'surface');
    this.bufferShape = `${this.range.endCol - this.range.startCol + 1}x${this.range.endRow - this.range.startRow + 1}`;
    this.scheduleUpdate();
  }

  subscribe() {
    // cell-change is the existing Spreadsheet event; cell-changed is the
    // workbook contract used by dashboard integrations.
    const events = [
      'cell-changed', 'cell-change', 'workbook-changed',
      'rows-inserted', 'rows-deleted', 'columns-inserted', 'columns-deleted',
      'row-inserted', 'row-deleted', 'column-inserted', 'column-deleted',
    ];
    for (const event of events) {
      if (typeof this.eventBus.on === 'function') {
        const unsubscribe = this.eventBus.on(event, this._onChange);
        if (typeof unsubscribe === 'function') this.unsubscribers.push(unsubscribe);
        else if (typeof this.eventBus.off === 'function') {
          this.unsubscribers.push(() => this.eventBus.off(event, this._onChange));
        }
      } else if (typeof this.eventBus.addEventListener === 'function') {
        this.eventBus.addEventListener(event, this._onChange);
        this.unsubscribers.push(() => this.eventBus.removeEventListener(event, this._onChange));
      } else if (typeof this.eventBus.subscribe === 'function') {
        const unsubscribe = this.eventBus.subscribe(event, this._onChange);
        if (typeof unsubscribe === 'function') this.unsubscribers.push(unsubscribe);
      }
    }
  }

  handleWorkbookChange(detail) {
    if (this.destroyed) return;
    if (detail.range) this.range = { ...parseRange(detail.range), sheet: detail.sheet ?? this.range.sheet };
    // Structural events may omit a replacement range. In that case the tile's
    // configured range remains authoritative and its new cells are extracted.
    this.scheduleUpdate();
  }

  scheduleUpdate() {
    if (this.frame !== null || this.destroyed) return;
    this.frame = this.requestAnimationFrame(() => {
      this.frame = null;
      if (!this.destroyed) this.update();
    });
  }

  recalculate() {
    if (typeof this.workbook.recalculate === 'function') {
      this.workbook.recalculate();
      return;
    }
    if (typeof this.workbook.recalculateAll === 'function') {
      this.workbook.recalculateAll();
      return;
    }
    if (typeof this.workbook.recalc === 'function') {
      this.workbook.recalc();
      return;
    }
    if (this.evaluator && typeof this.evaluator.evaluateCell === 'function') {
      const sheet = this.getSheet();
      for (let row = this.range.startRow; row <= this.range.endRow; row += 1) {
        for (let col = this.range.startCol; col <= this.range.endCol; col += 1) {
          const cell = sheet?.getCell?.(row, col);
          if (cell?.formula) this.evaluator.evaluateCell(this.workbook, sheet, { row, col });
        }
      }
    }
  }

  getSheet() {
    if (typeof this.workbook.getSheet === 'function') return this.workbook.getSheet(this.range.sheet);
    return this.workbook.sheets?.find?.((sheet) => sheet.name === this.range.sheet)
      ?? this.workbook.sheets?.[this.range.sheet];
  }

  readCell(sheet, row, col) {
    const cell = sheet?.getCell?.(row, col);
    if (cell !== undefined && cell !== null) {
      if (typeof cell !== 'object') return cell;
      return cell.computedValue !== undefined ? cell.computedValue : cell.value;
    }
    if (typeof sheet?.getValue === 'function') return sheet.getValue(row, col);
    return sheet?.data?.[`${row},${col}`]?.computedValue
      ?? sheet?.data?.[`${row},${col}`]?.value
      ?? sheet?.data?.[row]?.[col];
  }

  extractData() {
    const sheet = this.getSheet();
    const { startRow, startCol, endRow, endCol } = this.range;
    const x = [];
    const y = [];
    const z = [];
    for (let col = startCol; col <= endCol; col += 1) x.push(col - startCol);
    for (let row = startRow; row <= endRow; row += 1) {
      y.push(row - startRow);
      const values = [];
      for (let col = startCol; col <= endCol; col += 1) {
        values.push(numericValue(this.readCell(sheet, row, col)));
      }
      z.push(values);
    }
    return {
      x, y, z,
      seriesName: this.seriesMapping.name ?? this.config.seriesName ?? 'Value',
    };
  }

  update() {
    this.recalculate();
    const data = this.extractData();
    const shape = `${data.x.length}x${data.y.length}`;
    const resized = this.bufferShape !== null && shape !== this.bufferShape;
    this.renderer.setData(data, this.config.chartType ?? 'surface');
    this.bufferShape = shape;
    this.renderer.render();
    return { data, resized };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.frame !== null) this.cancelAnimationFrame?.(this.frame);
    this.frame = null;
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
  }
}

export default Chart3DDataBinding;
