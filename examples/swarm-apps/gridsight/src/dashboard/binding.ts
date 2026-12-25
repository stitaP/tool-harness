// GridSight dashboard data binding layer (US0036).
// Connects workbook cell changes to dashboard tiles for live updates.
// NO REUSE: dineflow wait-times.js and app.js use SSE for live restaurant dashboards;
// GridSight needs synchronous workbook cell-change propagation to tiles, not SSE.

import type { GridModel } from './grid';
import type { TileBase } from './tiles';

/** A cell reference like "A1" or "Sheet1!A1:B10" */
export type CellRange = string;

/** Callback fired when a subscribed range changes */
export type RangeCallback = (range: CellRange, newValue: unknown) => void;

/** Subscription handle returned by subscribe() */
export interface Subscription {
  /** Unique id for this subscription */
  id: string;
  /** The range being watched */
  range: CellRange;
  /** Remove this subscription */
  unsubscribe(): void;
}

/**
 * DataBinder connects a workbook (formula engine) to dashboard tiles.
 * It subscribes to cell changes and pushes updates to affected tiles.
 */
export class DataBinder {
  private workbook: unknown = null;
  private gridModel: GridModel | null = null;
  private subscriptions = new Map<string, { range: CellRange; callback: RangeCallback }>();
  private rangeToCallbacks = new Map<CellRange, RangeCallback[]>();
  private nextSubId = 1;
  private cellChangeHandler: ((cell: string, value: unknown) => void) | null = null;

  /**
   * Bind a workbook instance (from the formula engine E2).
   * The workbook must expose:
   *   - onCellChange(callback) -> returns unsubscribe function
   *   - getRangeValue(range) -> returns current value
   *   - evaluateRange(range) -> returns computed value for formula ranges
   */
  bindWorkbook(workbook: unknown): this {
    this.workbook = workbook;
    this.detachCellChangeHandler();
    if (workbook && typeof (workbook as Record<string, unknown>).onCellChange === 'function') {
      this.cellChangeHandler = this.onCellChange.bind(this);
      (workbook as Record<string, unknown>).onCellChange(this.cellChangeHandler);
    }
    return this;
  }

  /** Bind a GridModel to receive filter updates and tile management */
  bindGridModel(gridModel: GridModel): this {
    this.gridModel = gridModel;
    return this;
  }

  /**
   * Bind a tile to a data range. When cells in that range change,
   * the tile's data is refreshed and it re-renders.
   */
  bindTile(tile: TileBase, dataRange: CellRange): this {
    this.subscribe(dataRange, (range, value) => {
      // Update tile data from the workbook
      if (this.workbook && typeof (this.workbook as Record<string, unknown>).getRangeValue === 'function') {
        const newData = (this.workbook as Record<string, unknown>).getRangeValue(range);
        if (Array.isArray(newData)) {
          tile.setData(newData);
        }
      }
      // Trigger tile re-render
      if (typeof tile.render === 'function') {
        tile.render({} as any);
      }
      // Trigger re-render through grid model if available
      if (this.gridModel) {
        this.gridModel.updateBoundTiles?.();
      }
    });
    return this;
  }

  /**
   * Subscribe to changes in a cell range.
   * Returns a Subscription that can be unsubscribed.
   */
  subscribe(range: CellRange, callback: RangeCallback): Subscription {
    const id = `sub-${this.nextSubId++}`;
    const subscription: Subscription = {
      id,
      range,
      unsubscribe: () => this.unsubscribe(id),
    };

    const callbacks = this.rangeToCallbacks.get(range) ?? [];
    callbacks.push(callback);
    this.rangeToCallbacks.set(range, callbacks);
    this.subscriptions.set(id, { range, callback });

    return subscription;
  }

  /** Unsubscribe by subscription id */
  unsubscribe(id: string): void {
    const sub = this.subscriptions.get(id);
    if (!sub) return;
    const callbacks = this.rangeToCallbacks.get(sub.range);
    if (callbacks) {
      const idx = callbacks.indexOf(sub.callback);
      if (idx >= 0) callbacks.splice(idx, 1);
      if (callbacks.length === 0) this.rangeToCallbacks.delete(sub.range);
    }
    this.subscriptions.delete(id);
  }

  /** Called by the workbook when a cell changes */
  onCellChange(cell: string, value: unknown): void {
    // Find all subscriptions whose range includes this cell
    for (const [range, callbacks] of this.rangeToCallbacks.entries()) {
      if (this.rangeIncludesCell(range, cell)) {
        for (const callback of callbacks) {
          try {
            callback(range, value);
          } catch (error) {
            console.error(`DataBinder callback error for range ${range}:`, error);
          }
        }
      }
    }
  }

  /** Check if a range string (e.g., "A1:B10" or "Sheet1!A1") includes a cell */
  private rangeIncludesCell(range: CellRange, cell: string): boolean {
    // Normalize both to uppercase for comparison
    const normRange = range.toUpperCase().replace(/\s+/g, '');
    const normCell = cell.toUpperCase().replace(/\s+/g, '');

    // Handle sheet prefix: "Sheet1!A1:B10" -> sheet="Sheet1", rangePart="A1:B10"
    const rangeSheet = normRange.includes('!') ? normRange.split('!')[0] : '';
    const rangePart = normRange.includes('!') ? normRange.split('!')[1] : normRange;
    const cellSheet = normCell.includes('!') ? normCell.split('!')[0] : '';
    const cellPart = normCell.includes('!') ? normCell.split('!')[1] : normCell;

    // If both have sheet prefixes, they must match
    if (rangeSheet && cellSheet && rangeSheet !== cellSheet) {
      return false;
    }

    // Single cell range: "A1"
    if (!rangePart.includes(':')) {
      return rangePart === cellPart;
    }

    // Range: "A1:B10"
    const [start, end] = rangePart.split(':');
    return this.cellInRange(cellPart, start, end);
  }

  /** Check if cell is within [start, end] range (A1 notation) */
  private cellInRange(cell: string, start: string, end: string): boolean {
    const cellCol = this.colToIndex(cell.match(/^[A-Z]+/)?.[0] ?? '');
    const cellRow = parseInt(cell.match(/\d+$/)?.[0] ?? '0', 10);
    const startCol = this.colToIndex(start.match(/^[A-Z]+/)?.[0] ?? '');
    const startRow = parseInt(start.match(/\d+$/)?.[0] ?? '0', 10);
    const endCol = this.colToIndex(end.match(/^[A-Z]+/)?.[0] ?? '');
    const endRow = parseInt(end.match(/\d+$/)?.[0] ?? '0', 10);

    return cellCol >= startCol && cellCol <= endCol && cellRow >= startRow && cellRow <= endRow;
  }

  /** Convert column letters to 0-based index (A=0, Z=25, AA=26) */
  private colToIndex(col: string): number {
    let index = 0;
    for (const char of col.toUpperCase()) {
      index = index * 26 + (char.charCodeAt(0) - 64);
    }
    return index - 1;
  }

  /** Detach from workbook's cell change events */
  private detachCellChangeHandler(): void {
    if (this.cellChangeHandler && this.workbook && typeof (this.workbook as Record<string, unknown>).offCellChange === 'function') {
      (this.workbook as Record<string, unknown>).offCellChange(this.cellChangeHandler);
    }
    this.cellChangeHandler = null;
  }

  /** Clean up all subscriptions */
  destroy(): void {
    this.detachCellChangeHandler();
    this.subscriptions.clear();
    this.rangeToCallbacks.clear();
    this.workbook = null;
    this.gridModel = null;
  }
}

/** Create a DataBinder instance */
export function createDataBinder(): DataBinder {
  return new DataBinder();
}