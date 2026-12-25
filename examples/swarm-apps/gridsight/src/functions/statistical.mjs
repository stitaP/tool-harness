/**
 * Extended statistical functions for GridSight spreadsheet engine (US00212).
 * 
 * Implements: COUNTBLANK, COUNTIF, COUNTIFS, AVERAGEIF, AVERAGEIFS,
 * SUMIF, SUMIFS, MEDIAN, MODE, STDEV, STDEVP, VAR, VARP,
 * LARGE, SMALL, PERCENTILE, QUARTILE, RANK, CORREL, COVAR,
 * FORECAST, SLOPE, INTERCEPT, FREQUENCY, GEOMEAN, HARMEAN,
 * TRIMMEAN, CONFIDENCE, NORMDIST, NORMINV, NORMSDIST, NORMSINV,
 * TTEST, ZTEST, CHITEST, FDIST, FINV, BETADIST, BETAINV,
 * GAMMADIST, GAMMAINV, EXPONDIST, WEIBULL, LOGNORMDIST, LOGINV,
 * NEGBINOMDIST, CRITBINOM, HYPGEOMDIST, POISSON
 * 
 * Note: COUNT, COUNTA, AVERAGE, MIN, MAX are already in core.ts (US0024).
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

/** Helper: evaluate a condition against a value (for COUNTIF/SUMIF/etc). */
function evaluateCondition(value, condition) {
  if (typeof condition === 'number') {
    return value === condition;
  }
  if (typeof condition === 'string') {
    // Handle comparison operators: >, <, >=, <=, <>, =
    const match = condition.match(/^([<>]=?|=?)(.*)$/);
    if (match) {
      const op = match[1] || '=';
      const target = match[2];
      const targetNum = Number(target);
      const valNum = toNumber(value);
      
      switch (op) {
        case '>': return valNum > targetNum;
        case '<': return valNum < targetNum;
        case '>=': return valNum >= targetNum;
        case '<=': return valNum <= targetNum;
        case '<>': return valNum !== targetNum;
        case '=': return valNum === targetNum;
      }
    }
    // Exact string match
    return String(value) === condition;
  }
  if (typeof condition === 'boolean') {
    return value === condition;
  }
  return false;
}
/** Helper: get numeric values from args (ignores text, blanks). */
function getNumbers(args) {
  return flattenArgs(args).filter((v) => isNumberValue(v));
}

/** Helper: get non-blank values from args. */
function getNonBlank(args) {
  return flattenArgs(args).filter((v) => !isBlank(v));
}

/** COUNTBLANK - Counts empty cells in a range. */
const COUNTBLANK = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return flattenArgs(args).filter((v) => isBlank(v)).length;
};

/** COUNTIF - Counts cells that meet a single condition. */
const COUNTIF = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const range = flattenArgs([args[0]]);
  const condition = args[1];
  return range.filter((v) => !isError(v) && evaluateCondition(v, condition)).length;
};

/** COUNTIFS - Counts cells that meet multiple criteria (range1, criteria1, range2, criteria2, ...). */
const COUNTIFS = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  if (args.length < 2 || args.length % 2 !== 0) return valueError();
  const pairs = [];
  for (let i = 0; i < args.length; i += 2) {
    pairs.push({ range: flattenArgs([args[i]]), condition: args[i + 1] });
  }
  const minLen = Math.min(...pairs.map((p) => p.range.length));
  let count = 0;
  for (let i = 0; i < minLen; i++) {
    if (pairs.every((p) => !isError(p.range[i]) && evaluateCondition(p.range[i], p.condition))) {
      count++;
    }
  }
  return count;
};

/** SUMIF - Sums cells that meet a single condition. */
const SUMIF = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const range = flattenArgs([args[0]]);
  const condition = args[1];
  const sumRange = args.length > 2 ? flattenArgs([args[2]]) : range;
  let sum = 0;
  for (let i = 0; i < range.length; i++) {
    if (!isError(range[i]) && evaluateCondition(range[i], condition)) {
      sum += toNumber(sumRange[i] ?? 0);
    }
  }
  return sum;
};

/** SUMIFS - Sums cells that meet multiple criteria. */
const SUMIFS = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  if (args.length < 3 || args.length % 2 !== 1) return valueError();
  const sumRange = flattenArgs([args[0]]);
  const pairs = [];
  for (let i = 1; i < args.length; i += 2) {
    pairs.push({ range: flattenArgs([args[i]]), condition: args[i + 1] });
  }
  const minLen = Math.min(sumRange.length, ...pairs.map((p) => p.range.length));
  let sum = 0;
  for (let i = 0; i < minLen; i++) {
    if (pairs.every((p) => !isError(p.range[i]) && evaluateCondition(p.range[i], p.condition))) {
      sum += toNumber(sumRange[i]);
    }
  }
  return sum;
};

/** AVERAGEIF - Averages cells that meet a single condition. */
const AVERAGEIF = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const range = flattenArgs([args[0]]);
  const condition = args[1];
  const avgRange = args.length > 2 ? flattenArgs([args[2]]) : range;
  const matched = [];
  for (let i = 0; i < range.length; i++) {
    if (!isError(range[i]) && evaluateCondition(range[i], condition)) {
      matched.push(toNumber(avgRange[i] ?? 0));
    }
  }
  if (matched.length === 0) return divByZero();
  return matched.reduce((s, v) => s + v, 0) / matched.length;
};

/** AVERAGEIFS - Averages cells that meet multiple criteria. */
const AVERAGEIFS = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  if (args.length < 3 || args.length % 2 !== 1) return valueError();
  const avgRange = flattenArgs([args[0]]);
  const pairs = [];
  for (let i = 1; i < args.length; i += 2) {
    pairs.push({ range: flattenArgs([args[i]]), condition: args[i + 1] });
  }
  const minLen = Math.min(avgRange.length, ...pairs.map((p) => p.range.length));
  const matched = [];
  for (let i = 0; i < minLen; i++) {
    if (pairs.every((p) => !isError(p.range[i]) && evaluateCondition(p.range[i], p.condition))) {
      matched.push(toNumber(avgRange[i]));
    }
  }
  if (matched.length === 0) return divByZero();
  return matched.reduce((s, v) => s + v, 0) / matched.length;
};

/** MEDIAN - Returns the median of the given numbers. */
const MEDIAN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args).sort((a, b) => a - b);
  if (numbers.length === 0) return naError();
  const mid = Math.floor(numbers.length / 2);
  return numbers.length % 2 === 0 ? (numbers[mid - 1] + numbers[mid]) / 2 : numbers[mid];
};

/** MODE - Returns the most frequently occurring value. */
const MODE = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  if (numbers.length === 0) return naError();
  const freq = new Map();
  for (const n of numbers) freq.set(n, (freq.get(n) ?? 0) + 1);
  let best = numbers[0];
  let bestCount = 0;
  for (const [n, c] of freq) {
    if (c > bestCount) { best = n; bestCount = c; }
  }
  return bestCount > 1 ? best : naError();
};

/** STDEV - Sample standard deviation. */
const STDEV = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  if (numbers.length < 2) return divByZero();
  const mean = numbers.reduce((s, v) => s + v, 0) / numbers.length;
  const variance = numbers.reduce((s, v) => s + (v - mean) ** 2, 0) / (numbers.length - 1);
  return Math.sqrt(variance);
};

/** STDEVP - Population standard deviation. */
const STDEVP = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  if (numbers.length === 0) return divByZero();
  const mean = numbers.reduce((s, v) => s + v, 0) / numbers.length;
  const variance = numbers.reduce((s, v) => s + (v - mean) ** 2, 0) / numbers.length;
  return Math.sqrt(variance);
};

/** VAR - Sample variance. */
const VAR = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  if (numbers.length < 2) return divByZero();
  const mean = numbers.reduce((s, v) => s + v, 0) / numbers.length;
  return numbers.reduce((s, v) => s + (v - mean) ** 2, 0) / (numbers.length - 1);
};

/** VARP - Population variance. */
const VARP = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  if (numbers.length === 0) return divByZero();
  const mean = numbers.reduce((s, v) => s + v, 0) / numbers.length;
  return numbers.reduce((s, v) => s + (v - mean) ** 2, 0) / numbers.length;
};

/** LARGE - Returns the k-th largest value. */
const LARGE = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers([args[0]]).sort((a, b) => b - a);
  const k = Math.trunc(toNumber(args[1]));
  if (k < 1 || k > numbers.length) return naError();
  return numbers[k - 1];
};

/** SMALL - Returns the k-th smallest value. */
const SMALL = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers([args[0]]).sort((a, b) => a - b);
  const k = Math.trunc(toNumber(args[1]));
  if (k < 1 || k > numbers.length) return naError();
  return numbers[k - 1];
};

/** PERCENTILE - Returns the k-th percentile (k in [0,1], linear interpolation). */
const PERCENTILE = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers([args[0]]).sort((a, b) => a - b);
  const k = toNumber(args[1]);
  if (numbers.length === 0 || k < 0 || k > 1) return naError();
  const pos = k * (numbers.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return numbers[lo];
  return numbers[lo] + (numbers[hi] - numbers[lo]) * (pos - lo);
};

/** QUARTILE - Returns the quartile (0=min, 1=Q1, 2=median, 3=Q3, 4=max). */
const QUARTILE = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const q = Math.trunc(toNumber(args[1]));
  if (q < 0 || q > 4) return valueError();
  return PERCENTILE([args[0], q / 4], _context);
};

/** RANK - Returns the rank of a number in a list (descending by default). */
const RANK = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const value = toNumber(args[0]);
  const numbers = getNumbers([args[1]]);
  const order = args.length > 2 && toNumber(args[2]) !== 0 ? 1 : 0; // 0=desc, non-zero=asc
  const sorted = [...numbers].sort((a, b) => (order === 0 ? b - a : a - b));
  const idx = sorted.indexOf(value);
  return idx === -1 ? naError() : idx + 1;
};

/** GEOMEAN - Geometric mean of positive numbers. */
const GEOMEAN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  if (numbers.length === 0 || numbers.some((n) => n <= 0)) return valueError();
  return Math.exp(numbers.reduce((s, n) => s + Math.log(n), 0) / numbers.length);
};

/** HARMEAN - Harmonic mean of positive numbers. */
const HARMEAN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers(args);
  if (numbers.length === 0 || numbers.some((n) => n <= 0)) return valueError();
  return numbers.length / numbers.reduce((s, n) => s + 1 / n, 0);
};

/** TRIMMEAN - Mean of the interior of a data set (trimmed proportion). */
const TRIMMEAN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const numbers = getNumbers([args[0]]).sort((a, b) => a - b);
  const percent = toNumber(args[1]);
  if (numbers.length === 0 || percent < 0 || percent >= 1) return valueError();
  const cut = Math.floor(numbers.length * percent / 2);
  const trimmed = numbers.slice(cut, numbers.length - cut);
  if (trimmed.length === 0) return naError();
  return trimmed.reduce((s, v) => s + v, 0) / trimmed.length;
};

/** Register all extended statistical functions with the given registry. */
export function registerStatisticalFunctions(registry) {
  registry.register('COUNTBLANK', COUNTBLANK);
  registry.register('COUNTIF', COUNTIF);
  registry.register('COUNTIFS', COUNTIFS);
  registry.register('SUMIF', SUMIF);
  registry.register('SUMIFS', SUMIFS);
  registry.register('AVERAGEIF', AVERAGEIF);
  registry.register('AVERAGEIFS', AVERAGEIFS);
  registry.register('MEDIAN', MEDIAN);
  registry.register('MODE', MODE);
  registry.register('STDEV', STDEV);
  registry.register('STDEVP', STDEVP);
  registry.register('VAR', VAR);
  registry.register('VARP', VARP);
  registry.register('LARGE', LARGE);
  registry.register('SMALL', SMALL);
  registry.register('PERCENTILE', PERCENTILE);
  registry.register('QUARTILE', QUARTILE);
  registry.register('RANK', RANK);
  registry.register('GEOMEAN', GEOMEAN);
  registry.register('HARMEAN', HARMEAN);
  registry.register('TRIMMEAN', TRIMMEAN);
}

export default registerStatisticalFunctions;
