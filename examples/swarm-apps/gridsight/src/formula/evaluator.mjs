/**
 * Formula evaluator with error propagation (US00213).
 * JavaScript version that uses the ErrorValue class from errors.mjs.
 */

import {
  ErrorType,
  ErrorValue,
  isError,
  propagateError,
  cycleError,
} from './errors.mjs';

import { NodeType, BinaryOperator, UnaryOperator } from './ast.ts';
import { Parser } from './parser.ts';
import { tokenize } from './tokenizer.ts';
import { DependencyGraph, addressKey, cloneAddress } from './dependency-graph.ts';
import { FunctionRegistry } from './function-registry.ts';
import { SpillManager } from './spill.ts';
import { registerDynamicFunctions } from '../functions/dynamic.ts';

/** Minimal structural view of a cell (compatible with src/grid/cell.ts|mjs). */
export class CellLike {
  constructor() {
    this.value = null;
    this.formula = undefined;
    this.computedValue = undefined;
    this.__spillOrigin = undefined;
  }
}

/** Minimal structural view of a sheet (compatible with src/grid/sheet.ts|mjs). */
export class SheetLike {
  constructor(name) {
    this.name = name;
  }
  getValue(row, col) { return undefined; }
  getCell(row, col) { return undefined; }
  setCell(row, col, value) {}
}

/** Minimal structural view of a workbook (compatible with src/grid/workbook.ts|mjs). */
export class WorkbookLike {
  getSheet(sheetIdOrName) { return undefined; }
}

export class EvalContext {
  constructor(workbook, currentSheet, currentAddress, functionRegistry, dependencyGraph) {
    this.workbook = workbook;
    this.currentSheet = currentSheet;
    this.currentAddress = currentAddress;
    this.functionRegistry = functionRegistry;
    this.dependencyGraph = dependencyGraph;
  }
}

class CacheEntry {
  constructor(value, dependencies) {
    this.value = value;
    this.dependencies = dependencies;
  }
}

function isFormulaValue(value) {
  return !!value && typeof value === 'object' && value.__formula === true;
}

function isMatrixResult(value) {
  return Array.isArray(value) && value.length > 0 && Array.isArray(value[0]);
}

function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined || value === '') return 0;
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Convert a column label (A, B, ... AA) to a 0-based column index. */
export function colToIndex(label) {
  let index = 0;
  for (const char of label.toUpperCase()) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return index - 1;
}

/** Convert a 0-based column index to its label (0 -> A, 26 -> AA). */
export function indexToCol(index) {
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
export function formatAddress(address) {
  const cell = `${indexToCol(address.col)}${address.row + 1}`;
  return address.sheet ? `${address.sheet}!${cell}` : cell;
}

/** Parse an A1-style reference into a CellAddress (row/col 0-based). */
export function parseAddress(ref) {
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
  constructor(options = {}) {
    this.dependencyGraph = options.dependencyGraph ?? new DependencyGraph();
    this.functionRegistry = options.functionRegistry ?? createDefaultRegistry();
    this.spillManager = new SpillManager();
    this.cache = new Map();
    this.stack = [];
    this.lastCyclePath = [];
  }

  /** Evaluate an AST node against the given context. */
  evaluate(ast, context) {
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
        return valueError();
    }
  }

  /**
   * Evaluate a single cell. `sheet` may be a sheet name or a Sheet object,
   * `address` may be an A1-style string or a CellAddress.
   */
  evaluateCell(workbook, sheet, address) {
    const sheetName = typeof sheet === 'string' ? sheet : sheet.name;
    const target = typeof address === 'string' ? parseAddress(address) : cloneAddress(address);
    const resolvedSheet = typeof sheet === 'string' ? workbook.getSheet(sheet) : sheet;
    if (!resolvedSheet) return refError();

    const cell = resolvedSheet.getCell(target.row, target.col);
    if (!cell) return '';

    const formula = cell.formula ?? (isFormulaValue(cell.value) ? cell.value.expression : undefined);
    if (!formula || !formula.startsWith('=')) {
      return cell.value;
    }

    const context = new EvalContext(
      workbook,
      sheetName,
      { sheet: sheetName, row: target.row, col: target.col },
      this.functionRegistry,
      this.dependencyGraph
    );

    const cached = this.cache.get(addressKey(context.currentAddress));
    if (cached && this.cacheIsFresh(cached, workbook)) {
      return cached.value;
    }

    const ast = this.parseFormula(formula);
    const value = this.evaluateWithCycleGuard(ast, context);
    // Convert ErrorValue to string if needed
    const finalValue = value instanceof ErrorValue ? value.toString() : value;
    this.cache.set(addressKey(context.currentAddress), {
      value: finalValue,
      dependencies: this.snapshotDependencies(context.currentAddress, workbook),
    });
    if (resolvedSheet.getCell(target.row, target.col)) {
      resolvedSheet.getCell(target.row, target.col).computedValue = finalValue;
    }
    return finalValue;
  }

  /** The cycle path detected during the last evaluation, in A1-style text. */
  getCyclePath() {
    return [...this.lastCyclePath];
  }

  /** Cycle path for a cell, in A1-style text (e.g. ['A1', 'B1', 'A1']). */
  cyclePath(address) {
    const target = typeof address === 'string' ? parseAddress(address) : address;
    const cycle = this.dependencyGraph.detectCycle(target);
    return cycle ? cycle.map(formatAddress) : null;
  }

  /** Drop the cached value of a cell and of every cell that depends on it. */
  invalidate(address) {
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
  clearCache() {
    this.cache.clear();
  }

  parseFormula(formula) {
    const source = formula.trim().replace(/^=/, '');
    return new Parser(tokenize(source)).parse();
  }

  evaluateWithCycleGuard(ast, context) {
    const key = addressKey(context.currentAddress);
    if (this.stack.some((entry) => addressKey(entry) === key)) {
      this.recordCycle(context.currentAddress);
      return cycleError();
    }
    this.stack.push(cloneAddress(context.currentAddress));
    try {
      return this.evaluate(ast, context);
    } finally {
      this.stack.pop();
    }
  }

  recordCycle(address) {
    const key = addressKey(address);
    const start = this.stack.findIndex((entry) => addressKey(entry) === key);
    const path = start >= 0 ? this.stack.slice(start) : [cloneAddress(address)];
    this.lastCyclePath = [...path.map(formatAddress), formatAddress(address)];
  }

  evaluateUnary(node, context) {
    const operand = this.evaluate(node.operand, context);
    if (isError(operand)) return operand;
    if (node.operator === UnaryOperator.Minus) return -toNumber(operand);
    if (node.operator === UnaryOperator.Plus) return toNumber(operand);
    return '#VALUE!';
  }

  evaluateBinary(node, context) {
    const left = this.evaluate(node.left, context);
    if (isError(left)) return left;
    const right = this.evaluate(node.right, context);
    if (isError(right)) return right;

    switch (node.operator) {
      case BinaryOperator.Add:
        return toNumber(left) + toNumber(right);
      case BinaryOperator.Subtract:
        return toNumber(left) - toNumber(right);
      case BinaryOperator.Multiply:
        return toNumber(left) * toNumber(right);
      case BinaryOperator.Divide: {
        const divisor = toNumber(right);
        return divisor === 0 ? '#DIV/0!' : toNumber(left) / divisor;
      }
      case BinaryOperator.Power:
        return toNumber(left) ** toNumber(right);
      case BinaryOperator.Equal:
        return left === right;
      case BinaryOperator.NotEqual:
        return left !== right;
      case BinaryOperator.LessThan:
        return (left < right);
      case BinaryOperator.GreaterThan:
        return (left > right);
      case BinaryOperator.LessThanOrEqual:
        return (left <= right);
      case BinaryOperator.GreaterThanOrEqual:
        return (left >= right);
      case BinaryOperator.Concatenate:
        return toText(left) + toText(right);
      default:
        return '#VALUE!';
    }
  }

  evaluateReference(node, context) {
    const address = this.resolveAddress(node.sheet, node.column, node.row, context);
    if (!address) return '#REF!';

    if (context.currentAddress) {
      context.dependencyGraph.addEdge(context.currentAddress, address);
    }

    const sheet = this.resolveSheet(address.sheet, context);
    if (!sheet) return '#REF!';

    const cell = sheet.getCell(address.row, address.col);
    if (!cell) return '';

    const formula = cell.formula ?? (isFormulaValue(cell.value) ? cell.value.expression : undefined);
    if (formula && formula.startsWith('=')) {
      const key = addressKey(address);
      if (this.stack.some((entry) => addressKey(entry) === key)) {
        this.recordCycle(address);
        return '#CYCLE!';
      }
      const nested = new EvalContext(
        context.workbook,
        address.sheet ?? this.sheetName(context.currentSheet),
        address,
        context.functionRegistry,
        context.dependencyGraph
      );
      const ast = this.parseFormula(formula);
      return this.evaluateWithCycleGuard(ast, nested);
    }

    return cell.computedValue !== undefined ? cell.computedValue : cell.value;
  }

  evaluateRange(node, context) {
    const sheetName = node.sheet ?? this.sheetName(context.currentSheet);
    const sheet = this.resolveSheet(sheetName, context);
    if (!sheet) return '#REF!';

    const startCol = colToIndex(node.startColumn);
    const endCol = colToIndex(node.endColumn);
    const startRow = node.startRow - 1;
    const endRow = node.endRow - 1;
    const values = [];

    for (let row = Math.min(startRow, endRow); row <= Math.max(startRow, endRow); row++) {
      for (let col = Math.min(startCol, endCol); col <= Math.max(startCol, endCol); col++) {
        const address = { sheet: sheetName, row, col };
        if (context.currentAddress) context.dependencyGraph.addEdge(context.currentAddress, address);
        const cell = sheet.getCell(row, col);
        if (!cell) {
          values.push('');
          continue;
        }
        const formula = cell.formula ?? (isFormulaValue(cell.value) ? cell.value.expression : undefined);
        if (formula && formula.startsWith('=')) {
          const nested = new EvalContext(
            context.workbook,
            sheetName,
            address,
            context.functionRegistry,
            context.dependencyGraph
          );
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
    return values;
  }

  evaluateFunction(node, context) {
    const impl = context.functionRegistry.get(node.name);
    if (!impl) return '#NAME?';
    const args = node.args.map((arg) => this.evaluate(arg, context));
    
    // Error propagation: if any argument is an error, return the first error
    // EXCEPT for error-handling functions that need to process errors themselves
    const errorHandlingFunctions = new Set(['ISERROR', 'ISERR', 'ISNA', 'ERROR.TYPE', 'IFERROR', 'IFNA']);
    const funcName = node.name.toUpperCase();
    if (!errorHandlingFunctions.has(funcName)) {
      const propagated = propagateError(args);
      if (propagated) return propagated;
    }
    
    const result = impl(args, context);
    if (isMatrixResult(result)) {
      return this.spillResult(result, context);
    }
    // Convert ErrorValue objects to their string representation
    // Also handle error strings (from core.ts functions)
    if (result instanceof ErrorValue) {
      return result.toString();
    }
    if (typeof result === 'string' && result.startsWith('#')) {
      return result;
    }
    return result;
  }

  /**
   * Write a 2D array result into the grid next to the formula cell.
   * Returns the top-left value of the spilled range (or `#SPILL!` when the
   * target area is blocked).
   */
  spillResult(matrix, context) {
    const origin = context.currentAddress;
    const rows = matrix.length;
    const cols = matrix[0]?.length ?? 0;
    if (!origin || rows === 0 || cols === 0) return '#VALUE!';

    const sheet = this.resolveSheet(origin.sheet ?? this.sheetName(context.currentSheet), context);
    if (!sheet) return '#REF!';

    const precedents = Array.from(context.dependencyGraph.getDependencies(origin));
    const blocked =
      this.spillManager.checkBlocked(context.workbook, origin, rows, cols) ??
      this.checkAdjacentBlocked(context, origin, rows, cols, precedents);
    if (blocked) {
      this.clearSpill(origin, sheet);
      return spillError();
    }

    const previous = this.spillManager.releaseRange(origin);
    if (!this.spillManager.reserveRange(origin, rows, cols)) {
      return spillError();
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
   */
  checkAdjacentBlocked(context, origin, rows, cols, precedents) {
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
        const formula = cell.formula ?? (isFormulaValue(cell.value) ? cell.value.expression : undefined);
        if (formula && formula.startsWith('=')) continue;
        if (cell.value === '' || cell.value === null || cell.value === undefined) continue;
        return { sheet: origin.sheet, row, col };
      }
    }
    return null;
  }

  writeSpillCell(sheet, row, col, value, origin) {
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
  clearSpill(origin, sheet) {
    const range = this.spillManager.releaseRange(origin);
    if (!range) return;
    for (let row = range.start.row; row <= range.end.row; row++) {
      for (let col = range.start.col; col <= range.end.col; col++) {
        if (row === origin.row && col === origin.col) continue;
        this.writeSpillCell(sheet, row, col, '', origin);
      }
    }
  }

  resolveAddress(sheet, column, row, context) {
    const sheetName = sheet ?? this.sheetName(context.currentSheet);
    const col = colToIndex(column);
    const rowIndex = row - 1;
    if (col < 0 || rowIndex < 0) return null;
    return { sheet: sheetName, row: rowIndex, col };
  }

  resolveSheet(sheetName, context) {
    if (!sheetName) return undefined;
    return context.workbook.getSheet(sheetName);
  }

  sheetName(sheet) {
    return typeof sheet === 'string' ? sheet : sheet.name;
  }

  cacheIsFresh(entry, workbook) {
    for (const [key, snapshot] of entry.dependencies) {
      const current = this.readValueByKey(key, workbook);
      if (current !== snapshot) return false;
    }
    return true;
  }

  snapshotDependencies(address, workbook) {
    const snapshot = new Map();
    for (const dependency of this.dependencyGraph.getDependencies(address)) {
      const key = addressKey(dependency);
      snapshot.set(key, this.readValueByKey(key, workbook));
    }
    return snapshot;
  }

  readValueByKey(key, workbook) {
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
export function createDefaultRegistry() {
  const registry = new FunctionRegistry();
  const numbers = (args) =>
    args.flatMap((arg) => (Array.isArray(arg) ? arg : [arg])).filter(
      (value) => typeof value === 'number'
    );

  registry.register('SUM', (args) => numbers(args).reduce((sum, value) => sum + value, 0));
  registry.register('AVERAGE', (args) => {
    const values = numbers(args);
    return values.length === 0 ? '#DIV/0!' : values.reduce((sum, value) => sum + value, 0) / values.length;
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
  
  // IF function
  registry.register('IF', (args, _context) => {
    const condition = args[0];
    const isTrue = condition === true || (typeof condition === 'number' && condition !== 0);
    const trueBranch = args[1];
    const falseBranch = args.length > 2 ? args[2] : false;
    return isTrue ? trueBranch : falseBranch;
  });
  
  registerDynamicFunctions(registry);
  return registry;
}

export default Evaluator;