/**
 * Text functions for GridSight spreadsheet engine (US00212).
 *
 * Implements: CONCAT, TEXTJOIN, LEFT, RIGHT, MID, LEN, TRIM, UPPER, LOWER,
 * CONCATENATE, FIND, SEARCH, REPLACE, SUBSTITUTE, REPT, EXACT, VALUE, TEXT
 */

import { valueError, isError } from './errors.ts';

/** Helper: convert a value to its string representation. */
function toText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Helper: flatten array arguments (ranges come as arrays). */
function flattenArgs(args) {
  return args.flatMap((arg) => (Array.isArray(arg) ? arg : [arg]));
}

/** Helper: convert value to number (Excel-like behavior). */
function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined || value === '') return 0;
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Check if any argument is an error (for error propagation). */
function findError(args) {
  for (const arg of flattenArgs(args)) {
    if (isError(arg)) return arg;
  }
  return undefined;
}

/** CONCAT - Joins several text items into one text item. */
const CONCAT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return flattenArgs(args).map(toText).join('');
};

/** CONCATENATE - Alias of CONCAT (legacy). */
const CONCATENATE = CONCAT;

/** TEXTJOIN - Combines text with a delimiter. TEXTJOIN(delimiter, ignore_empty, text1, ...). */
const TEXTJOIN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  if (args.length < 3) return valueError();
  const delimiter = toText(args[0]);
  const ignoreEmpty = args[1] === true || (typeof args[1] === 'number' && args[1] !== 0);
  const parts = flattenArgs(args.slice(2)).map(toText);
  return parts.filter((p) => !(ignoreEmpty && p === '')).join(delimiter);
};

/** LEFT - Returns the leftmost characters from a text value. */
const LEFT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const text = toText(args[0]);
  const count = args.length > 1 ? Math.trunc(toNumber(args[1])) : 1;
  if (count < 0) return valueError();
  return text.slice(0, count);
};

/** RIGHT - Returns the rightmost characters from a text value. */
const RIGHT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const text = toText(args[0]);
  const count = args.length > 1 ? Math.trunc(toNumber(args[1])) : 1;
  if (count < 0) return valueError();
  return text.slice(-count);
};

/** MID - Returns characters from the middle of a text string. */
const MID = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const text = toText(args[0]);
  const start = Math.trunc(toNumber(args[1]));
  const count = Math.trunc(toNumber(args[2]));
  if (start < 1 || count < 0) return valueError();
  return text.slice(start - 1, start - 1 + count);
};

/** LEN - Returns the number of characters in a text string. */
const LEN = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return toText(args[0]).length;
};

/** TRIM - Removes extra spaces from text (leading/trailing and collapses inner runs). */
const TRIM = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return toText(args[0]).replace(/\s+/g, ' ').trim();
};

/** UPPER - Converts text to uppercase. */
const UPPER = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return toText(args[0]).toUpperCase();
};

/** LOWER - Converts text to lowercase. */
const LOWER = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return toText(args[0]).toLowerCase();
};

/** FIND - Finds one text string within another (case-sensitive). Returns 1-based position. */
const FIND = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const findText = toText(args[0]);
  const withinText = toText(args[1]);
  const start = args.length > 2 ? Math.trunc(toNumber(args[2])) : 1;
  if (start < 1) return valueError();
  const idx = withinText.indexOf(findText, start - 1);
  return idx === -1 ? valueError() : idx + 1;
};

/** SEARCH - Finds one text string within another (case-insensitive). Returns 1-based position. */
const SEARCH = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const findText = toText(args[0]).toLowerCase();
  const withinText = toText(args[1]).toLowerCase();
  const start = args.length > 2 ? Math.trunc(toNumber(args[2])) : 1;
  if (start < 1) return valueError();
  const idx = withinText.indexOf(findText, start - 1);
  return idx === -1 ? valueError() : idx + 1;
};

/** REPLACE - Replaces part of a text string with a different text string. */
const REPLACE = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const oldText = toText(args[0]);
  const start = Math.trunc(toNumber(args[1]));
  const count = Math.trunc(toNumber(args[2]));
  const newText = toText(args[3]);
  if (start < 1 || count < 0) return valueError();
  return oldText.slice(0, start - 1) + newText + oldText.slice(start - 1 + count);
};

/** SUBSTITUTE - Substitutes new text for old text in a text string. */
const SUBSTITUTE = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const text = toText(args[0]);
  const oldText = toText(args[1]);
  const newText = toText(args[2]);
  if (oldText === '') return text;
  const instance = args.length > 3 ? Math.trunc(toNumber(args[3])) : 0;
  if (instance <= 0) return text.split(oldText).join(newText);
  // Replace only the nth occurrence
  let idx = -1;
  let from = 0;
  for (let i = 0; i < instance; i++) {
    idx = text.indexOf(oldText, from);
    if (idx === -1) return text;
    from = idx + oldText.length;
  }
  return text.slice(0, idx) + newText + text.slice(idx + oldText.length);
};

/** REPT - Repeats text a given number of times. */
const REPT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const text = toText(args[0]);
  const count = Math.trunc(toNumber(args[1]));
  if (count < 0) return valueError();
  return text.repeat(count);
};

/** EXACT - Checks whether two text strings are identical (case-sensitive). */
const EXACT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  return toText(args[0]) === toText(args[1]);
};

/** VALUE - Converts a text string that represents a number to a number. */
const VALUE = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const raw = args[0];
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'boolean') return raw ? 1 : 0;
  const n = Number(toText(raw).trim());
  return Number.isFinite(n) && toText(raw).trim() !== '' ? n : valueError();
};

/** TEXT - Formats a number as text (basic formats: General, 0, 0.00, 0%). */
const TEXT = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  const value = toNumber(args[0]);
  const format = toText(args[1] ?? 'General');
  if (format === 'General') return String(value);
  if (format.endsWith('%')) {
    const decimals = countDecimals(format.slice(0, -1));
    return (value * 100).toFixed(decimals) + '%';
  }
  const decimals = countDecimals(format);
  return value.toFixed(decimals);
};

/** Count decimal places in a number format like "0.00". */
function countDecimals(format) {
  const dot = format.indexOf('.');
  if (dot === -1) return 0;
  let count = 0;
  for (let i = dot + 1; i < format.length && (format[i] === '0' || format[i] === '#'); i++) count++;
  return count;
}

/** Register all text functions with the given registry. */
export function registerTextFunctions(registry) {
  registry.register('CONCAT', CONCAT);
  registry.register('CONCATENATE', CONCATENATE);
  registry.register('TEXTJOIN', TEXTJOIN);
  registry.register('LEFT', LEFT);
  registry.register('RIGHT', RIGHT);
  registry.register('MID', MID);
  registry.register('LEN', LEN);
  registry.register('TRIM', TRIM);
  registry.register('UPPER', UPPER);
  registry.register('LOWER', LOWER);
  registry.register('FIND', FIND);
  registry.register('SEARCH', SEARCH);
  registry.register('REPLACE', REPLACE);
  registry.register('SUBSTITUTE', SUBSTITUTE);
  registry.register('REPT', REPT);
  registry.register('EXACT', EXACT);
  registry.register('VALUE', VALUE);
  registry.register('TEXT', TEXT);
}

export default registerTextFunctions;
