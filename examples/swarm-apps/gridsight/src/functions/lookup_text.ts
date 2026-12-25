/**
 * Lookup and text function implementations (US0025).
 * Registers: VLOOKUP, HLOOKUP, XLOOKUP, INDEX, MATCH,
 * CONCAT, LEFT, RIGHT, MID, LEN, UPPER, LOWER, TRIM, TEXT
 */

import { FunctionRegistry, type FunctionImpl } from '../formula/function-registry.ts';
import type { EvalContext } from '../formula/evaluator.ts';
import type { CellValue } from '../grid/types.ts';
import { valueError, naError, refError, isError } from './errors.ts';
import { formatValue as formatValueUtil, formatNumber } from '../utils/format.ts';

/** Helper: convert value to number (Excel-like behavior). */
function toNumber(value: CellValue | undefined): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined || value === '') return 0;
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Helper: convert value to string. */
function toText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Helper: check if value is an error. */
function checkError(args: CellValue[]): CellValue | undefined {
  for (const arg of args) {
    if (isError(arg)) return arg;
  }
  return undefined;
}

/** Helper: flatten a 2D array or range into a 1D array. */
function flattenRange(value: CellValue | CellValue[] | CellValue[][] | undefined): CellValue[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return [value];
  if (value.length === 0) return [];
  if (Array.isArray(value[0])) {
    return (value as CellValue[][]).flat();
  }
  return value as CellValue[];
}

/** Helper: get 2D matrix from range. */
function toMatrix(value: CellValue | CellValue[] | CellValue[][] | undefined): CellValue[][] {
  if (value === undefined || value === null) return [[]];
  if (!Array.isArray(value)) return [[value]];
  if (value.length === 0) return [[]];
  if (Array.isArray(value[0])) {
    return value as CellValue[][];
  }
  // Flat array - treat as single column
  return (value as CellValue[]).map(v => [v]);
}

/** Helper: check if matrix is empty (no rows or no columns). */
function isEmptyMatrix(matrix: CellValue[][]): boolean {
  return matrix.length === 0 || (matrix.length === 1 && matrix[0].length === 0);
}

/** Helper: compare two values for lookup (Excel-like). */
function compareLookup(a: CellValue, b: CellValue): number {
  // Both numbers
  if (typeof a === 'number' && typeof b === 'number') {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }
  // Both strings
  if (typeof a === 'string' && typeof b === 'string') {
    return a.localeCompare(b);
  }
  // Number vs string - convert string to number if possible
  if (typeof a === 'number' && typeof b === 'string') {
    const bNum = Number(b);
    if (!isNaN(bNum)) {
      if (a < bNum) return -1;
      if (a > bNum) return 1;
      return 0;
    }
    return String(a).localeCompare(b);
  }
  if (typeof a === 'string' && typeof b === 'number') {
    const aNum = Number(a);
    if (!isNaN(aNum)) {
      if (aNum < b) return -1;
      if (aNum > b) return 1;
      return 0;
    }
    return a.localeCompare(String(b));
  }
  // Dates
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() - b.getTime();
  }
  if (a instanceof Date && typeof b === 'number') {
    return a.getTime() - b;
  }
  if (typeof a === 'number' && b instanceof Date) {
    return a - b.getTime();
  }
  // Default string comparison
  return String(a).localeCompare(String(b));
}

/** Helper: check if two values match for exact lookup. */
function exactMatch(a: CellValue, b: CellValue): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'string' && typeof b === 'string') return a === b;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  // Number vs string numeric comparison
  if (typeof a === 'number' && typeof b === 'string') {
    const bNum = Number(b);
    return !isNaN(bNum) && a === bNum;
  }
  if (typeof a === 'string' && typeof b === 'number') {
    const aNum = Number(a);
    return !isNaN(aNum) && aNum === b;
  }
  return false;
}

// ============================================================================
// VLOOKUP
// ============================================================================
// VLOOKUP(lookup_value, table_array, col_index, [range_lookup])
// range_lookup: TRUE (default) = approximate match, FALSE = exact match

const VLOOKUP: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 3) return valueError();

  const lookupValue = args[0];
  const tableArray = toMatrix(args[1]);
  const colIndex = Math.trunc(toNumber(args[2]));
  const rangeLookup = args.length > 3 ? args[3] : true; // Default TRUE (approximate)

  if (colIndex < 1) return refError();
  if (isEmptyMatrix(tableArray)) return naError();
  if (colIndex > tableArray[0].length) return refError();

  const isExact = rangeLookup === false || rangeLookup === 0;

  if (isExact) {
    // Exact match - search first column
    for (const row of tableArray) {
      if (exactMatch(row[0], lookupValue)) {
        return row[colIndex - 1] ?? '';
      }
    }
    return naError();
  } else {
    // Approximate match - assumes first column is sorted ascending
    let result: CellValue = naError();
    for (const row of tableArray) {
      const cmp = compareLookup(row[0], lookupValue);
      if (cmp <= 0) {
        result = row[colIndex - 1] ?? '';
      } else {
        break;
      }
    }
    return result;
  }
};

// ============================================================================
// HLOOKUP
// ============================================================================
// HLOOKUP(lookup_value, table_array, row_index_num, [range_lookup])

const HLOOKUP: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 3) return valueError();

  const lookupValue = args[0];
  const tableArray = toMatrix(args[1]);
  const rowIndex = Math.trunc(toNumber(args[2]));
  const rangeLookup = args.length > 3 ? args[3] : true;

  if (rowIndex < 1) return refError();
  if (isEmptyMatrix(tableArray)) return naError();
  if (rowIndex > tableArray.length) return refError();

  const isExact = rangeLookup === false || rangeLookup === 0;
  const headerRow = tableArray[0];

  if (isExact) {
    // Exact match - search first row
    for (let c = 0; c < headerRow.length; c++) {
      if (exactMatch(headerRow[c], lookupValue)) {
        return tableArray[rowIndex - 1]?.[c] ?? '';
      }
    }
    return naError();
  } else {
    // Approximate match - assumes first row is sorted ascending
    let result: CellValue = naError();
    let resultCol = -1;
    for (let c = 0; c < headerRow.length; c++) {
      const cmp = compareLookup(headerRow[c], lookupValue);
      if (cmp <= 0) {
        result = tableArray[rowIndex - 1]?.[c] ?? '';
        resultCol = c;
      } else {
        break;
      }
    }
    return result;
  }
};

// ============================================================================
// XLOOKUP
// ============================================================================
// XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode])
// match_mode: 0 = exact (default), -1 = exact or next smaller, 1 = exact or next larger, 2 = wildcard
// search_mode: 1 = first-to-last (default), -1 = last-to-first, 2 = binary search ascending, -2 = binary search descending

const XLOOKUP: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 3) return valueError();

  const lookupValue = args[0];
  const lookupArray = flattenRange(args[1]);
  const returnArray = flattenRange(args[2]);
  const ifNotFound = args.length > 3 ? args[3] : naError();
  const matchMode = args.length > 4 ? Math.trunc(toNumber(args[4])) : 0;
  const searchMode = args.length > 5 ? Math.trunc(toNumber(args[5])) : 1;

  if (lookupArray.length !== returnArray.length) return valueError();
  if (lookupArray.length === 0) return ifNotFound;

  // Determine search direction
  const reverse = searchMode === -1;
  const indices = reverse 
    ? [...Array(lookupArray.length).keys()].reverse()
    : [...Array(lookupArray.length).keys()];

  // Binary search modes (2, -2) - assume sorted
  if (searchMode === 2 || searchMode === -2) {
    const ascending = searchMode === 2;
    let low = 0;
    let high = lookupArray.length - 1;
    let foundIndex = -1;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const cmp = compareLookup(lookupArray[mid], lookupValue);
      
      if (cmp === 0) {
        foundIndex = mid;
        // For exact match, we can return; for approximate, continue to find boundary
        if (matchMode === 0) break;
        // For next smaller/larger, continue searching
        if (matchMode === -1) low = mid + 1; // Next smaller - go right
        else if (matchMode === 1) high = mid - 1; // Next larger - go left
        else break;
      } else if (cmp < 0) {
        if (ascending) low = mid + 1;
        else high = mid - 1;
      } else {
        if (ascending) high = mid - 1;
        else low = mid + 1;
      }
    }

    if (foundIndex >= 0) {
      return returnArray[foundIndex];
    }

    // Handle approximate match modes for binary search
    if (matchMode === -1) { // Exact or next smaller
      const idx = ascending ? high : low;
      if (idx >= 0 && idx < lookupArray.length) {
        return returnArray[idx];
      }
    } else if (matchMode === 1) { // Exact or next larger
      const idx = ascending ? low : high;
      if (idx >= 0 && idx < lookupArray.length) {
        return returnArray[idx];
      }
    }
    return ifNotFound;
  }

  // Linear search modes (1, -1)
  // For match_mode -1 and 1, we need to track the best candidate throughout the loop
  let bestIdx = -1;
  
  for (const i of indices) {
    const cmp = compareLookup(lookupArray[i], lookupValue);
    
    if (matchMode === 0) { // Exact match
      if (cmp === 0) return returnArray[i];
    } else if (matchMode === -1) { // Exact or next smaller
      if (cmp === 0) return returnArray[i];
      if (cmp < 0) {
        // This is a candidate for next smaller (value < lookup_value)
        // Keep track of the largest such value (closest to lookup_value from below)
        if (bestIdx === -1 || compareLookup(lookupArray[i], lookupArray[bestIdx]) > 0) {
          bestIdx = i;
        }
      }
    } else if (matchMode === 1) { // Exact or next larger
      if (cmp === 0) return returnArray[i];
      if (cmp > 0) {
        // This is a candidate for next larger (value > lookup_value)
        // Keep track of the smallest such value (closest to lookup_value from above)
        if (bestIdx === -1 || compareLookup(lookupArray[i], lookupArray[bestIdx]) < 0) {
          bestIdx = i;
        }
      }
    } else if (matchMode === 2) { // Wildcard match
      const pattern = String(lookupValue)
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.');
      const regex = new RegExp('^' + pattern + '$', 'i');
      if (regex.test(String(lookupArray[i]))) {
        return returnArray[i];
      }
    }
  }
  
  // For match_mode -1 and 1, return best candidate if found
  if ((matchMode === -1 || matchMode === 1) && bestIdx >= 0) {
    return returnArray[bestIdx];
  }
  
  return ifNotFound;
};

// ============================================================================
// INDEX
// ============================================================================
// INDEX(array, row_num, [column_num])

const INDEX: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 2) return valueError();

  const array = toMatrix(args[0]);
  const rowNum = Math.trunc(toNumber(args[1]));
  const colNum = args.length > 2 ? Math.trunc(toNumber(args[2])) : 1;

  if (rowNum < 1 || rowNum > array.length) return refError();
  if (colNum < 1 || colNum > array[0].length) return refError();

  return array[rowNum - 1][colNum - 1];
};

// ============================================================================
// MATCH
// ============================================================================
// MATCH(lookup_value, lookup_array, [match_type])
// match_type: 1 = less than (ascending, default), 0 = exact, -1 = greater than (descending)

const MATCH: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 2) return valueError();

  const lookupValue = args[0];
  const lookupArray = flattenRange(args[1]);
  const matchType = args.length > 2 ? Math.trunc(toNumber(args[2])) : 1;

  if (lookupArray.length === 0) return naError();

  if (matchType === 0) {
    // Exact match
    for (let i = 0; i < lookupArray.length; i++) {
      if (exactMatch(lookupArray[i], lookupValue)) {
        return i + 1; // 1-based index
      }
    }
    return naError();
  } else if (matchType === 1) {
    // Less than - assumes ascending order, finds largest value <= lookup_value
    let result = -1;
    for (let i = 0; i < lookupArray.length; i++) {
      const cmp = compareLookup(lookupArray[i], lookupValue);
      if (cmp <= 0) {
        result = i;
      } else {
        break;
      }
    }
    return result >= 0 ? result + 1 : naError();
  } else if (matchType === -1) {
    // Greater than - assumes descending order, finds smallest value >= lookup_value
    // In descending order [3,2,1], we want the first element >= lookup_value
    // e.g., lookup 2.5 -> 3 (index 0), lookup 2 -> 2 (index 1), lookup 0 -> 1 (index 2), lookup 5 -> #N/A
    let result = -1;
    for (let i = 0; i < lookupArray.length; i++) {
      const cmp = compareLookup(lookupArray[i], lookupValue);
      if (cmp >= 0) {
        result = i;
      } else {
        // Since array is descending, once we find a value < lookup_value, all subsequent will be smaller
        break;
      }
    }
    return result >= 0 ? result + 1 : naError();
  }
  return naError();
};

// ============================================================================
// CONCAT
// ============================================================================
// CONCAT(text1, [text2], ...) - concatenates multiple strings

const CONCAT: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  return args.map(arg => toText(arg)).join('');
};

// ============================================================================
// LEFT
// ============================================================================
// LEFT(text, [num_chars]) - returns leftmost characters

const LEFT: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 1) return valueError();
  const text = toText(args[0]);
  const numChars = args.length > 1 ? Math.trunc(toNumber(args[1])) : 1;

  if (numChars < 0) return valueError();
  if (numChars === 0) return '';
  if (numChars >= text.length) return text;
  return text.slice(0, numChars);
};

// ============================================================================
// RIGHT
// ============================================================================
// RIGHT(text, [num_chars]) - returns rightmost characters

const RIGHT: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 1) return valueError();
  const text = toText(args[0]);
  const numChars = args.length > 1 ? Math.trunc(toNumber(args[1])) : 1;

  if (numChars < 0) return valueError();
  if (numChars === 0) return '';
  if (numChars >= text.length) return text;
  return text.slice(-numChars);
};

// ============================================================================
// MID
// ============================================================================
// MID(text, start_num, num_chars) - returns substring from start position

const MID: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 3) return valueError();
  const text = toText(args[0]);
  const startNum = Math.trunc(toNumber(args[1]));
  const numChars = Math.trunc(toNumber(args[2]));

  if (startNum < 1) return valueError();
  if (numChars < 0) return valueError();
  if (numChars === 0) return '';
  
  // Excel uses 1-based indexing
  const startIdx = startNum - 1;
  if (startIdx >= text.length) return '';
  
  return text.slice(startIdx, startIdx + numChars);
};

// ============================================================================
// LEN
// ============================================================================
// LEN(text) - returns length of text

const LEN: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 1) return valueError();
  return toText(args[0]).length;
};

// ============================================================================
// UPPER
// ============================================================================
// UPPER(text) - converts to uppercase

const UPPER: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 1) return valueError();
  return toText(args[0]).toUpperCase();
};

// ============================================================================
// LOWER
// ============================================================================
// LOWER(text) - converts to lowercase

const LOWER: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 1) return valueError();
  return toText(args[0]).toLowerCase();
};

// ============================================================================
// TRIM
// ============================================================================
// TRIM(text) - removes extra spaces (leading, trailing, multiple internal)

const TRIM: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 1) return valueError();
  const text = toText(args[0]);
  // Excel TRIM: removes leading/trailing spaces and replaces multiple internal spaces with single space
  return text.trim().replace(/\s+/g, ' ');
};

// ============================================================================
// TEXT
// ============================================================================
// TEXT(value, format_text) - formats a number/date with format code

const TEXT: FunctionImpl = (args, _context) => {
  const error = checkError(args);
  if (error) return error;

  if (args.length < 2) return valueError();
  const value = args[0];
  const formatCode = toText(args[1]);

  return formatValueUtil(value, formatCode);
};

// ============================================================================
// Register all lookup and text functions
// ============================================================================

/** Register all lookup and text functions with the given registry. */
export function registerLookupTextFunctions(registry: FunctionRegistry): void {
  // Lookup functions
  registry.register('VLOOKUP', VLOOKUP);
  registry.register('HLOOKUP', HLOOKUP);
  registry.register('XLOOKUP', XLOOKUP);
  registry.register('INDEX', INDEX);
  registry.register('MATCH', MATCH);

  // Text functions
  registry.register('CONCAT', CONCAT);
  registry.register('LEFT', LEFT);
  registry.register('RIGHT', RIGHT);
  registry.register('MID', MID);
  registry.register('LEN', LEN);
  registry.register('UPPER', UPPER);
  registry.register('LOWER', LOWER);
  registry.register('TRIM', TRIM);
  registry.register('TEXT', TEXT);
}

export default registerLookupTextFunctions;