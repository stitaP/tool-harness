/**
 * Formula error values for GridSight spreadsheet engine.
 * Provides error types, propagation, and helper functions.
 */

// Error type constants matching Excel/standard spreadsheet errors
export const ErrorType = {
  DIV_ZERO: '#DIV/0!',
  REF: '#REF!',
  NAME: '#NAME?',
  VALUE: '#VALUE!',
  NA: '#N/A',
  CYCLE: '#CYCLE!',
  SPILL: '#SPILL!',
};

/**
 * ErrorValue class representing a spreadsheet error with type, message, and display string.
 */
export class ErrorValue {
  #type;
  #message;

  /**
   * @param {string} type - Error type from ErrorType
   * @param {string} [message] - Optional custom message
   */
  constructor(type, message) {
    this.#type = type;
    this.#message = message ?? this.defaultMessage(type);
  }

  get type() {
    return this.#type;
  }

  get message() {
    return this.#message;
  }

  /** Display string (e.g., "#DIV/0!") */
  toString() {
    return this.#type;
  }

  /** JSON serialization returns the display string */
  toJSON() {
    return this.#type;
  }

  /** Check if this error equals another error type or ErrorValue */
  equals(other) {
    if (other instanceof ErrorValue) {
      return this.#type === other.#type;
    }
    return this.#type === other;
  }

  /** Default messages for each error type */
  defaultMessage(type) {
    switch (type) {
      case ErrorType.DIV_ZERO:
        return 'Division by zero';
      case ErrorType.REF:
        return 'Invalid cell reference';
      case ErrorType.NAME:
        return 'Unrecognized name or function';
      case ErrorType.VALUE:
        return 'Wrong type of argument';
      case ErrorType.NA:
        return 'Value not available';
      case ErrorType.CYCLE:
        return 'Circular reference';
      case ErrorType.SPILL:
        return 'Spill range blocked';
      default:
        return 'Unknown error';
    }
  }
}

/** Create a #DIV/0! error (division by zero) */
export function divZero(message) {
  return new ErrorValue(ErrorType.DIV_ZERO, message);
}

/** Create a #REF! error (invalid reference) */
export function refError(message) {
  return new ErrorValue(ErrorType.REF, message);
}

/** Create a #NAME? error (unrecognized function/name) */
export function nameError(message) {
  return new ErrorValue(ErrorType.NAME, message);
}

/** Create a #VALUE! error (wrong type of argument) */
export function valueError(message) {
  return new ErrorValue(ErrorType.VALUE, message);
}

/** Create a #N/A error (value not available) */
export function naError(message) {
  return new ErrorValue(ErrorType.NA, message);
}

/** Create a #CYCLE! error (circular reference) */
export function cycleError(message) {
  return new ErrorValue(ErrorType.CYCLE, message);
}

/** Create a #SPILL! error (spill range blocked) */
export function spillError(message) {
  return new ErrorValue(ErrorType.SPILL, message);
}

/** Check if a value is any error type (ErrorValue or error string) */
export function isError(value) {
  if (value instanceof ErrorValue) return true;
  if (typeof value === 'string' && value.startsWith('#')) return true;
  return false;
}

/** Check if a value is a specific error type */
export function isErrorType(value, errorType) {
  if (value instanceof ErrorValue) return value.equals(errorType);
  return value === errorType;
}

/** Get the error type from an error value (for ERROR.TYPE function) */
export function getErrorType(value) {
  if (value instanceof ErrorValue) {
    return errorTypeToNumber(value.type);
  }
  if (typeof value === 'string' && value.startsWith('#')) {
    return errorTypeToNumber(value);
  }
  return 0; // Not an error
}

/** Map error type to ERROR.TYPE numeric codes (Excel-compatible) */
function errorTypeToNumber(type) {
  switch (type) {
    case ErrorType.DIV_ZERO: return 2;  // #DIV/0!
    case ErrorType.REF: return 4;       // #REF!
    case ErrorType.NAME: return 5;      // #NAME?
    case ErrorType.VALUE: return 3;     // #VALUE!
    case ErrorType.NA: return 7;        // #N/A
    case ErrorType.CYCLE: return 1;     // #CYCLE! (non-standard)
    case ErrorType.SPILL: return 8;     // #SPILL! (non-standard)
    default: return 0;
  }
}

/** Propagate error: if any argument is an error, return the first error found */
export function propagateError(args) {
  for (const arg of args) {
    if (isError(arg)) {
      return arg instanceof ErrorValue ? arg : arg;
    }
    // Check nested arrays
    if (Array.isArray(arg)) {
      const nested = propagateError(arg);
      if (nested) return nested;
    }
  }
  return null;
}

/** ISERROR function - returns TRUE if value is any error */
export function isErrorFn(args) {
  return isError(args[0]);
}

/** ISERR function - returns TRUE if value is any error except #N/A */
export function isErrFn(args) {
  const value = args[0];
  if (!isError(value)) return false;
  if (value instanceof ErrorValue) return !value.equals(ErrorType.NA);
  return value !== ErrorType.NA;
}

/** ISNA function - returns TRUE if value is #N/A */
export function isNaFn(args) {
  const value = args[0];
  if (value instanceof ErrorValue) return value.equals(ErrorType.NA);
  return value === ErrorType.NA;
}

/** ERROR.TYPE function - returns number code for error type, #N/A if not an error */
export function errorTypeFn(args) {
  const value = args[0];
  if (!isError(value)) return ErrorType.NA;
  return getErrorType(value);
}

/** NA function - returns #N/A error */
export function naFn() {
  return naError();
}

export default {
  ErrorType,
  ErrorValue,
  divZero,
  refError,
  nameError,
  valueError,
  naError,
  cycleError,
  spillError,
  isError,
  isErrorType,
  getErrorType,
  propagateError,
  isErrorFn,
  isErrFn,
  isNaFn,
  errorTypeFn,
  naFn,
};