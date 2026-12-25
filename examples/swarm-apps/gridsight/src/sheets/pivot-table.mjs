// GridSight pivot tables (US00216).
// Computes a rectangular dynamic-array result from a header row and data rows.

import { cellRef, parseCellRef } from './linked-table.mjs';

const AGGREGATIONS = new Set(['sum', 'count', 'average', 'avg', 'min', 'max', 'distinctcount']);
const TOTAL = 'Grand Total';

function keyOf(values) {
  return JSON.stringify(values.map((value) => value instanceof Date ? value.toISOString() : value));
}

function label(value) {
  return value === null || value === undefined || value === '' ? '(blank)' : value;
}

function compare(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true });
}

function numbers(values) {
  return values.filter((value) => typeof value === 'number' && Number.isFinite(value));
}

/** Aggregate one field. Empty sum/count groups return zero; other empty groups return blank. */
export function aggregate(values, aggregation = 'sum') {
  const agg = String(aggregation).toLowerCase();
  if (!AGGREGATIONS.has(agg)) throw new Error(`Unsupported aggregation: ${aggregation}`);
  const present = values.filter((value) => value !== null && value !== undefined && value !== '');
  if (agg === 'count') return present.length;
  if (agg === 'distinctcount') return new Set(present.map((value) => keyOf([value]))).size;
  const numeric = numbers(present);
  if (agg === 'sum') return numeric.reduce((total, value) => total + value, 0);
  if (!numeric.length) return '';
  if (agg === 'average' || agg === 'avg') return numeric.reduce((total, value) => total + value, 0) / numeric.length;
  if (agg === 'min') return Math.min(...numeric);
  return Math.max(...numeric);
}

function normalizeSource(source) {
  if (Array.isArray(source) && !Array.isArray(source[0]) && Number.isInteger(source.__rows) && Number.isInteger(source.__cols)) {
    const matrix = [];
    for (let row = 0; row < source.__rows; row += 1) matrix.push(source.slice(row * source.__cols, (row + 1) * source.__cols));
    source = matrix;
  }
  if (source && !Array.isArray(source) && Array.isArray(source.headers) && Array.isArray(source.rows)) {
    return { headers: [...source.headers], rows: source.rows.map((row) => Array.isArray(row) ? [...row] : source.headers.map((field) => row[field])) };
  }
  if (!Array.isArray(source) || !source.length) throw new Error('Pivot sourceRange must contain a header row');
  const matrix = Array.isArray(source[0]) ? source : source.map((value) => [value]);
  const headers = matrix[0].map((header) => String(header ?? ''));
  if (headers.some((header) => !header)) throw new Error('Pivot sourceRange headers must not be blank');
  return { headers, rows: matrix.slice(1).map((row) => headers.map((_, index) => row[index] ?? '')) };
}

function normalizeFields(fields) {
  if (fields === undefined || fields === null || fields === '') return [];
  return (Array.isArray(fields) ? fields : [fields]).map((field) => typeof field === 'object' ? field.field : field);
}

function normalizeValues(fields) {
  if (fields === undefined || fields === null || fields === '') return [];
  return (Array.isArray(fields) ? fields : [fields]).map((entry) => {
    if (typeof entry === 'string') return { field: entry, agg: 'sum' };
    return { field: entry.field, agg: String(entry.agg ?? entry.aggregation ?? 'sum').toLowerCase() };
  });
}

function matches(row, filter, indexes) {
  const actual = row[indexes.get(filter.field)];
  const expected = filter.value ?? filter.values;
  const op = String(filter.operator ?? filter.op ?? (filter.values ? 'in' : 'eq')).toLowerCase();
  if (op === 'in') return (Array.isArray(expected) ? expected : [expected]).some((value) => compare(actual, value) === 0);
  if (op === 'notin') return !(Array.isArray(expected) ? expected : [expected]).some((value) => compare(actual, value) === 0);
  if (op === 'contains') return String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase());
  if (op === 'neq' || op === 'ne' || op === '!=') return compare(actual, expected) !== 0;
  if (op === 'gt' || op === '>') return compare(actual, expected) > 0;
  if (op === 'gte' || op === '>=') return compare(actual, expected) >= 0;
  if (op === 'lt' || op === '<') return compare(actual, expected) < 0;
  if (op === 'lte' || op === '<=') return compare(actual, expected) <= 0;
  return compare(actual, expected) === 0;
}

function valueName(value) {
  const agg = value.agg === 'avg' ? 'average' : value.agg;
  return `${agg[0].toUpperCase()}${agg.slice(1)} of ${value.field}`;
}

/**
 * Pivot configuration and computation.
 * `sourceRange` is a matrix including headers, or `{ headers, rows }`.
 * Set `subtotals: false` or `grandTotals: false` to suppress those rows/columns.
 */
export class PivotTable {
  constructor(config = {}) {
    this.config = {
      ...config,
      rowFields: normalizeFields(config.rowFields),
      colFields: normalizeFields(config.colFields),
      valueFields: normalizeValues(config.valueFields),
      filters: config.filters ?? [],
      sort: config.sort ?? [],
    };
    const { headers, rows } = normalizeSource(config.sourceRange);
    this.headers = headers;
    this.indexes = new Map(headers.map((field, index) => [field, index]));
    for (const field of [...this.config.rowFields, ...this.config.colFields, ...this.config.valueFields.map((value) => value.field), ...this.config.filters.map((filter) => filter.field)]) {
      if (!this.indexes.has(field)) throw new Error(`Unknown pivot field: ${field}`);
    }
    if (!this.config.valueFields.length) throw new Error('At least one value field is required');
    for (const value of this.config.valueFields) aggregate([], value.agg);
    this.rows = rows.filter((row) => this.config.filters.every((filter) => matches(row, filter, this.indexes)));
  }

  valuesFor(rows, value) {
    return aggregate(rows.map((row) => row[this.indexes.get(value.field)]), value.agg);
  }

  sortedGroups(groups, depth, axis) {
    const entries = [...groups.entries()];
    const rules = (Array.isArray(this.config.sort) ? this.config.sort : [this.config.sort]).filter(Boolean);
    const rule = rules.find((item) => (item.axis ?? 'row') === axis && (item.depth === undefined || item.depth === depth));
    if (!rule) return entries;
    const direction = String(rule.direction ?? rule.order ?? 'asc').toLowerCase() === 'desc' || rule.direction === -1 || rule.order === -1 ? -1 : 1;
    const value = this.config.valueFields.find((item) => item.field === rule.field || valueName(item) === rule.field || `${item.field}:${item.agg}` === rule.field);
    return entries.sort((a, b) => {
      const left = value ? this.valuesFor(a[1], value) : a[0];
      const right = value ? this.valuesFor(b[1], value) : b[0];
      return direction * compare(left, right) || compare(a[0], b[0]);
    });
  }

  group(rows, fields, depth = 0) {
    const groups = new Map();
    for (const row of rows) {
      const value = label(row[this.indexes.get(fields[depth])]);
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(row);
    }
    return groups;
  }

  buildColumns() {
    if (!this.config.colFields.length) return [{ labels: [], rows: this.rows }];
    const columns = [];
    const visit = (rows, depth, labels) => {
      if (depth === this.config.colFields.length) {
        columns.push({ labels, rows });
        return;
      }
      for (const [key, members] of this.sortedGroups(this.group(rows, this.config.colFields, depth), depth, 'col')) {
        visit(members, depth + 1, [...labels, key]);
      }
    };
    visit(this.rows, 0, []);
    return columns;
  }

  compute() {
    const { rowFields, colFields, valueFields } = this.config;
    const subtotals = this.config.subtotals !== false;
    const grandTotals = this.config.grandTotals !== false;
    const columns = this.buildColumns();
    const output = [];
    const headerRows = Math.max(1, colFields.length);
    for (let depth = 0; depth < headerRows; depth += 1) {
      const header = Array(rowFields.length).fill('');
      if (depth === 0) rowFields.forEach((field, index) => { header[index] = field; });
      for (const column of columns) {
        for (const value of valueFields) {
          header.push(colFields.length ? (column.labels[depth] ?? '') : valueName(value));
        }
      }
      if (grandTotals && colFields.length) {
        for (const value of valueFields) header.push(depth === headerRows - 1 ? `${TOTAL} ${valueName(value)}` : '');
      }
      output.push(header);
    }

    const makeRow = (labels, rows, totalDepth = null) => {
      const paddedLabels = [...labels];
      while (paddedLabels.length < rowFields.length) paddedLabels.push('');
      const result = paddedLabels.map((value, index) => totalDepth === index ? `${value} Total` : value);
      for (const column of columns) for (const value of valueFields) result.push(this.valuesFor(rows.length && column.rows.length ? rows.filter((row) => column.rows.includes(row)) : [], value));
      if (grandTotals && colFields.length) for (const value of valueFields) result.push(this.valuesFor(rows, value));
      return result;
    };

    const emitRows = (rows, depth, labels) => {
      if (depth === rowFields.length) {
        output.push(makeRow(labels, rows));
        return;
      }
      for (const [key, members] of this.sortedGroups(this.group(rows, rowFields, depth), depth, 'row')) {
        emitRows(members, depth + 1, [...labels, key]);
        if (subtotals && depth < rowFields.length - 1) output.push(makeRow([...labels, key], members, depth));
      }
    };
    if (rowFields.length) emitRows(this.rows, 0, []);
    else output.push(makeRow([], this.rows));
    if (grandTotals && rowFields.length) output.push(makeRow([TOTAL, ...Array(Math.max(0, rowFields.length - 1)).fill('')], this.rows));
    return output;
  }

  /** A1 range occupied by a result spilled at `targetCell`. */
  range(targetCell = 'A1') {
    const matrix = this.compute();
    const start = parseCellRef(targetCell);
    return {
      startCell: targetCell,
      endCell: cellRef(start.row + matrix.length - 1, start.col + (matrix[0]?.length ?? 1) - 1),
      rows: matrix.length,
      columns: matrix[0]?.length ?? 0,
    };
  }
}

/** UI-independent field-list model used by drag/drop panels. */
export class PivotFieldList {
  constructor(config = {}) {
    this.config = { ...config, rowFields: normalizeFields(config.rowFields), colFields: normalizeFields(config.colFields), valueFields: normalizeValues(config.valueFields), filters: config.filters ?? [], sort: config.sort ?? [] };
  }

  moveField(field, area, options = {}) {
    this.removeField(field);
    if (area === 'rows') this.config.rowFields.push(field);
    else if (area === 'columns') this.config.colFields.push(field);
    else if (area === 'values') this.config.valueFields.push({ field, agg: options.agg ?? 'sum' });
    else if (area === 'filters') this.config.filters.push({ field, operator: options.operator ?? 'eq', value: options.value });
    else throw new Error(`Unknown pivot area: ${area}`);
    return this.getConfig();
  }

  removeField(field) {
    this.config.rowFields = this.config.rowFields.filter((item) => item !== field);
    this.config.colFields = this.config.colFields.filter((item) => item !== field);
    this.config.valueFields = this.config.valueFields.filter((item) => item.field !== field);
    this.config.filters = this.config.filters.filter((item) => item.field !== field);
  }

  getConfig() {
    return { ...this.config, rowFields: [...this.config.rowFields], colFields: [...this.config.colFields], valueFields: this.config.valueFields.map((value) => ({ ...value })), filters: this.config.filters.map((filter) => ({ ...filter })), sort: [...this.config.sort] };
  }
}

export default PivotTable;
