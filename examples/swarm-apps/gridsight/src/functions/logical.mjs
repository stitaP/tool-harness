/**
 * Extended logical functions for GridSight spreadsheet engine (US00212).
 *
 * Implements: SWITCH, XOR, IFNA, TRUE, FALSE, ISLOGICAL, ISNONTEXT, ISTEXT
 *
 * Note: IF, IFS, AND, OR, NOT, IFERROR are already in core.ts (US0024).
 */

import { valueError, naError, isError } from './errors.ts';

/** Helper: check if a value is truthy (Excel-like: non-zero number or TRUE). */
function isTruthy(value) {
  return value === true || (typeof value === 'number' && value !== 0);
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

/** SWITCH - Matches an expression against a list of values and returns the corresponding result. */
const SWITCH = (args, _context) => {
  const error = findError(args);
  if (error) return error;
  if (args.length < 3) return naError();
  const expression = args[0];
  // Pairs of (value, result) follow; optional default as the last odd argument
  for (let i = 1; i + 1 < args.length; i += 2) {
    if (args[i] === expression) return args[i + 1];
  }
  // If there's a trailing unmatched argument, it is the default
  if (args.length % 2 === 0) {
    return args[args.length - 1];
  }
  return naError();
};

/** XOR - Returns TRUE if an odd number of arguments are TRUE (exclusive or). */
const XOR = (args, _context) => {
  let count = 0;
  for (const arg of flattenArgs(args)) {
    if (isError(arg)) return arg;
    if (isTruthy(arg)) count++;
  }
  return count % 2 === 1;
};

/** IFNA - Returns the alternative value if the first argument is #N/A. */
const IFNA = (args, _context) => {
  const value = args[0];
  if (value === '#N/A') {
    return args.length > 1 ? args[1] : '';
  }
  return value;
};

/** TRUE - Returns the logical value TRUE. */
const TRUE = (_args, _context) => true;

/** FALSE - Returns the logical value FALSE. */
const FALSE = (_args, _context) => false;

/** ISLOGICAL - Returns TRUE if the value is a logical (boolean) value. */
const ISLOGICAL = (args, _context) => typeof args[0] === 'boolean';

/** ISTEXT - Returns TRUE if the value is text. */
const ISTEXT = (args, _context) => typeof args[0] === 'string' && !isError(args[0]);

/** ISNONTEXT - Returns TRUE if the value is not text. */
const ISNONTEXT = (args, _context) => !ISTEXT(args, _context);

/** Register all extended logical functions with the given registry. */
export function registerLogicalFunctions(registry) {
  registry.register('SWITCH', SWITCH);
  registry.register('XOR', XOR);
  registry.register('IFNA', IFNA);
  registry.register('TRUE', TRUE);
  registry.register('FALSE', FALSE);
  registry.register('ISLOGICAL', ISLOGICAL);
  registry.register('ISTEXT', ISTEXT);
  registry.register('ISNONTEXT', ISNONTEXT);
}

export default registerLogicalFunctions;
