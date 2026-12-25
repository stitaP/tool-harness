/**
 * Spill range management for dynamic array formulas (US0026).
 *
 * A dynamic array formula lives in one "origin" cell and writes its result
 * into the adjacent cells (the spill range). This module keeps track of the
 * reserved ranges and detects cells that would block a spill.
 */

import type { CellAddress, CellRange } from '../grid/types.ts';

/** Minimal workbook view needed to inspect target cells. */
export interface SpillWorkbookLike {
  getSheet(sheetIdOrName: string): SpillSheetLike | undefined;
}

/** Minimal sheet view needed to inspect target cells. */
export interface SpillSheetLike {
  getCell(row: number, col: number): SpillCellLike | undefined;
}

/** Minimal cell view needed to inspect target cells. */
export interface SpillCellLike {
  value: unknown;
  formula?: string;
}

function key(address: CellAddress): string {
  return `${address.sheet ?? ''}!${address.row}:${address.col}`;
}

function clone(address: CellAddress): CellAddress {
  const copy: CellAddress = { row: address.row, col: address.col };
  if (address.sheet !== undefined) copy.sheet = address.sheet;
  if (address.rowAbsolute !== undefined) copy.rowAbsolute = address.rowAbsolute;
  if (address.colAbsolute !== undefined) copy.colAbsolute = address.colAbsolute;
  return copy;
}

function isEmptyValue(value: unknown): boolean {
  return value === '' || value === null || value === undefined;
}

function isFormulaCell(cell: SpillCellLike | undefined): boolean {
  if (!cell) return false;
  if (typeof cell.formula === 'string' && cell.formula.startsWith('=')) return true;
  return !!cell.value && typeof cell.value === 'object' && (cell.value as any).__formula === true;
}

export class SpillManager {
  /** origin key -> reserved spill range */
  private ranges: Map<string, CellRange> = new Map();

  /**
   * Reserve a spill range for `origin`.
   * Returns false when the requested range overlaps a range already reserved
   * by a *different* origin (two spills may not overlap).
   */
  reserveRange(origin: CellAddress, rows: number, cols: number): boolean {
    if (!Number.isFinite(rows) || !Number.isFinite(cols) || rows <= 0 || cols <= 0) return false;
    const originKey = key(origin);
    const requested: CellRange = {
      start: { sheet: origin.sheet, row: origin.row, col: origin.col },
      end: { sheet: origin.sheet, row: origin.row + rows - 1, col: origin.col + cols - 1 },
    };
    for (const [otherKey, range] of this.ranges) {
      if (otherKey === originKey) continue;
      if (this.overlaps(requested, range)) return false;
    }
    this.ranges.set(originKey, requested);
    return true;
  }

  /** Release the range reserved for `origin`; returns the released range or null. */
  releaseRange(origin: CellAddress): CellRange | null {
    const originKey = key(origin);
    const range = this.ranges.get(originKey) ?? null;
    this.ranges.delete(originKey);
    return range;
  }

  /** The range currently reserved for `origin`, or null. */
  getSpillRange(origin: CellAddress): CellRange | null {
    const range = this.ranges.get(key(origin));
    if (!range) return null;
    return {
      start: clone(range.start),
      end: clone(range.end),
    };
  }

  /** All origins that currently own a spill range. */
  getSpillOrigins(): CellAddress[] {
    const result: CellAddress[] = [];
    for (const range of this.ranges.values()) result.push(clone(range.start));
    return result;
  }

  /**
   * Return the first cell that blocks a spill of `rows` x `cols` starting at
   * `origin`, or null when the spill is allowed.
   *
   * A cell blocks the spill when it holds a non-empty value and is not a
   * formula cell. Cells that belong to the same spill origin are ignored.
   */
  checkBlocked(
    workbook: SpillWorkbookLike,
    origin: CellAddress,
    rows: number,
    cols: number
  ): CellAddress | null {
    if (!workbook || !origin) return null;
    const sheetName = origin.sheet;
    const sheet = sheetName ? workbook.getSheet(sheetName) : undefined;
    if (!sheet) return null;

    const own = this.getSpillRange(origin);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const row = origin.row + r;
        const col = origin.col + c;
        if (own && row >= own.start.row && row <= own.end.row && col >= own.start.col && col <= own.end.col) {
          continue; // part of the same spill
        }
        const cell = sheet.getCell(row, col);
        if (!cell) continue;
        if (isFormulaCell(cell)) continue; // formulas do not block
        if (isEmptyValue(cell.value)) continue;
        return { sheet: origin.sheet, row, col };
      }
    }
    return null;
  }

  private overlaps(a: CellRange, b: CellRange): boolean {
    if ((a.start.sheet ?? '') !== (b.start.sheet ?? '')) return false;
    return (
      a.start.row <= b.end.row &&
      b.start.row <= a.end.row &&
      a.start.col <= b.end.col &&
      b.start.col <= a.end.col
    );
  }
}

export default SpillManager;
