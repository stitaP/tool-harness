/**
 * Extended math functions for GridSight spreadsheet engine (US00212).
 * 
 * Implements: TRUNC, INT, SIGN, ROUNDUP, ROUNDDOWN, CEILING, FLOOR, EVEN, ODD,
 * GCD, LCM, PRODUCT, SUMPRODUCT, SUMSQ, SQRTPI, DEGREES, RADIANS, PI,
 * EXP, LN, LOG, LOG10, FACT, COMBIN, PERMUT, RAND, RANDBETWEEN
 * 
 * Note: ABS, SQRT, POWER, MOD, ROUND are already in core.ts (US0024).
 */

import { divByZero, valueError, naError, isError } from './errors.ts';

/** Helper: convert value to number (Excel-like behavior). */
function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined || value === '') return 0;
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Helper: check if value is a number (not boolean, not error). */
function isNumberValue(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Helper: check if value is blank/empty. */
function isBlank(value) {
  return value === null || value === undefined || value === '';
}

/** Helper: flatten array arguments (ranges come as arrays). */
function flattenArgs(args) {
  return args.flatMap((arg) => (Array.isArray(arg) ? arg : [arg]));
}

/** Check if any argument is an error (for error propagation). */
function findError(args) {
  for (const arg of flattenArgs(args)) {
    if (isError(arg)) return arg;
  }
  return undefined;
}

/** Round-half-away-from-zero (Excel behavior). */
function roundHalfAwayFromZero(value, digits) {
  const factor = 10 ** digits;
  const scaled = value * factor;
  const rounded = scaled >= 0 ? Math.floor(scaled + 0.5) : Math.ceil(scaled - 0.5);
  return rounded / factor;
}

// ============================================================================
// Extended Math Functions
// ============================================================================

/** TRUNC - Truncates a number to an integer by removing the fractional part. */
const TRUNC = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const value = toNumber(args[0]);
  const digits = args.length > 1 ? Math.trunc(toNumber(args[1])) : 0;
  const factor = 10 ** digits;
  return Math.trunc(value * factor) / factor;
};

/** INT - Rounds a number down to the nearest integer. */
const INT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return Math.floor(toNumber(args[0]));
};

/** SIGN - Returns the sign of a number: 1 if positive, 0 if zero, -1 if negative. */
const SIGN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = toNumber(args[0]);
  if (n > 0) return 1;
  if (n < 0) return -1;
  return 0;
};

/** ROUNDUP - Rounds a number up, away from zero. */
const ROUNDUP = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const value = toNumber(args[0]);
  const digits = args.length > 1 ? Math.trunc(toNumber(args[1])) : 0;
  const factor = 10 ** digits;
  const scaled = value * factor;
  const rounded = scaled >= 0 ? Math.ceil(scaled) : Math.floor(scaled);
  return rounded / factor;
};

/** ROUNDDOWN - Rounds a number down, toward zero. */
const ROUNDDOWN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const value = toNumber(args[0]);
  const digits = args.length > 1 ? Math.trunc(toNumber(args[1])) : 0;
  const factor = 10 ** digits;
  const scaled = value * factor;
  const rounded = scaled >= 0 ? Math.floor(scaled) : Math.ceil(scaled);
  return rounded / factor;
};

/** CEILING - Rounds a number up to the nearest multiple of significance. */
const CEILING = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const value = toNumber(args[0]);
  const significance = args.length > 1 ? toNumber(args[1]) : 1;
  if (significance === 0) return divByZero();
  return Math.ceil(value / significance) * significance;
};

/** FLOOR - Rounds a number down to the nearest multiple of significance. */
const FLOOR = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const value = toNumber(args[0]);
  const significance = args.length > 1 ? toNumber(args[1]) : 1;
  if (significance === 0) return divByZero();
  return Math.floor(value / significance) * significance;
};

/** EVEN - Rounds a number up to the nearest even integer. */
const EVEN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = Math.ceil(Math.abs(toNumber(args[0])));
  return n % 2 === 0 ? n : n + 1;
};

/** ODD - Rounds a number up to the nearest odd integer. */
const ODD = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = Math.ceil(Math.abs(toNumber(args[0])));
  return n % 2 === 1 ? n : n + 1;
};

/** GCD - Returns the greatest common divisor of two or more integers. */
const GCD = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = flattenArgs(args).map(v => Math.abs(Math.trunc(toNumber(v))));
  if (numbers.length === 0) return 1;
  if (numbers.some(n => n === 0)) return 0;
  
  function gcd(a, b) {
    while (b !== 0) {
      const t = b;
      b = a % b;
      a = t;
    }
    return a;
  }
  
  return numbers.reduce(gcd);
};

/** LCM - Returns the least common multiple of two or more integers. */
const LCM = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = flattenArgs(args).map(v => Math.abs(Math.trunc(toNumber(v))));
  if (numbers.length === 0) return 1;
  if (numbers.some(n => n === 0)) return 0;
  
  function gcd(a, b) {
    while (b !== 0) {
      const t = b;
      b = a % b;
      a = t;
    }
    return a;
  }
  
  function lcm(a, b) {
    return (a * b) / gcd(a, b);
  }
  
  return numbers.reduce(lcm);
};

/** PRODUCT - Multiplies all the numbers given as arguments. */
const PRODUCT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = flattenArgs(args).filter(v => isNumberValue(v));
  if (numbers.length === 0) return 0;
  return numbers.reduce((prod, v) => prod * v, 1);
};

/** SUMPRODUCT - Returns the sum of the products of corresponding ranges or arrays. */
const SUMPRODUCT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  
  // Convert all args to flat arrays
  const arrays = args.map(arg => flattenArgs([arg]).map(v => toNumber(v)));
  
  // Find the minimum length
  const minLength = Math.min(...arrays.map(a => a.length));
  if (minLength === 0) return 0;
  
  let sum = 0;
  for (let i = 0; i < minLength; i++) {
    let product = 1;
    for (const arr of arrays) {
      product *= arr[i];
    }
    sum += product;
  }
  return sum;
};

/** SUMSQ - Returns the sum of the squares of the arguments. */
const SUMSQ = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = flattenArgs(args).filter(v => isNumberValue(v));
  return numbers.reduce((sum, v) => sum + v * v, 0);
};

/** SQRTPI - Returns the square root of (number * pi). */
const SQRTPI = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = toNumber(args[0]);
  if (n < 0) return valueError();
  return Math.sqrt(n * Math.PI);
};

/** DEGREES - Converts radians to degrees. */
const DEGREES = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return toNumber(args[0]) * (180 / Math.PI);
};

/** RADIANS - Converts degrees to radians. */
const RADIANS = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return toNumber(args[0]) * (Math.PI / 180);
};

/** PI - Returns the value of pi. */
const PI = (_args, _context) => {
  return Math.PI;
};

/** EXP - Returns e raised to the power of a given number. */
const EXP = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return Math.exp(toNumber(args[0]));
};

/** LN - Returns the natural logarithm of a number. */
const LN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = toNumber(args[0]);
  if (n <= 0) return valueError();
  return Math.log(n);
};

/** LOG - Returns the logarithm of a number to a specified base. */
const LOG = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = toNumber(args[0]);
  const base = args.length > 1 ? toNumber(args[1]) : 10;
  if (n <= 0 || base <= 0 || base === 1) return valueError();
  return Math.log(n) / Math.log(base);
};

/** LOG10 - Returns the base-10 logarithm of a number. */
const LOG10 = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = toNumber(args[0]);
  if (n <= 0) return valueError();
  return Math.log10(n);
};

/** FACT - Returns the factorial of a number. */
const FACT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = Math.trunc(toNumber(args[0]));
  if (n < 0) return valueError();
  if (n > 170) return valueError(); // Beyond this, result is Infinity
  let result = 1;
  for (let i = 2; i <= n; i++) {
    result *= i;
  }
  return result;
};

/** COMBIN - Returns the number of combinations for a given number of items. */
const COMBIN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = Math.trunc(toNumber(args[0]));
  const k = Math.trunc(toNumber(args[1]));
  if (n < 0 || k < 0 || k > n) return valueError();
  if (k === 0 || k === n) return 1;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i++) {
    result = result * (n - kk + i) / i;
  }
  return Math.round(result);
};

/** PERMUT - Returns the number of permutations for a given number of items. */
const PERMUT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const n = Math.trunc(toNumber(args[0]));
  const k = Math.trunc(toNumber(args[1]));
  if (n < 0 || k < 0 || k > n) return valueError();
  let result = 1;
  for (let i = 0; i < k; i++) {
    result *= (n - i);
  }
  return result;
};

/** RAND - Returns a random number between 0 and 1. */
const RAND = (_args, _context) => {
  return Math.random();
};

/** RANDBETWEEN - Returns a random integer between the numbers you specify. */
const RANDBETWEEN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const bottom = Math.trunc(toNumber(args[0]));
  const top = Math.trunc(toNumber(args[1]));
  if (bottom > top) return valueError();
  return bottom + Math.floor(Math.random() * (top - bottom + 1));
};

// ============================================================================
// Register all extended math functions
// ============================================================================

/** Register all extended math functions with the given registry. */
export function registerMathFunctions(registry) {
  // Truncation and rounding
  registry.register('TRUNC', TRUNC);
  registry.register('INT', INT);
  registry.register('SIGN', SIGN);
  registry.register('ROUNDUP', ROUNDUP);
  registry.register('ROUNDDOWN', ROUNDDOWN);
  registry.register('CEILING', CEILING);
  registry.register('FLOOR', FLOOR);
  registry.register('EVEN', EVEN);
  registry.register('ODD', ODD);
  
  // Number theory
  registry.register('GCD', GCD);
  registry.register('LCM', LCM);
  
  // Products and sums
  registry.register('PRODUCT', PRODUCT);
  registry.register('SUMPRODUCT', SUMPRODUCT);
  registry.register('SUMSQ', SUMSQ);
  
  // Square root and pi
  registry.register('SQRTPI', SQRTPI);
  
  // Angle conversion
  registry.register('DEGREES', DEGREES);
  registry.register('RADIANS', RADIANS);
  registry.register('PI', PI);
  
  // Exponential and logarithmic
  registry.register('EXP', EXP);
  registry.register('LN', LN);
  registry.register('LOG', LOG);
  registry.register('LOG10', LOG10);
  
  // Factorial and combinatorics
  registry.register('FACT', FACT);
  registry.register('COMBIN', COMBIN);
  registry.register('PERMUT', PERMUT);
  
  // Random numbers
  registry.register('RAND', RAND);
  registry.register('RANDBETWEEN', RANDBETWEEN);
}

export default registerMathFunctions;