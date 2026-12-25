/**
 * Error creators for spreadsheet functions (US0024).
 * Returns CellError objects that match the CellError constants in src/grid/types.ts.
 */

import type { CellErrorValue } from '../grid/types.ts';

/** Create a #DIV/0! error (division by zero). */
export function divByZero(): CellErrorValue {
  return '#DIV/0!';
}

/** Create a #REF! error (invalid reference). */
export function refError(): CellErrorValue {
  return '#REF!';
}

/** Create a #NAME? error (unrecognized function/name). */
export function nameError(): CellErrorValue {
  return '#NAME?';
}

/** Create a #VALUE! error (wrong type of argument). */
export function valueError(): CellErrorValue {
  return '#VALUE!';
}

/** Create a #N/A error (value not available). */
export function naError(): CellErrorValue {
  return '#N/A';
}

/** Create a #CYCLE! error (circular reference). */
export function cycleError(): CellErrorValue {
  return '#CYCLE!';
}

/** Check if a value is any error type. */
export function isError(value: unknown): value is CellErrorValue {
  if (typeof value !== 'string') return false;
  // Only known error types, not format codes like '#,##0.00'
  return value === '#DIV/0!' || value === '#REF!' || value === '#NAME?' || value === '#VALUE!' || value === '#N/A' || value === '#CYCLE!';
}

/** Check if a value is a specific error type. */
export function isErrorType(value: unknown, errorType: CellErrorValue): boolean {
  return value === errorType;
}