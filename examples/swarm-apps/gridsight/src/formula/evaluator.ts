/**
 * Formula evaluator with dependency tracking (US0023).
 *
 * Walks the AST produced by `src/formula/parser.ts`, resolves cell references
 * against a Workbook/Sheet, records dependency edges in a DependencyGraph,
 * detects circular references (`#CYCLE!`) and caches computed values.
 *
 * Full workbook recalculation and incremental propagation are deferred to a
 * later story; this module evaluates a single cell on demand.
 */

import { NodeType, BinaryOperator, UnaryOperator } from './ast.ts';
import type { ASTNode } from './ast.ts';
import { Parser } from './parser.ts';
import { tokenize } from './tokenizer.ts';
import { DependencyGraph, addressKey, cloneAddress } from './dependency-graph.ts';
import { FunctionRegistry } from './function-registry.ts';
import { SpillManager } from './spill.ts';
import { registerDynamicFunctions } from '../functions/dynamic.ts';
import type { CellAddress, CellValue } from '../grid/types.ts';

export const CYCLE_ERROR = '#CYCLE!';
export const DIVIDE_ERROR = '#DIV/0!';
export const REF_ERROR = '#REF!';
export const NAME_ERROR = '#NAME?';
export const VALUE_ERROR = '#VALUE!';
export const SPILL_ERROR = '#SPILL!';

/** Minimal structural view of a cell (compatible with src/grid/cell.ts|mjs). */
export interface CellLike {
  value: CellValue;
  formula?: string;
  computedValue?: CellValue;
  /** Set by the evaluator on cells that belong to a spill range. */
  __spillOrigin?: string;
}

/** Minimal structural view of a sheet (compatible with src/grid/sheet.ts|mjs). */
export interface SheetLike {
  name: string;
  getValue(row: number, col: number): CellValue | undefined;
  getCell(row: number, col: number): CellLike | undefined;
  /** Optional: used by the evaluator to write spilled array results. */
  setCell?(row: number, col: number, value: CellValue): void;
}

/** Minimal structural view of a workbook (compatible with src/grid/workbook.ts|mjs). */
export interface WorkbookLike {
  getSheet(sheetIdOrName: string): SheetLike | undefined;
}

export interface EvalContext {
  workbook: WorkbookLike;
  currentSheet: string | SheetLike;
  currentAddress: CellAddress;
  functionRegistry: FunctionRegistry;
  dependencyGraph: DependencyGraph;
}

interface CacheEntry {
  value: CellValue;
  /** Snapshot of the values of the cells this result depends on. */
  dependencies: Map<string, CellValue | undefined>;
}

function isErrorValue(value: CellValue | undefined): boolean {
  return typeof value === 'string' && value.startsWith('#');
}

function isFormulaValue(value: CellValue | undefined): boolean {
  return !!value && typeof value === 'object' && (value as any).__formula === true;
}

/** Whether a function result is a 2D array (dynamic array result). */
function isMatrixResult(value: CellValue | undefined): boolean {
  return Array.isArray(value) && value.length > 0 && Array.isArray(value[0]);
}

function toNumber(value: CellValue | undefined): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined || value === '') return 0;
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Convert a column label (A, B, ... AA) to a 0-based column index. */
export function colToIndex(label: string): number {
  let index = 0;
  for (const char of label.toUpperCase()) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return index - 1;
}

/** Convert a 0-based column index to its label (0 -> A, 26 -> AA). */
export function indexToCol(index: number): string {
  let label = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/** Format an address as A1-style text, e.g. `Sheet1!A1` or `A1`. */
export function formatAddress(address: CellAddress): string {
  const cell = `${indexToCol(address.col)}${address.row + 1}`;
  return address.sheet ? `${address.sheet}!${cell}` : cell;
}

/** Parse an A1-style reference into a CellAddress (row/col 0-based). */
export function parseAddress(ref: string): CellAddress {
  const match = /^'?([^'!]+)'?!\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (match) {
    return {
      sheet: match[1],
      col: colToIndex(match[2]),
      row: parseInt(match[3], 10) - 1,
    };
  }
  const simple = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!simple) throw new Error(`Invalid cell reference: ${ref}`);
  return {
    col: colToIndex(simple[1]),
    row: parseInt(simple[2], 10) - 1,
  };
}

export class Evaluator {
  public readonly dependencyGraph: DependencyGraph;
  public readonly functionRegistry: FunctionRegistry;
  /** Tracks the spill ranges reserved by dynamic array formulas. */
  public readonly spillManager: SpillManager = new SpillManager();
  private cache: Map<string, CacheEntry> = new Map();
  /** Cells whose formula is currently being evaluated (cycle detection). */
  private stack: CellAddress[] = [];
  /** Last detected cycle path, in A1-style text. */
  private lastCyclePath: string[] = [];

  constructor(options?: {
    dependencyGraph?: DependencyGraph;
    functionRegistry?: FunctionRegistry;
  }) {
    this.dependencyGraph = options?.dependencyGraph ?? new DependencyGraph();
    this.functionRegistry = options?.functionRegistry ?? createDefaultRegistry();
  }

  /** Evaluate an AST node against the given context. */
  evaluate(ast: ASTNode, context: EvalContext): CellValue {
    switch (ast.type) {
      case NodeType.Literal:
        return ast.value;

      case NodeType.Paren:
        return this.evaluate(ast.expression, context);

      case NodeType.UnaryOp:
        return this.evaluateUnary(ast, context);

      case NodeType.BinaryOp:
        return this.evaluateBinary(ast, context);

      case NodeType.Reference:
        return this.evaluateReference(ast, context);

      case NodeType.Range:
        return this.evaluateRange(ast, context);

      case NodeType.FunctionCall:
        return this.evaluateFunction(ast, context);

      default:
        return VALUE_ERROR;
    }
  }

  /**
   * Evaluate a single cell. `sheet` may be a sheet name or a Sheet object,
   * `address` may be an A1-style string or a CellAddress.
   */
  evaluateCell(
    workbook: WorkbookLike,
    sheet: string | SheetLike,
    address: string | CellAddress
  ): CellValue {
    const sheetName = typeof sheet === 'string' ? sheet : sheet.name;
    const target = typeof address === 'string' ? parseAddress(address) : cloneAddress(address);
    const resolvedSheet = typeof sheet === 'string' ? workbook.getSheet(sheet) : sheet;
    if (!resolvedSheet) return REF_ERROR;

    const cell = resolvedSheet.getCell(target.row, target.col);
    if (!cell) return '';

    const formula = cell.formula ?? (isFormulaValue(cell.value) ? (cell.value as any).expression : undefined);
    if (!formula || !formula.startsWith('=')) {
      return cell.value;
    }

    const context: EvalContext = {
      workbook,
      currentSheet: sheetName,
      currentAddress: { sheet: sheetName, row: target.row, col: target.col },
      functionRegistry: this.functionRegistry,
      dependencyGraph: this.dependencyGraph,
    };

    const cached = this.cache.get(addressKey(context.currentAddress));
    if (cached && this.cacheIsFresh(cached, workbook)) {
      return cached.value;
    }

    const ast = this.parseFormula(formula);
    const value = this.evaluateWithCycleGuard(ast, context);
    this.cache.set(addressKey(context.currentAddress), {
      value,
      dependencies: this.snapshotDependencies(context.currentAddress, workbook),
    });
    if (resolvedSheet.getCell(target.row, target.col)) {
      (resolvedSheet.getCell(target.row, target.col) as CellLike).computedValue = value;
    }
    return value;
  }

  /** The cycle path detected during the last evaluation, in A1-style text. */
  getCyclePath(): string[] {
    return [...this.lastCyclePath];
  }

  /** Cycle path for a cell, in A1-style text (e.g. ['A1', 'B1', 'A1']). */
  cyclePath(address: string | CellAddress): string[] | null {
    const target = typeof address === 'string' ? parseAddress(address) : address;
    const cycle = this.dependencyGraph.detectCycle(target);
    return cycle ? cycle.map(formatAddress) : null;
  }

  /** Drop the cached value of a cell and of every cell that depends on it. */
  invalidate(address: string | CellAddress): void {
    const target = typeof address === 'string' ? parseAddress(address) : address;
    const key = addressKey(target);
    this.cache.delete(key);
    const dependents = this.dependencyGraph.getDependents(target);
    for (const dependent of dependents) {
      this.cache.delete(addressKey(dependent));
      this.invalidate(dependent);
    }
  }

  /** Drop all cached values. */
  clearCache(): void {
    this.cache.clear();
  }

  private parseFormula(formula: string): ASTNode {
    const source = formula.trim().replace(/^=/, '');
    return new Parser(tokenize(source)).parse();
  }

  private evaluateWithCycleGuard(ast: ASTNode, context: EvalContext): CellValue {
    const key = addressKey(context.currentAddress);
    if (this.stack.some((entry) => addressKey(entry) === key)) {
      this.recordCycle(context.currentAddress);
      return CYCLE_ERROR;
    }
    this.stack.push(cloneAddress(context.currentAddress));
    try {
      return this.evaluate(ast, context);
    } finally {
      this.stack.pop();
    }
  }

  private recordCycle(address: CellAddress): void {
    const key = addressKey(address);
    const start = this.stack.findIndex((entry) => addressKey(entry) === key);
    const path = start >= 0 ? this.stack.slice(start) : [cloneAddress(address)];
    this.lastCyclePath = [...path.map(formatAddress), formatAddress(address)];
  }

  private evaluateUnary(node: any, context: EvalContext): CellValue {
    const operand = this.evaluate(node.operand, context);
    if (isErrorValue(operand)) return operand;
    if (node.operator === UnaryOperator.Minus) return -toNumber(operand);
    if (node.operator === UnaryOperator.Plus) return toNumber(operand);
    return VALUE_ERROR;
  }

  private evaluateBinary(node: any, context: EvalContext): CellValue {
    const left = this.evaluate(node.left, context);
    if (isErrorValue(left)) return left;
    const right = this.evaluate(node.right, context);
    if (isErrorValue(right)) return right;

    switch (node.operator) {
      case BinaryOperator.Add:
        return toNumber(left) + toNumber(right);
      case BinaryOperator.Subtract:
        return toNumber(left) - toNumber(right);
      case BinaryOperator.Multiply:
        return toNumber(left) * toNumber(right);
      case BinaryOperator.Divide: {
        const divisor = toNumber(right);
        return divisor === 0 ? DIVIDE_ERROR : toNumber(left) / divisor;
      }
      case BinaryOperator.Power:
        return toNumber(left) ** toNumber(right);
      case BinaryOperator.Equal:
        return left === right;
      case BinaryOperator.NotEqual:
        return left !== right;
      case BinaryOperator.LessThan:
        return (left as any) < (right as any);
      case BinaryOperator.GreaterThan:
        return (left as any) > (right as any);
      case BinaryOperator.LessThanOrEqual:
        return (left as any) <= (right as any);
      case BinaryOperator.GreaterThanOrEqual:
        return (left as any) >= (right as any);
      case BinaryOperator.Concatenate:
        return toText(left) + toText(right);
      default:
        return VALUE_ERROR;
    }
  }

  private evaluateReference(node: any, context: EvalContext): CellValue {
    const address = this.resolveAddress(node.sheet, node.column, node.row, context);
    if (!address) return REF_ERROR;

    if (context.currentAddress) {
      context.dependencyGraph.addEdge(context.currentAddress, address);
    }

    const sheet = this.resolveSheet(address.sheet, context);
    if (!sheet) return REF_ERROR;

    const cell = sheet.getCell(address.row, address.col);
    if (!cell) return '';

    const formula = cell.formula ?? (isFormulaValue(cell.value) ? (cell.value as any).expression : undefined);
    if (formula && formula.startsWith('=')) {
      const key = addressKey(address);
      if (this.stack.some((entry) => addressKey(entry) === key)) {
        this.recordCycle(address);
        return CYCLE_ERROR;
      }
      const nested: EvalContext = {
        workbook: context.workbook,
        currentSheet: address.sheet ?? this.sheetName(context.currentSheet),
        currentAddress: address,
        functionRegistry: context.functionRegistry,
        dependencyGraph: context.dependencyGraph,
      };
      const ast = this.parseFormula(formula);
      return this.evaluateWithCycleGuard(ast, nested);
    }

    return cell.computedValue !== undefined ? cell.computedValue : cell.value;
  }

  private evaluateRange(node: any, context: EvalContext): CellValue {
    const sheetName = node.sheet ?? this.sheetName(context.currentSheet);
    const sheet = this.resolveSheet(sheetName, context);
    if (!sheet) return REF_ERROR;

    const startCol = colToIndex(node.startColumn);
    const endCol = colToIndex(node.endColumn);
    const startRow = node.startRow - 1;
    const endRow = node.endRow - 1;
    const values: CellValue[] = [];

    for (let row = Math.min(startRow, endRow); row <= Math.max(startRow, endRow); row++) {
      for (let col = Math.min(startCol, endCol); col <= Math.max(startCol, endCol); col++) {
        const address: CellAddress = { sheet: sheetName, row, col };
        if (context.currentAddress) context.dependencyGraph.addEdge(context.currentAddress, address);
        const cell = sheet.getCell(row, col);
        if (!cell) {
          values.push('');
          continue;
        }
        const formula = cell.formula ?? (isFormulaValue(cell.value) ? (cell.value as any).expression : undefined);
        if (formula && formula.startsWith('=')) {
          const nested: EvalContext = {
            workbook: context.workbook,
            currentSheet: sheetName,
            currentAddress: address,
            functionRegistry: context.functionRegistry,
            dependencyGraph: context.dependencyGraph,
          };
          values.push(this.evaluateWithCycleGuard(this.parseFormula(formula), nested));
        } else {
          values.push(cell.computedValue !== undefined ? cell.computedValue : cell.value);
        }
      }
    }
    // Keep the original shape of the range so dynamic array functions can
    // rebuild a 2D matrix from the flat list of values.
    const rowCount = Math.abs(endRow - startRow) + 1;
    const colCount = Math.abs(endCol - startCol) + 1;
    Object.defineProperty(values, '__rows', { value: rowCount, enumerable: false });
    Object.defineProperty(values, '__cols', { value: colCount, enumerable: false });
    return values as unknown as CellValue;
  }

  private evaluateFunction(node: any, context: EvalContext): CellValue {
    const impl = context.functionRegistry.get(node.name);
    if (!impl) return NAME_ERROR;
    const args: CellValue[] = node.args.map((arg: ASTNode) => this.evaluate(arg, context));
    if (args.some((arg) => isErrorValue(arg))) {
      return args.find((arg) => isErrorValue(arg)) as CellValue;
    }
    const result = impl(args, context);
    if (isMatrixResult(result)) {
      return this.spillResult(result as unknown as CellValue[][], context);
    }
    return result;
  }

  /**
   * Write a 2D array result into the grid next to the formula cell.
   * Returns the top-left value of the spilled range (or `#SPILL!` when the
   * target area is blocked).
   */
  private spillResult(matrix: CellValue[][], context: EvalContext): CellValue {
    const origin = context.currentAddress;
    const rows = matrix.length;
    const cols = matrix[0]?.length ?? 0;
    if (!origin || rows === 0 || cols === 0) return VALUE_ERROR;

    const sheet = this.resolveSheet(origin.sheet ?? this.sheetName(context.currentSheet), context);
    if (!sheet) return REF_ERROR;

    const precedents = Array.from(context.dependencyGraph.getDependencies(origin));
    const blocked =
      this.spillManager.checkBlocked(context.workbook, origin, rows, cols) ??
      this.checkAdjacentBlocked(context, origin, rows, cols, precedents);
    if (blocked) {
      this.clearSpill(origin, sheet);
      return SPILL_ERROR;
    }

    const previous = this.spillManager.releaseRange(origin);
    if (!this.spillManager.reserveRange(origin, rows, cols)) {
      return SPILL_ERROR;
    }

    // Register the spill origin with its precedent cells so that a change to
    // a source cell triggers a recalculation (and a possible resize).
    context.dependencyGraph.addSpillOrigin(origin, precedents);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const value = matrix[r][c];
        const row = origin.row + r;
        const col = origin.col + c;
        if (r === 0 && c === 0) {
          // The origin keeps its formula; only its computed value is updated.
          const cell = sheet.getCell(row, col);
          if (cell) {
            cell.computedValue = value;
          }
          continue;
        }
        this.writeSpillCell(sheet, row, col, value, origin);
      }
    }

    // Clear cells that belonged to a previous, larger spill.
    if (previous) {
      for (let row = previous.start.row; row <= previous.end.row; row++) {
        for (let col = previous.start.col; col <= previous.end.col; col++) {
          if (row >= origin.row && row < origin.row + rows && col >= origin.col && col < origin.col + cols) {
            continue;
          }
          if (row === origin.row && col === origin.col) continue;
          this.writeSpillCell(sheet, row, col, '', origin);
        }
      }
    }

    return matrix[0][0];
  }

  /**
   * A cell directly next to the spill range that is not a precedent of the
   * formula blocks the spill (the result would overwrite unrelated data).
   *
   * The inspected area is the spill rectangle extended by one column to the
   * right; precedent cells and cells that belong to the same spill are
   * ignored.
   */
  private checkAdjacentBlocked(
    context: EvalContext,
    origin: CellAddress,
    rows: number,
    cols: number,
    precedents: CellAddress[]
  ): CellAddress | null {
    const sheet = this.resolveSheet(origin.sheet ?? this.sheetName(context.currentSheet), context);
    if (!sheet) return null;
    const precedentKeys = new Set(precedents.map((address) => addressKey(address)));
    const own = this.spillManager.getSpillRange(origin);
    const ownKey = addressKey(origin);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const row = origin.row + r;
        const col = origin.col + c;
        if (row === origin.row && col === origin.col) continue; // the origin itself
        if (precedentKeys.has(addressKey({ sheet: origin.sheet, row, col }))) continue;
        if (own && row >= own.start.row && row <= own.end.row && col >= own.start.col && col <= own.end.col) {
          continue; // part of the same spill
        }
        const cell = sheet.getCell(row, col);
        if (!cell) continue;
        if (cell.__spillOrigin === ownKey) continue; // written by this spill
        const formula = cell.formula ?? (isFormulaValue(cell.value) ? (cell.value as any).expression : undefined);
        if (formula && formula.startsWith('=')) continue;
        if (cell.value === '' || cell.value === null || cell.value === undefined) continue;
        return { sheet: origin.sheet, row, col };
      }
    }
    return null;
  }

  private writeSpillCell(
    sheet: SheetLike,
    row: number,
    col: number,
    value: CellValue,
    origin: CellAddress
  ): void {
    if (typeof sheet.setCell === 'function') {
      sheet.setCell(row, col, value);
    }
    const cell = sheet.getCell(row, col);
    if (!cell) return;
    if (cell.formula !== undefined) cell.formula = undefined;
    cell.value = value;
    cell.computedValue = value;
    cell.__spillOrigin = addressKey(origin);
  }

  /** Remove the spilled cells of `origin` (used when the spill is blocked). */
  private clearSpill(origin: CellAddress, sheet: SheetLike): void {
    const range = this.spillManager.releaseRange(origin);
    if (!range) return;
    for (let row = range.start.row; row <= range.end.row; row++) {
      for (let col = range.start.col; col <= range.end.col; col++) {
        if (row === origin.row && col === origin.col) continue;
        this.writeSpillCell(sheet, row, col, '', origin);
      }
    }
  }

  private resolveAddress(
    sheet: string | null,
    column: string,
    row: number,
    context: EvalContext
  ): CellAddress | null {
    const sheetName = sheet ?? this.sheetName(context.currentSheet);
    const col = colToIndex(column);
    const rowIndex = row - 1;
    if (col < 0 || rowIndex < 0) return null;
    return { sheet: sheetName, row: rowIndex, col };
  }

  private resolveSheet(sheetName: string | undefined, context: EvalContext): SheetLike | undefined {
    if (!sheetName) return undefined;
    return context.workbook.getSheet(sheetName);
  }

  private sheetName(sheet: string | SheetLike): string {
    return typeof sheet === 'string' ? sheet : sheet.name;
  }

  private cacheIsFresh(entry: CacheEntry, workbook: WorkbookLike): boolean {
    for (const [key, snapshot] of entry.dependencies) {
      const current = this.readValueByKey(key, workbook);
      if (current !== snapshot) return false;
    }
    return true;
  }

  private snapshotDependencies(address: CellAddress, workbook: WorkbookLike): Map<string, CellValue | undefined> {
    const snapshot = new Map<string, CellValue | undefined>();
    for (const dependency of this.dependencyGraph.getDependencies(address)) {
      const key = addressKey(dependency);
      snapshot.set(key, this.readValueByKey(key, workbook));
    }
    return snapshot;
  }

  private readValueByKey(key: string, workbook: WorkbookLike): CellValue | undefined {
    const [sheetName, coords] = key.split('!');
    const [row, col] = coords.split(':').map((part) => parseInt(part, 10));
    const sheet = workbook.getSheet(sheetName);
    if (!sheet) return undefined;
    const cell = sheet.getCell(row, col);
    if (!cell) return undefined;
    return cell.computedValue !== undefined ? cell.computedValue : cell.value;
  }
}

/** Registry with the standard spreadsheet functions. */
export function createDefaultRegistry(): FunctionRegistry {
  const registry = new FunctionRegistry();
  const numbers = (args: CellValue[]): number[] =>
    args.flatMap((arg) => (Array.isArray(arg) ? arg : [arg])).filter(
      (value): value is number => typeof value === 'number'
    );

  registry.register('SUM', (args) => numbers(args).reduce((sum, value) => sum + value, 0));
  registry.register('AVERAGE', (args) => {
    const values = numbers(args);
    return values.length === 0 ? DIVIDE_ERROR : values.reduce((sum, value) => sum + value, 0) / values.length;
  });
  registry.register('MIN', (args) => {
    const values = numbers(args);
    return values.length ? Math.min(...values) : 0;
  });
  registry.register('MAX', (args) => {
    const values = numbers(args);
    return values.length ? Math.max(...values) : 0;
  });
  registry.register('COUNT', (args) => numbers(args).length);
  registry.register('CONCATENATE', (args) => args.map((arg) => toText(arg)).join(''));
  registry.register('ABS', (args) => Math.abs(toNumber(args[0])));
  registry.register('ROUND', (args) => {
    const digits = args.length > 1 ? toNumber(args[1]) : 0;
    const factor = 10 ** digits;
    return Math.round(toNumber(args[0]) * factor) / factor;
  });
  registerDynamicFunctions(registry);
  return registry;
}

export default Evaluator;
