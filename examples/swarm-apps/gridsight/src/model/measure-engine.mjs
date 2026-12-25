// GridSight measure expression engine (US00217).
//
// A small DAX-like expression language for semantic measures:
//
//   SUM(Sales[Amount]) / SUM(Sales[Units])
//   CALCULATE(SUM(Sales[Amount]), Region[Name] = "West")
//   FILTER(Sales, Sales[Amount] > 100)
//   ALL(Product[Category])
//   RELATED(Customer[Name])
//
// The language is deliberately separate from the spreadsheet formula engine
// (src/formula/*): it has its own tokenizer so that `table[column]` references
// never collide with A1 cell references or the formula registry.

import { DataModel } from './data-model.mjs';

/** Thrown when a measure expression cannot be parsed. */
export class MeasureParseError extends Error {
  constructor(message, position = null) {
    super(message);
    this.name = 'MeasureParseError';
    this.position = position;
  }
}

const KEYWORDS = new Set(['TRUE', 'FALSE']);

const OPERATORS = ['<>', '<=', '>=', '=', '<', '>', '+', '-', '*', '/'];

function isIdentStart(ch) {
  return /[A-Za-z_]/.test(ch);
}

function isIdentPart(ch) {
  return /[A-Za-z0-9_]/.test(ch);
}

/**
 * Tokenize a measure expression.
 * @param {string} source
 * @returns {Array<{type: string, value: string, position: number}>}
 */
export function tokenizeMeasure(source) {
  if (typeof source !== 'string') throw new MeasureParseError('Measure expression must be a string');
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let value = '';
      i += 1;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < source.length) {
          value += source[i + 1];
          i += 2;
          continue;
        }
        value += source[i];
        i += 1;
      }
      if (i >= source.length) throw new MeasureParseError('Unterminated string literal', i);
      i += 1;
      tokens.push({ type: 'string', value, position: i });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      let value = '';
      while (i < source.length && /[0-9.]/.test(source[i])) { value += source[i]; i += 1; }
      tokens.push({ type: 'number', value, position: i });
      continue;
    }
    if (isIdentStart(ch)) {
      let value = '';
      while (i < source.length && isIdentPart(source[i])) { value += source[i]; i += 1; }
      tokens.push({ type: 'identifier', value, position: i });
      continue;
    }
    const op = OPERATORS.find((candidate) => source.startsWith(candidate, i));
    if (op) {
      tokens.push({ type: 'operator', value: op, position: i });
      i += op.length;
      continue;
    }
    if ('()[],'.includes(ch)) {
      tokens.push({ type: 'punctuation', value: ch, position: i });
      i += 1;
      continue;
    }
    throw new MeasureParseError(`Unexpected character '${ch}'`, i);
  }
  tokens.push({ type: 'eof', value: '', position: source.length });
  return tokens;
}

/**
 * Recursive-descent parser for the measure expression grammar.
 */
class MeasureParser {
  constructor(source, model = null) {
    this.source = source;
    this.model = model;
    this.tokens = tokenizeMeasure(source);
    this.index = 0;
  }

  peek(offset = 0) {
    return this.tokens[this.index + offset];
  }

  next() {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }

  expect(type, value = null) {
    const token = this.peek();
    if (token.type !== type || (value !== null && token.value !== value)) {
      throw new MeasureParseError(
        `Expected ${value ?? type} but found ${token.value || token.type}`,
        token.position,
      );
    }
    return this.next();
  }

  parse() {
    const node = this.parseExpression();
    if (this.peek().type !== 'eof') {
      throw new MeasureParseError(`Unexpected token '${this.peek().value}'`, this.peek().position);
    }
    return node;
  }

  parseExpression() {
    return this.parseComparison();
  }

  parseComparison() {
    let left = this.parseAdditive();
    const token = this.peek();
    if (token.type === 'operator' && ['=', '<>', '<', '>', '<=', '>='].includes(token.value)) {
      this.next();
      const right = this.parseAdditive();
      left = { type: 'binary', op: token.value, left, right };
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.peek().type === 'operator' && ['+', '-'].includes(this.peek().value)) {
      const op = this.next().value;
      const right = this.parseMultiplicative();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    while (this.peek().type === 'operator' && ['*', '/'].includes(this.peek().value)) {
      const op = this.next().value;
      const right = this.parseUnary();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  parseUnary() {
    const token = this.peek();
    if (token.type === 'operator' && (token.value === '-' || token.value === '+')) {
      this.next();
      const operand = this.parseUnary();
      return token.value === '-' ? { type: 'unary', op: '-', operand } : operand;
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    const token = this.peek();
    if (token.type === 'number') {
      this.next();
      return { type: 'number', value: Number(token.value) };
    }
    if (token.type === 'string') {
      this.next();
      return { type: 'string', value: token.value };
    }
    if (token.type === 'punctuation' && token.value === '(') {
      this.next();
      const node = this.parseExpression();
      this.expect('punctuation', ')');
      return node;
    }
    if (token.type === 'identifier') {
      const name = this.next().value;
      if (KEYWORDS.has(name.toUpperCase())) {
        return { type: 'boolean', value: name.toUpperCase() === 'TRUE' };
      }
      if (this.peek().type === 'punctuation' && this.peek().value === '[') {
        this.next();
        const columnToken = this.expect('identifier');
        this.expect('punctuation', ']');
        return { type: 'column', table: name, column: columnToken.value };
      }
      if (this.peek().type === 'punctuation' && this.peek().value === '(') {
        this.next();
        const args = [];
        if (!(this.peek().type === 'punctuation' && this.peek().value === ')')) {
          args.push(this.parseExpression());
          while (this.peek().type === 'punctuation' && this.peek().value === ',') {
            this.next();
            args.push(this.parseExpression());
          }
        }
        this.expect('punctuation', ')');
        return { type: 'call', name: name.toUpperCase(), args };
      }
      // A bare identifier is a table reference (used by FILTER(table, cond)).
      if (this.model && this.model.getTable(name)) {
        return { type: 'table', name };
      }
      throw new MeasureParseError(`Unexpected identifier '${name}'`, token.position);
    }
    throw new MeasureParseError(`Unexpected token '${token.value || token.type}'`, token.position);
  }
}

/**
 * A filter context: a list of active filters plus the filters removed by ALL().
 */
export class FilterContext {
  /**
   * @param {Array<{table: string, column: string, values: Iterable<any>}>} [filters]
   */
  constructor(filters = []) {
    /** @type {Array<{table: string, column: string, values: Set<string>}>} */
    this.filters = [];
    /** @type {Array<{table: string, column: string}>} */
    this.removed = [];
    for (const filter of filters) this.addFilter(filter);
  }

  /** Add (replace) a filter on table[column]. */
  addFilter({ table, column, values }) {
    const set = new Set([...(values ?? [])].map((value) => String(value)));
    const existing = this.filters.findIndex((f) => f.table === table && f.column === column);
    const entry = { table, column, values: set };
    if (existing >= 0) this.filters[existing] = entry;
    else this.filters.push(entry);
    return entry;
  }

  /** Remove every filter on table[column] (the ALL() operator). */
  removeFilter(table, column) {
    this.filters = this.filters.filter((f) => !(f.table === table && f.column === column));
    this.removed.push({ table, column });
    return this;
  }

  /** Copy of this context (used by CALCULATE). */
  clone() {
    const copy = new FilterContext();
    copy.filters = this.filters.map((f) => ({ table: f.table, column: f.column, values: new Set(f.values) }));
    copy.removed = [...this.removed];
    return copy;
  }

  /** Serializable form. */
  toJSON() {
    return {
      filters: this.filters.map((f) => ({ table: f.table, column: f.column, values: [...f.values] })),
      removed: [...this.removed],
    };
  }
}

/** Marker value returned by ALL(table[column]). */
export const ALL_MARKER = Symbol('ALL');

function valuesEqual(a, b) {
  if (a === null || a === undefined) return b === null || b === undefined;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  return String(a) === String(b);
}

function toNumber(value) {
  if (typeof value === 'number') return value;
  if (value === null || value === undefined || value === '') return 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/**
 * Evaluates measure expressions against a DataModel.
 */
export class MeasureEngine {
  /**
   * @param {DataModel} [model]
   */
  constructor(model = new DataModel()) {
    this.model = model;
  }

  /**
   * Parse a measure expression into an AST.
   * @param {string} expression
   */
  parse(expression) {
    return new MeasureParser(expression, this.model).parse();
  }

  /**
   * Evaluate a measure expression.
   *
   * @param {string|object} expression - expression text or a parsed AST
   * @param {object} [options]
   * @param {FilterContext|Array<object>} [options.filterContext] - active filters
   * @param {{table: string, row: object}|object} [options.rowContext] - current row
   * @returns {any} number, string, boolean or array of rows
   */
  evaluate(expression, options = {}) {
    const ast = typeof expression === 'string' ? this.parse(expression) : expression;
    const filterContext = options.filterContext instanceof FilterContext
      ? options.filterContext
      : new FilterContext(options.filterContext ?? []);
    const rowContext = options.rowContext ?? null;
    return this.evaluateNode(ast, { filterContext, rowContext });
  }

  /**
   * Evaluate a named measure from the data model.
   * @param {string} name
   * @param {object} [options]
   */
  evaluateMeasure(name, options = {}) {
    const expression = this.model.getMeasure(name);
    if (expression === null) throw new Error(`Unknown measure: ${name}`);
    return this.evaluate(expression, options);
  }

  // ---------------------------------------------------------------- internals

  evaluateNode(node, context) {
    switch (node.type) {
      case 'number':
      case 'string':
      case 'boolean':
        return node.value;
      case 'column':
        return this.readColumn(node, context);
      case 'table':
        return this.model.getRows(node.name);
      case 'unary':
        return -toNumber(this.evaluateNode(node.operand, context));
      case 'binary':
        return this.evaluateBinary(node, context);
      case 'call':
        return this.evaluateCall(node, context);
      default:
        throw new MeasureParseError(`Unsupported node type: ${node.type}`);
    }
  }

  evaluateBinary(node, context) {
    const { op } = node;
    if (op === '=' || op === '<>' || op === '<' || op === '>' || op === '<=' || op === '>=') {
      const left = this.evaluateNode(node.left, context);
      const right = this.evaluateNode(node.right, context);
      return this.compare(op, left, right);
    }
    const left = toNumber(this.evaluateNode(node.left, context));
    const right = toNumber(this.evaluateNode(node.right, context));
    switch (op) {
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/': return right === 0 ? null : left / right;
      default: throw new MeasureParseError(`Unsupported operator: ${op}`);
    }
  }

  compare(op, left, right) {
    switch (op) {
      case '=': return valuesEqual(left, right);
      case '<>': return !valuesEqual(left, right);
      case '<': return toNumber(left) < toNumber(right);
      case '>': return toNumber(left) > toNumber(right);
      case '<=': return toNumber(left) <= toNumber(right);
      case '>=': return toNumber(left) >= toNumber(right);
      default: throw new MeasureParseError(`Unsupported comparison: ${op}`);
    }
  }

  /** Read a table[column] reference in the current row context. */
  readColumn(node, context) {
    const { table, column } = node;
    if (context.rowContext && context.rowContext.table === table) {
      const row = context.rowContext.row ?? {};
      const canonical = this.model.resolveColumn(table, column) ?? column;
      return row[canonical] ?? null;
    }
    // Outside a row context a column reference is a one-value-per-row
    // expression: it evaluates to the first matching value (or null).
    const rows = this.matchingRows(table, context.filterContext);
    if (rows.length === 0) return null;
    const canonical = this.model.resolveColumn(table, column) ?? column;
    return rows[0][canonical] ?? null;
  }

  evaluateCall(node, context) {
    const { name, args } = node;
    switch (name) {
      case 'SUM':
      case 'COUNT':
      case 'AVERAGE':
      case 'MIN':
      case 'MAX':
        return this.aggregate(name, args, context);
      case 'DIVIDE': {
        const numerator = toNumber(this.evaluateNode(args[0], context));
        const denominator = toNumber(this.evaluateNode(args[1], context));
        const fallback = args[2] ? toNumber(this.evaluateNode(args[2], context)) : 0;
        return denominator === 0 ? fallback : numerator / denominator;
      }
      case 'CALCULATE':
        return this.evaluateCalculate(args, context);
      case 'FILTER':
        return this.evaluateFilter(args, context);
      case 'ALL':
        return this.evaluateAll(args, context);
      case 'RELATED':
        return this.evaluateRelated(args, context);
      case 'IF': {
        const condition = this.evaluateNode(args[0], context);
        return condition ? this.evaluateNode(args[1], context) : (args[2] ? this.evaluateNode(args[2], context) : null);
      }
      case 'AND':
        return args.every((arg) => Boolean(this.evaluateNode(arg, context)));
      case 'OR':
        return args.some((arg) => Boolean(this.evaluateNode(arg, context)));
      case 'NOT':
        return !Boolean(this.evaluateNode(args[0], context));
      default:
        throw new MeasureParseError(`Unknown function: ${name}`);
    }
  }

  /**
   * Aggregate function over the rows of a table matching the filter context.
   *
   * Context transition: when the aggregate is evaluated inside a row context
   * of the same table, the current row's values are added to the filter
   * context, so the aggregate only sees the current row's slice.
   */
  aggregate(name, args, context) {
    if (args.length !== 1 || args[0].type !== 'column') {
      throw new MeasureParseError(`${name} expects a single table[column] argument`);
    }
    const { table, column } = args[0];
    const canonical = this.model.resolveColumn(table, column);
    if (!canonical) throw new MeasureParseError(`Unknown column: ${table}[${column}]`);
    const scoped = this.transitionContext(table, context);
    const rows = this.matchingRows(table, scoped);
    const values = rows.map((row) => row[canonical]).filter((value) => value !== null && value !== undefined);
    switch (name) {
      case 'SUM': return values.reduce((total, value) => total + toNumber(value), 0);
      case 'COUNT': return values.length;
      case 'AVERAGE':
        return values.length === 0 ? null : values.reduce((total, value) => total + toNumber(value), 0) / values.length;
      case 'MIN':
        return values.length === 0 ? null : Math.min(...values.map(toNumber));
      case 'MAX':
        return values.length === 0 ? null : Math.max(...values.map(toNumber));
      default: throw new MeasureParseError(`Unknown aggregate: ${name}`);
    }
  }

  /**
   * Context transition: turn the current row context into filter context.
   * The row's column values become filters on the row's table.
   * @param {string} tableName
   * @param {{filterContext: FilterContext, rowContext: object|null}} context
   * @returns {FilterContext}
   */
  transitionContext(tableName, context) {
    const scoped = context.filterContext.clone();
    const rowContext = context.rowContext;
    if (!rowContext || rowContext.table !== tableName) return scoped;
    const row = rowContext.row ?? {};
    for (const column of this.model.getColumns(tableName)) {
      const value = row[column];
      if (value === null || value === undefined) continue;
      scoped.addFilter({ table: tableName, column, values: [value] });
    }
    return scoped;
  }

  /**
   * CALCULATE(expr, filter...): evaluate expr with an extended filter context.
   * A filter argument is either a boolean comparison (table[column] = value)
   * or an ALL(table[column]) marker.
   */
  evaluateCalculate(args, context) {
    if (args.length === 0) throw new MeasureParseError('CALCULATE expects an expression');
    const scoped = context.filterContext.clone();
    // Filters given to CALCULATE replace existing filters on the same column;
    // several filters on the same column inside one CALCULATE intersect.
    const grouped = new Map();
    for (const filterArg of args.slice(1)) {
      if (filterArg.type === 'call' && filterArg.name === 'ALL') {
        const marker = this.evaluateAll(filterArg.args, { ...context, filterContext: scoped });
        if (marker && marker.type === 'all') scoped.removeFilter(marker.table, marker.column);
        continue;
      }
      const filter = this.buildFilter(filterArg, context);
      const key = filter.table + '::' + filter.column;
      // A later filter on the same column replaces the earlier one (DAX rule).
      grouped.set(key, { table: filter.table, column: filter.column, values: new Set(filter.values) });
    }
    for (const filter of grouped.values()) {
      scoped.removeFilter(filter.table, filter.column);
      scoped.addFilter(filter);
    }
    return this.evaluateNode(args[0], { ...context, filterContext: scoped });
  }

  /**
   * Turn a boolean comparison argument into a filter.
   * `Region[Name] = "West"` -> { table: 'Region', column: 'Name', values: ['West'] }
   */
  buildFilter(node, context) {
    if (node.type !== 'binary' || !['=', '<>'].includes(node.op)) {
      throw new MeasureParseError('Filter arguments must be comparisons such as Region[Name] = "West"');
    }
    const { left, right } = node;
    if (left.type !== 'column') {
      throw new MeasureParseError('The left side of a filter must be a table[column] reference');
    }
    const value = this.evaluateNode(right, context);
    const values = Array.isArray(value) ? value : [value];
    const canonicalTable = this.model.getTable(left.table)?.name ?? left.table;
    const canonicalColumn = this.model.resolveColumn(left.table, left.column) ?? left.column;
    if (node.op === '<>') {
      // "!=" keeps every value except the listed ones.
      const table = this.model.getTable(left.table);
      const all = table ? this.model.getColumnValues(left.table, left.column) : [];
      return { table: canonicalTable, column: canonicalColumn, values: all.filter((candidate) => !values.some((v) => valuesEqual(candidate, v))) };
    }
    return { table: canonicalTable, column: canonicalColumn, values };
  }

  /** FILTER(table, condition): rows of `table` matching the condition. */
  evaluateFilter(args, context) {
    if (args.length !== 2) throw new MeasureParseError('FILTER expects a table and a condition');
    const tableArg = args[0];
    const tableName = tableArg.type === 'column' ? tableArg.table : (tableArg.type === 'table' ? tableArg.name : null);
    if (!tableName) throw new MeasureParseError('FILTER expects a table reference');
    const table = this.model.getTable(tableName);
    if (!table) throw new MeasureParseError(`Unknown table: ${tableName}`);
    const rows = this.matchingRows(tableName, context.filterContext);
    const condition = args[1];
    return rows.filter((row) => {
      const rowContext = { table: tableName, row };
      return Boolean(this.evaluateNode(condition, { ...context, rowContext }));
    });
  }

  /** ALL(table[column]): remove the filter on that column. */
  evaluateAll(args, context) {
    if (args.length !== 1 || args[0].type !== 'column') {
      throw new MeasureParseError('ALL expects a single table[column] argument');
    }
    const { table, column } = args[0];
    const canonical = this.model.resolveColumn(table, column) ?? column;
    context.filterContext.removeFilter(table, canonical);
    return { type: 'all', table, column: canonical };
  }

  /**
   * RELATED(table[column]): follow a many-to-one relationship from the
   * current row to the related table.
   */
  evaluateRelated(args, context) {
    if (args.length !== 1 || args[0].type !== 'column') {
      throw new MeasureParseError('RELATED expects a single table[column] argument');
    }
    const { table, column } = args[0];
    if (!context.rowContext) {
      throw new MeasureParseError('RELATED requires a row context');
    }
    const rowTable = context.rowContext.table;
    const row = context.rowContext.row ?? {};
    const relationship = this.model.getRelationshipBetween(rowTable, table);
    if (!relationship) {
      throw new MeasureParseError(`No relationship between ${rowTable} and ${table}`);
    }
    // The related table must be the "one" side.
    const oneSide = relationship.oneSide;
    const manySide = relationship.manySide;
    if (oneSide.table !== table) {
      throw new MeasureParseError(`RELATED(${table}[${column}]) requires ${table} to be the one side of the relationship`);
    }
    const manyColumn = this.model.resolveColumn(manySide.table, manySide.column);
    const oneColumn = this.model.resolveColumn(oneSide.table, oneSide.column);
    const key = row[manyColumn];
    if (key === null || key === undefined) return null;
    const match = this.model.getRows(oneSide.table).find((candidate) => valuesEqual(candidate[oneColumn], key));
    if (!match) return null;
    const canonical = this.model.resolveColumn(table, column) ?? column;
    return match[canonical] ?? null;
  }

  /**
   * Rows of `tableName` that satisfy the filter context.
   * Filters on related tables are propagated through relationships.
   */
  matchingRows(tableName, filterContext) {
    const table = this.model.getTable(tableName);
    if (!table) return [];
    const rows = this.model.getRows(tableName);
    if (!filterContext || filterContext.filters.length === 0) return rows;
    return rows.filter((row) => this.rowMatches(tableName, row, filterContext));
  }

  /** True when a row satisfies every filter in the context. */
  rowMatches(tableName, row, filterContext) {
    const localTable = this.model.getTable(tableName)?.name ?? tableName;
    for (const filter of filterContext.filters) {
      if (filter.table === localTable) {
        const canonical = this.model.resolveColumn(tableName, filter.column) ?? filter.column;
        if (!filter.values.has(String(row[canonical]))) return false;
        continue;
      }
      // Propagate the filter through a relationship to this table.
      const relationship = this.model.getRelationshipBetween(tableName, filter.table);
      if (!relationship) continue; // unrelated tables do not restrict these rows
      const oneSide = relationship.oneSide;
      const manySide = relationship.manySide;
      const localIsMany = manySide.table === tableName;
      const localKeyColumn = this.model.resolveColumn(
        tableName,
        localIsMany ? manySide.column : oneSide.column,
      );
      const remoteKeyColumn = this.model.resolveColumn(
        filter.table,
        localIsMany ? oneSide.column : manySide.column,
      );
      const localValue = row[localKeyColumn];
      if (localValue === null || localValue === undefined) return false;
      // Rows of the filtered table that satisfy the filter, mapped to their key.
      const allowed = this.model.getRows(filter.table)
        .filter((candidate) => filter.values.has(String(candidate[filter.column])))
        .map((candidate) => candidate[remoteKeyColumn]);
      if (!allowed.some((value) => valuesEqual(value, localValue))) return false;
    }
    return true;
  }

  // ------------------------------------------------------- value-source wiring

  /**
   * Evaluate a pivot value field.
   *
   * A pivot value field is `{ field, type: 'measure'|'column', measure?, column?, aggregation? }`.
   * Measure fields are evaluated with the pivot's filter context; column fields
   * are aggregated over the pivot's rows.
   *
   * @param {{rows?: any[], filters?: object[], values?: object[]}} pivot
   * @param {object} field
   * @param {object} [options]
   */
  evaluatePivotValue(pivot, field, options = {}) {
    if (!field) throw new Error('A pivot value field is required');
    const filterContext = options.filterContext
      ?? new FilterContext(pivot?.filters ?? []);
    if (field.type === 'measure' || field.measure) {
      const expression = this.model.getMeasure(field.measure ?? field.field) ?? field.measure;
      if (!expression) throw new Error(`Unknown measure: ${field.measure ?? field.field}`);
      return this.evaluate(expression, { filterContext, rowContext: options.rowContext ?? null });
    }
    if (field.type === 'column' || field.column) {
      const table = field.table ?? pivot?.table;
      const column = field.column ?? field.field;
      const aggregation = (field.aggregation ?? 'sum').toUpperCase();
      const rows = pivot?.rows ?? [];
      const values = rows
        .map((row) => row[column])
        .filter((value) => value !== null && value !== undefined);
      switch (aggregation) {
        case 'SUM': return values.reduce((total, value) => total + toNumber(value), 0);
        case 'COUNT': return values.length;
        case 'AVERAGE': return values.length ? values.reduce((t, v) => t + toNumber(v), 0) / values.length : null;
        case 'MIN': return values.length ? Math.min(...values.map(toNumber)) : null;
        case 'MAX': return values.length ? Math.max(...values.map(toNumber)) : null;
        default: throw new MeasureParseError(`Unknown aggregation: ${aggregation}`);
      }
    }
    throw new MeasureParseError('Pivot value field must be a measure or a column');
  }

  /**
   * Attach a measure to a pivot table's value fields.
   * @param {object} pivot
   * @param {string} measureName
   * @param {object} [options]
   */
  attachMeasureToPivot(pivot, measureName, options = {}) {
    if (!pivot) throw new Error('A pivot table is required');
    if (!this.model.getMeasure(measureName)) throw new Error(`Unknown measure: ${measureName}`);
    const field = { field: options.label ?? measureName, type: 'measure', measure: measureName };
    pivot.values = [...(pivot.values ?? []), field];
    return pivot;
  }

  /**
   * Attach a measure to a chart tile as its value source.
   * @param {object} tile
   * @param {string} measureName
   */
  attachMeasureToChartTile(tile, measureName) {
    if (!tile) throw new Error('A chart tile is required');
    if (!this.model.getMeasure(measureName)) throw new Error(`Unknown measure: ${measureName}`);
    tile.valueSource = { type: 'measure', measure: measureName };
    return tile;
  }

  /**
   * Evaluate the value source of a chart tile.
   * @param {object} tile
   * @param {object} [options]
   */
  evaluateChartTile(tile, options = {}) {
    if (!tile || !tile.valueSource) throw new Error('Chart tile has no value source');
    const source = tile.valueSource;
    if (source.type === 'measure') {
      return this.evaluateMeasure(source.measure, options);
    }
    return this.evaluate(source.expression ?? source.field, options);
  }
}

export default MeasureEngine;
