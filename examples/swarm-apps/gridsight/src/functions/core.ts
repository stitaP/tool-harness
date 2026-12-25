/**
 * Core spreadsheet function implementations (US0024).
 * Registers: SUM, AVERAGE, COUNT, COUNTA, MIN, MAX, IF, IFS, AND, OR, NOT,
 * ROUND, ABS, SQRT, POWER, MOD, IFERROR, ISERROR, ISBLANK, ISNUMBER
 * plus arithmetic operators and error propagation.
 */

import { FunctionRegistry, type FunctionImpl } from '../formula/function-registry.ts';
import type { EvalContext } from '../formula/evaluator.ts';
import type { CellValue } from '../grid/types.ts';
import { divByZero, valueError, naError, isError } from './errors.ts';

/** Helper: convert value to number (Excel-like behavior). */
function toNumber(value: CellValue | undefined): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined || value === '') return 0;
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Helper: check if value is a number (not boolean, not error). */
function isNumberValue(value: CellValue | undefined): boolean {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Helper: check if value is blank/empty. */
function isBlank(value: CellValue | undefined): boolean {
  return value === null || value === undefined || value === '';
}

/** Helper: flatten array arguments (ranges come as arrays). */
function flattenArgs(args: CellValue[]): CellValue[] {
  return args.flatMap((arg) => (Array.isArray(arg) ? arg : [arg]));
}

/** Helper: filter numeric values from args (ignores text, blanks, errors). */
function getNumbers(args: CellValue[]): number[] {
  return flattenArgs(args)
    .filter((v): v is number => isNumberValue(v));
}

/** Helper: filter non-blank values from args. */
function getNonBlank(args: CellValue[]): CellValue[] {
  return flattenArgs(args).filter((v) => !isBlank(v));
}

/** Helper: round-half-away-from-zero (Excel behavior). */
function roundHalfAwayFromZero(value: number, digits: number): number {
  const factor = 10 ** digits;
  const scaled = value * factor;
  const rounded = scaled >= 0 ? Math.floor(scaled + 0.5) : Math.ceil(scaled - 0.5);
  return rounded / factor;
}

/** Check if any argument is an error (for error propagation). */
function findError(args: CellValue[]): CellValue | undefined {
  for (const arg of flattenArgs(args)) {
    if (isError(arg)) return arg;
  }
  return undefined;
}

// ============================================================================
// Arithmetic & Comparison Operators (handled by evaluator, but we export helpers)
// ============================================================================

// ============================================================================
// Math Functions
// ============================================================================

const SUM: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return getNumbers(args).reduce((sum, v) => sum + v, 0);
};

const AVERAGE: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  if (numbers.length === 0) return divByZero();
  return numbers.reduce((sum, v) => sum + v, 0) / numbers.length;
};

const COUNT: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return getNumbers(args).length;
};

const COUNTA: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return getNonBlank(args).length;
};

const MIN: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  return numbers.length ? Math.min(...numbers) : 0;
};

const MAX: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  return numbers.length ? Math.max(...numbers) : 0;
};

const ABS: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return Math.abs(toNumber(args[0]));
};

const SQRT: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = toNumber(args[0]);
  if (n < 0) return valueError();
  return Math.sqrt(n);
};

const POWER: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const base = toNumber(args[0]);
  const exp = toNumber(args[1]);
  return base ** exp;
};

const MOD: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const divisor = toNumber(args[1]);
  if (divisor === 0) return divByZero();
  return toNumber(args[0]) % divisor;
};

const ROUND: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const value = toNumber(args[0]);
  const digits = args.length > 1 ? Math.trunc(toNumber(args[1])) : 0;
  return roundHalfAwayFromZero(value, digits);
};

// ============================================================================
// Logical Functions
// ============================================================================

const IF: FunctionImpl = (args, context) => {
  const error = findError(args);
  if (error) return error;
  // Lazy evaluation: only evaluate the chosen branch
  const condition = args[0];
  const isTrue = condition === true || (typeof condition === 'number' && condition !== 0);
  const trueBranch = args[1];
  const falseBranch = args.length > 2 ? args[2] : false;
  // Evaluate only the chosen branch
  // Note: args are already evaluated by the evaluator, so we just return the value
  return isTrue ? trueBranch : falseBranch;
};

const IFS: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  // IFS takes pairs: condition1, value1, condition2, value2, ...
  // Returns value of first true condition
  for (let i = 0; i < args.length; i += 2) {
    const condition = args[i];
    const isTrue = condition === true || (typeof condition === 'number' && condition !== 0);
    if (isTrue) {
      return args[i + 1] ?? naError();
    }
  }
  return naError(); // No condition matched
};

const AND: FunctionImpl = (args, _context) => {
  // Short-circuit: evaluate args lazily would require special handling
  // For now, args are pre-evaluated, but we implement short-circuit logic
  for (const arg of flattenArgs(args)) {
    if (isError(arg)) return arg;
    const isTrue = arg === true || (typeof arg === 'number' && arg !== 0);
    if (!isTrue) return false;
  }
  return true;
};

const OR: FunctionImpl = (args, _context) => {
  for (const arg of flattenArgs(args)) {
    if (isError(arg)) return arg;
    const isTrue = arg === true || (typeof arg === 'number' && arg !== 0);
    if (isTrue) return true;
  }
  return false;
};

const NOT: FunctionImpl = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const arg = args[0];
  const isTrue = arg === true || (typeof arg === 'number' && arg !== 0);
  return !isTrue;
};

// ============================================================================
// Error Handling Functions
// ============================================================================

const IFERROR: FunctionImpl = (args, _context) => {
  const value = args[0];
  if (isError(value)) {
    return args.length > 1 ? args[1] : '';
  }
  return value;
};

const ISERROR: FunctionImpl = (args, _context) => {
  return isError(args[0]);
};

const ISERR: FunctionImpl = (args, _context) => {
  const value = args[0];
  if (!isError(value)) return false;
  return value !== '#N/A';
};

const ISNA: FunctionImpl = (args, _context) => {
  return args[0] === '#N/A';
};

const ERROR_TYPE: FunctionImpl = (args, _context) => {
  const value = args[0];
  if (!isError(value)) return '#N/A';
  // Excel ERROR.TYPE codes
  switch (value) {
    case '#NULL!': return 1;
    case '#DIV/0!': return 2;
    case '#VALUE!': return 3;
    case '#REF!': return 4;
    case '#NAME?': return 5;
    case '#NUM!': return 6;
    case '#N/A': return 7;
    case '#GETTING_DATA': return 8;
    default: return '#N/A';
  }
};

const ISBLANK: FunctionImpl = (args, _context) => {
  return isBlank(args[0]);
};

const ISNUMBER: FunctionImpl = (args, _context) => {
  return isNumberValue(args[0]);
};

// ============================================================================
// NA function
// ============================================================================

const NA: FunctionImpl = (_args, _context) => {
  return naError();
};

// ============================================================================
// Register all core functions
// ============================================================================

/** Register all core spreadsheet functions with the given registry. */
export function registerCoreFunctions(registry: FunctionRegistry): void {
  // Math functions
  registry.register('SUM', SUM);
  registry.register('AVERAGE', AVERAGE);
  registry.register('COUNT', COUNT);
  registry.register('COUNTA', COUNTA);
  registry.register('MIN', MIN);
  registry.register('MAX', MAX);
  registry.register('ABS', ABS);
  registry.register('SQRT', SQRT);
  registry.register('POWER', POWER);
  registry.register('MOD', MOD);
  registry.register('ROUND', ROUND);

  // Logical functions
  registry.register('IF', IF);
  registry.register('IFS', IFS);
  registry.register('AND', AND);
  registry.register('OR', OR);
  registry.register('NOT', NOT);

  // Error handling functions
  registry.register('IFERROR', IFERROR);
  registry.register('ISERROR', ISERROR);
  registry.register('ISERR', ISERR);
  registry.register('ISNA', ISNA);
  registry.register('ERROR.TYPE', ERROR_TYPE);
  registry.register('ISBLANK', ISBLANK);
  registry.register('ISNUMBER', ISNUMBER);

  // NA function
  registry.register('NA', NA);
}

export default registerCoreFunctions;