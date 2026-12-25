/**
 * Dynamic array functions (US0026): UNIQUE, SORT, FILTER, SEQUENCE.
 *
 * Every function returns a 2D matrix (`CellValue[][]`). The evaluator detects
 * the matrix result and spills it into the adjacent cells (see
 * `src/formula/spill.ts`).
 */

import { FunctionRegistry, type FunctionImpl } from '../formula/function-registry.ts';
import type { EvalContext } from '../formula/evaluator.ts';
import type { CellValue } from '../grid/types.ts';
import { valueError } from './errors.ts';

/** A 2D array of cell values. */
export type Matrix = CellValue[][];

/** Shape metadata attached to flat range values by the evaluator. */
export interface MatrixShape {
  __rows?: number;
  __cols?: number;
}

function isMatrixShape(value: unknown): value is MatrixShape {
  return !!value && typeof value === 'object' && typeof (value as MatrixShape).__rows === 'number';
}

/**
 * Normalize an argument into a 2D matrix.
 * - A flat range (with shape metadata) is rebuilt into its original shape.
 * - A flat array without metadata is treated as a single column.
 * - A nested array is used as-is.
 */
export function toMatrix(value: CellValue | CellValue[] | CellValue[][] | undefined): Matrix | null {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    if (Array.isArray(value[0])) {
      const rows = value as CellValue[][];
      const width = Math.max(...rows.map((row) => row.length));
      return rows.map((row) => {
        const copy = [...row];
        while (copy.length < width) copy.push('');
        return copy;
      });
    }
    const flat = value as CellValue[];
    if (isMatrixShape(flat)) {
      const rows = flat.__rows ?? flat.length;
      const cols = flat.__cols ?? 1;
      const matrix: Matrix = [];
      for (let r = 0; r < rows; r++) {
        const row: CellValue[] = [];
        for (let c = 0; c < cols; c++) row.push(flat[r * cols + c] ?? '');
        matrix.push(row);
      }
      return matrix;
    }
    return flat.map((item) => [item]);
  }
  return [[value]];
}

function rowKey(row: CellValue[]): string {
  return JSON.stringify(row.map((value) => (value instanceof Date ? value.toISOString() : value)));
}

function columnKey(matrix: Matrix, col: number): string {
  return JSON.stringify(matrix.map((row) => {
    const value = row[col];
    return value instanceof Date ? value.toISOString() : value;
  }));
}

function compareValues(a: CellValue, b: CellValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return (a ? 1 : 0) - (b ? 1 : 0);
  const as = a instanceof Date ? a.getTime() : String(a ?? '');
  const bs = b instanceof Date ? b.getTime() : String(b ?? '');
  if (typeof as === 'number' && typeof bs === 'number') return as - bs;
  return String(as).localeCompare(String(bs));
}

function toBoolean(value: CellValue | undefined): boolean {
  if (value === true) return true;
  if (value === false || value === undefined || value === null || value === '') return false;
  if (typeof value === 'number') return value !== 0;
  return false;
}

function toNumber(value: CellValue | undefined): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * UNIQUE(range, [by_col], [exactly_once]) -> 2D array
 *
 * Removes duplicate rows (or columns when `by_col` is true). When
 * `exactly_once` is true only values occurring exactly once are kept.
 */
export function unique(
  range: CellValue | CellValue[] | CellValue[][],
  byCol = false,
  exactlyOnce = false
): Matrix | CellValue {
  const matrix = toMatrix(range);
  if (!matrix) return valueError();

  if (byCol) {
    const width = matrix[0].length;
    const counts = new Map<string, number>();
    for (let c = 0; c < width; c++) {
      const key = columnKey(matrix, c);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const kept: number[] = [];
    for (let c = 0; c < width; c++) {
      const key = columnKey(matrix, c);
      if (exactlyOnce && counts.get(key) !== 1) continue;
      kept.push(c);
    }
    return matrix.map((row) => kept.map((c) => row[c]));
  }

  const counts = new Map<string, number>();
  for (const row of matrix) {
    const key = rowKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const result: Matrix = [];
  const seen = new Set<string>();
  for (const row of matrix) {
    const key = rowKey(row);
    if (exactlyOnce) {
      if (counts.get(key) !== 1) continue;
    } else {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    result.push([...row]);
  }
  return result.length ? result : [[]];
}

/**
 * SORT(range, [sort_index], [sort_order], [by_col]) -> 2D array
 *
 * `sort_index` is 1-based, `sort_order` is 1 (ascending) or -1 (descending).
 */
export function sort(
  range: CellValue | CellValue[] | CellValue[][],
  sortIndex = 1,
  sortOrder = 1,
  byCol = false
): Matrix | CellValue {
  const matrix = toMatrix(range);
  if (!matrix) return valueError();
  const index = Math.trunc(toNumber(sortIndex)) || 1;
  const order = toNumber(sortOrder) < 0 ? -1 : 1;

  if (byCol) {
    const height = matrix.length;
    if (index < 1 || index > height) return valueError();
    const columns = matrix[0].map((_, c) => matrix.map((row) => row[c]));
    columns.sort((a, b) => order * compareValues(a[index - 1], b[index - 1]));
    return columns[0].map((_, c) => columns.map((column) => column[c]));
  }

  const width = matrix[0].length;
  if (index < 1 || index > width) return valueError();
  const rows = matrix.map((row) => [...row]);
  rows.sort((a, b) => order * compareValues(a[index - 1], b[index - 1]));
  return rows;
}

/**
 * FILTER(array, include, [if_empty]) -> 2D array
 *
 * `include` is a boolean array with the same shape as `array`; rows (or
 * single cells of a one-column array) whose include flag is true are kept.
 * For compatibility with the card's `FILTER(include, [if_empty])` wording the
 * arguments are detected automatically: when the first argument is a boolean
 * array and the second one is not, the arguments are swapped.
 */
export function filter(
  array: CellValue | CellValue[] | CellValue[][],
  include?: CellValue | CellValue[] | CellValue[][],
  ifEmpty?: CellValue
): Matrix | CellValue {
  let source = array;
  let mask = include;

  const firstIsBooleanArray = Array.isArray(array) && array.length > 0 &&
    array.every((item) => typeof item === 'boolean');
  const secondIsBooleanArray = Array.isArray(include) && include.length > 0 &&
    include.every((item) => typeof item === 'boolean');
  if (firstIsBooleanArray && !secondIsBooleanArray) {
    source = include as CellValue | CellValue[] | CellValue[][];
    mask = array;
  }

  const matrix = toMatrix(source);
  const maskMatrix = toMatrix(mask);
  if (!matrix || !maskMatrix) return valueError();

  const result: Matrix = [];
  for (let r = 0; r < matrix.length; r++) {
    const maskRow = maskMatrix[r] ?? [];
    const keep = maskRow.some((flag) => toBoolean(flag));
    if (keep) result.push([...matrix[r]]);
  }
  if (result.length === 0) {
    if (ifEmpty !== undefined) return [[ifEmpty]];
    return valueError();
  }
  return result;
}

/**
 * SEQUENCE(rows, [cols], [start], [step]) -> 2D array
 */
export function sequence(
  rows: CellValue,
  cols: CellValue = 1,
  start: CellValue = 1,
  step: CellValue = 1
): Matrix | CellValue {
  const rowCount = Math.trunc(toNumber(rows));
  const colCount = Math.trunc(toNumber(cols));
  const first = toNumber(start);
  const increment = toNumber(step);
  if (!Number.isFinite(rowCount) || !Number.isFinite(colCount)) return valueError();
  if (rowCount < 1 || colCount < 1) return valueError();

  const result: Matrix = [];
  let value = first;
  for (let r = 0; r < rowCount; r++) {
    const row: CellValue[] = [];
    for (let c = 0; c < colCount; c++) {
      row.push(value);
      value += increment;
    }
    result.push(row);
  }
  return result;
}

const UNIQUE: FunctionImpl = (args) => unique(args[0], toBoolean(args[1]), toBoolean(args[2]));
const SORT: FunctionImpl = (args) =>
  sort(args[0], args.length > 1 ? toNumber(args[1]) : 1, args.length > 2 ? toNumber(args[2]) : 1, toBoolean(args[3]));
const FILTER: FunctionImpl = (args) => filter(args[0], args[1], args[2]);
const SEQUENCE: FunctionImpl = (args) =>
  sequence(args[0], args.length > 1 ? args[1] : 1, args.length > 2 ? args[2] : 1, args.length > 3 ? args[3] : 1);

/** Register the dynamic array functions with the given registry. */
export function registerDynamicFunctions(registry: FunctionRegistry): void {
  registry.register('UNIQUE', UNIQUE);
  registry.register('SORT', SORT);
  registry.register('FILTER', FILTER);
  registry.register('SEQUENCE', SEQUENCE);
}

export default registerDynamicFunctions;
