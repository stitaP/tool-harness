// GridSight formula parser and evaluator (US0097).
// Supports arithmetic (+ - * / ^), comparisons, parentheses, cell references
// (A1, $A$1, Sheet2!A1), ranges (A1:B9) and the functions SUM, AVERAGE, MIN,
// MAX and COUNT. Circular references evaluate to the #CYCLE! error.

import { createFullRegistry } from '../functions/registry.mjs';
import { registerLookupTextFunctions } from '../functions/lookup_text.ts';
import { registerDynamicFunctions } from '../functions/dynamic.ts';

export const CYCLE_ERROR = '#CYCLE!';
export const DIVIDE_ERROR = '#DIV/0!';

const FUNCTIONS = {
  SUM: (args) => args.flat().reduce((sum, v) => sum + toNumber(v), 0),
  AVERAGE: (args) => {
    const values = args.flat().filter((v) => typeof v === 'number');
    if (values.length === 0) return DIVIDE_ERROR;
    return values.reduce((sum, v) => sum + v, 0) / values.length;
  },
  MIN: (args) => {
    const values = args.flat().filter((v) => typeof v === 'number');
    return values.length ? Math.min(...values) : 0;
  },
  MAX: (args) => {
    const values = args.flat().filter((v) => typeof v === 'number');
    return values.length ? Math.max(...values) : 0;
  },
  COUNT: (args) => args.flat().filter((v) => typeof v === 'number').length,
};

/** Convert a column label (A, B, ... AA) to a 1-based column index. */
export function colToIndex(label) {
  let index = 0;
  for (const char of label.toUpperCase()) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return index;
}

/** Convert a 1-based column index to its label (1 -> A, 27 -> AA). */
export function indexToCol(index) {
  let label = '';
  let n = index;
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

const REF_RE = /^\$?([A-Za-z]+)\$?([0-9]+)$/;

/** Parse an A1-style reference into { row, col } (both 1-based). */
export function parseRef(ref) {
  const match = REF_RE.exec(String(ref).trim());
  if (!match) return null;
  return { row: Number(match[2]), col: colToIndex(match[1]) };
}

function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function isError(value) {
  return typeof value === 'string' && value.startsWith('#');
}

function tokenize(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (/\s/.test(char)) { i += 1; continue; }
    if (char === '"') {
      let j = i + 1;
      let text = '';
      while (j < source.length && source[j] !== '"') {
        if (source[j] === '\\' && j + 1 < source.length) {
          text += source[j + 1];
          j += 2;
        } else {
          text += source[j];
          j += 1;
        }
      }
      tokens.push({ type: 'string', value: text });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      let j = i;
      while (j < source.length && /[0-9.]/.test(source[j])) j += 1;
      tokens.push({ type: 'number', value: Number(source.slice(i, j)) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      let j = i;
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) j += 1;
      tokens.push({ type: 'ident', value: source.slice(i, j) });
      i = j;
      continue;
    }
    if (source.startsWith('<>', i) || source.startsWith('<=', i) || source.startsWith('>=', i)) {
      tokens.push({ type: 'op', value: source.slice(i, i + 2) });
      i += 2;
      continue;
    }
    if ('+-*/^()=<>,:!'.includes(char)) {
      tokens.push({ type: 'op', value: char });
      i += 1;
      continue;
    }
    throw new Error(`unexpected character in formula: ${char}`);
  }
  return tokens;
}

class Parser {
  constructor(tokens, resolve) {
    this.tokens = tokens;
    this.pos = 0;
    this.resolve = resolve;
  }

  peek() { return this.tokens[this.pos]; }

  next() { return this.tokens[this.pos++]; }

  expect(value) {
    const token = this.next();
    if (!token || token.value !== value) {
      throw new Error(`expected ${value} in formula`);
    }
    return token;
  }

  parse() {
    const value = this.parseComparison();
    if (this.pos !== this.tokens.length) throw new Error('unexpected trailing tokens in formula');
    return value;
  }

  parseComparison() {
    let left = this.parseAdditive();
    const token = this.peek();
    if (token && token.type === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(token.value)) {
      this.next();
      const right = this.parseAdditive();
      switch (token.value) {
        case '=': return left === right;
        case '<>': return left !== right;
        case '<': return left < right;
        case '>': return left > right;
        case '<=': return left <= right;
        default: return left >= right;
      }
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (true) {
      const token = this.peek();
      if (!token || token.type !== 'op' || (token.value !== '+' && token.value !== '-')) return left;
      this.next();
      const right = this.parseMultiplicative();
      if (isError(left)) return left;
      if (isError(right)) return right;
      left = token.value === '+' ? toNumber(left) + toNumber(right) : toNumber(left) - toNumber(right);
    }
  }

  parseMultiplicative() {
    let left = this.parsePower();
    while (true) {
      const token = this.peek();
      if (!token || token.type !== 'op' || (token.value !== '*' && token.value !== '/')) return left;
      this.next();
      const right = this.parsePower();
      if (isError(left)) return left;
      if (isError(right)) return right;
      if (token.value === '*') {
        left = toNumber(left) * toNumber(right);
      } else {
        const divisor = toNumber(right);
        left = divisor === 0 ? DIVIDE_ERROR : toNumber(left) / divisor;
      }
    }
  }

  parsePower() {
    const base = this.parseUnary();
    const token = this.peek();
    if (token && token.type === 'op' && token.value === '^') {
      this.next();
      const exponent = this.parsePower();
      if (isError(base)) return base;
      if (isError(exponent)) return exponent;
      return toNumber(base) ** toNumber(exponent);
    }
    return base;
  }

  parseUnary() {
    const token = this.peek();
    if (token && token.type === 'op' && (token.value === '-' || token.value === '+')) {
      this.next();
      const value = this.parseUnary();
      if (isError(value)) return value;
      return token.value === '-' ? -toNumber(value) : toNumber(value);
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    const token = this.next();
    if (!token) throw new Error('unexpected end of formula');
    if (token.type === 'number') return token.value;
    if (token.type === 'string') return token.value;
    if (token.type === 'op' && token.value === '(') {
      const value = this.parseComparison();
      this.expect(')');
      return value;
    }
    if (token.type === 'ident') {
      const next = this.peek();
      if (next && next.type === 'op' && next.value === '(') {
        return this.parseFunction(token.value);
      }
      if (/^(TRUE|FALSE)$/i.test(token.value)) return token.value.toUpperCase() === 'TRUE';
      return this.parseReference(token.value);
    }
    throw new Error(`unexpected token in formula: ${token.value}`);
  }

  parseFunction(name) {
    this.expect('(');
    const args = [];
    if (!(this.peek() && this.peek().value === ')')) {
      while (true) {
        args.push(this.parseComparison());
        const token = this.peek();
        if (token && token.type === 'op' && token.value === ',') {
          this.next();
          continue;
        }
        break;
      }
    }
    this.expect(')');
    const fn = FUNCTIONS[name.toUpperCase()] ?? libraryFunction(name);
    if (!fn) throw new Error(`unknown function: ${name}`);
    const result = fn(args);
    return isError(result) ? result : result;
  }

  parseReference(firstIdent) {
    let sheetName = null;
    let refText = firstIdent;
    const next = this.peek();
    if (next && next.type === 'op' && next.value === '!') {
      this.next();
      const refToken = this.next();
      if (!refToken || refToken.type !== 'ident') throw new Error('expected cell reference after !');
      sheetName = firstIdent;
      refText = refToken.value;
    }
    const start = parseRef(refText);
    if (!start) throw new Error(`invalid cell reference: ${refText}`);

    const after = this.peek();
    if (after && after.type === 'op' && after.value === ':') {
      this.next();
      const endToken = this.next();
      if (!endToken || endToken.type !== 'ident') throw new Error('expected range end reference');
      const end = parseRef(endToken.value);
      if (!end) throw new Error(`invalid cell reference: ${endToken.value}`);
      return this.resolve.range(sheetName, start, end);
    }
    return this.resolve.cell(sheetName, start.row, start.col);
  }
}

// The full function library (src/functions: math, statistics, logic, text, lookup, dynamic arrays), used for every
// function the small built-in table above does not have. Lookup and dynamic-array functions take a range as a table
// (rows of cells); the others take it as a flat list of cells.
const LIBRARY = createFullRegistry();
{
  const extra = createFullRegistry();
  registerLookupTextFunctions(extra);
  registerDynamicFunctions(extra);
  for (const name of ['VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'INDEX', 'MATCH', 'UNIQUE', 'SORT', 'FILTER', 'SEQUENCE']) {
    if (extra.get(name)) LIBRARY.register(name, extra.get(name));
  }
}
const TABLE_ARGS = new Set(['VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'INDEX', 'MATCH', 'UNIQUE', 'SORT', 'FILTER']);

/** Names of every function a formula can use (built in and library), sorted. */
export function functionNames() {
  return [...new Set([...Object.keys(FUNCTIONS), ...LIBRARY.list()])].sort();
}

function libraryFunction(name) {
  const upper = name.toUpperCase(), impl = LIBRARY.get(upper);
  if (!impl) return null;
  return (args) => {
    const value = impl(args.map((a) => (Array.isArray(a) ? (TABLE_ARGS.has(upper) ? a.table ?? [a] : [...a]) : a)), {});
    // a dynamic array shows its first value in the cell
    return Array.isArray(value) ? (Array.isArray(value[0]) ? value[0][0] : value[0]) ?? '' : value;
  };
}

/**
 * Evaluate a formula string.
 * @param {string} formula formula text, with or without a leading '='
 * @param {Object} resolver
 * @param {(sheetName: string|null, row: number, col: number) => any} resolver.cell
 * @param {(sheetName: string|null, start: Object, end: Object) => any[]} resolver.range
 * @returns {any} the computed value
 */
export function evaluateFormula(formula, resolver) {
  const source = String(formula).trim().replace(/^=/, '');
  if (!source) return '';
  const parser = new Parser(tokenize(source), resolver);
  return parser.parse();
}

export default { evaluateFormula, parseRef, colToIndex, indexToCol, CYCLE_ERROR, DIVIDE_ERROR };
