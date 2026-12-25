// GridSight semantic data model (US00217).
//
// A DataModel holds tables (name + typed columns + rows), relationships
// between them (one-to-many / many-to-one / one-to-one) and named measures.
// It is built on top of the linked-table module (US00112): table column
// typing reuses `buildColumnMetadata` / `inferColumnType` instead of
// re-implementing them.

import { buildColumnMetadata, inferColumnType } from '../sheets/linked-table.mjs';

export const CARDINALITIES = Object.freeze({
  ONE_TO_MANY: 'one-to-many',
  MANY_TO_ONE: 'many-to-one',
  ONE_TO_ONE: 'one-to-one',
});

/** Thrown when a relationship would break referential integrity. */
export class ReferentialIntegrityError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'ReferentialIntegrityError';
    this.details = details;
  }
}

/**
 * A relationship between two tables.
 *
 * `fromTable/fromColumn` and `toTable/toColumn` are the two key columns.
 * `cardinality` describes the direction from -> to:
 *   - 'one-to-many': from is the one side, to is the many side
 *   - 'many-to-one': from is the many side, to is the one side
 *   - 'one-to-one': both sides are one-to-one
 */
export class Relationship {
  constructor(options = {}) {
    const { fromTable, fromColumn, toTable, toColumn } = options;
    if (!fromTable || !fromColumn || !toTable || !toColumn) {
      throw new Error('Relationship requires fromTable, fromColumn, toTable and toColumn');
    }
    if (fromTable === toTable) {
      throw new Error('A relationship cannot link a table to itself');
    }
    const cardinality = options.cardinality ?? CARDINALITIES.ONE_TO_MANY;
    if (!Object.values(CARDINALITIES).includes(cardinality)) {
      throw new Error(`Unknown cardinality: ${cardinality}`);
    }
    this.fromTable = fromTable;
    this.fromColumn = fromColumn;
    this.toTable = toTable;
    this.toColumn = toColumn;
    this.cardinality = cardinality;
    this.active = options.active ?? true;
  }

  /** The table on the "one" side of the relationship. */
  get oneSide() {
    if (this.cardinality === CARDINALITIES.MANY_TO_ONE) {
      return { table: this.toTable, column: this.toColumn };
    }
    return { table: this.fromTable, column: this.fromColumn };
  }

  /** The table on the "many" side of the relationship. */
  get manySide() {
    if (this.cardinality === CARDINALITIES.MANY_TO_ONE) {
      return { table: this.fromTable, column: this.fromColumn };
    }
    return { table: this.toTable, column: this.toColumn };
  }

  /** True when `tableName` is the many side of this relationship. */
  isManySide(tableName) {
    return this.manySide.table === tableName;
  }

  /** True when `tableName` is the one side of this relationship. */
  isOneSide(tableName) {
    return this.oneSide.table === tableName;
  }

  toJSON() {
    return {
      fromTable: this.fromTable,
      fromColumn: this.fromColumn,
      toTable: this.toTable,
      toColumn: this.toColumn,
      cardinality: this.cardinality,
      active: this.active,
    };
  }
}

function normalizeColumns(columns, rows) {
  if (!columns || columns.length === 0) {
    // Derive columns from the first row when none were declared.
    const first = rows?.[0];
    const names = Array.isArray(first)
      ? first.map((_, i) => `Column${i + 1}`)
      : Object.keys(first ?? {});
    return buildColumnMetadata(names, rows ?? []);
  }
  if (typeof columns[0] === 'string') {
    return buildColumnMetadata(columns, rows ?? []);
  }
  return columns.map((column) => ({
    name: column.name,
    type: column.type ?? inferColumnType((rows ?? []).map((row) => row?.[column.name])),
  }));
}

function normalizeRows(rows, columns) {
  return (rows ?? []).map((row) => {
    if (Array.isArray(row)) return row.slice();
    const out = {};
    for (const column of columns) out[column.name] = row?.[column.name] ?? null;
    return out;
  });
}

/**
 * The semantic model: tables, relationships and measures.
 */
export class DataModel {
  constructor(options = {}) {
    /** @type {Map<string, {name: string, columns: Array<{name: string, type: string}>, rows: any[][]}>} */
    this.tables = new Map();
    /** @type {Relationship[]} */
    this.relationships = [];
    /** @type {Map<string, string>} */
    this.measures = new Map();
    if (options.tables) this.loadTables(options.tables, options.relationships ?? []);
    if (options.measures) {
      for (const [name, expression] of Object.entries(options.measures)) {
        this.addMeasure(name, expression);
      }
    }
  }

  /**
   * Add (or replace) a table.
   * @param {{name: string, columns?: Array<string|{name: string, type?: string}>, rows?: any[][]|object[]}} table
   */
  addTable(table) {
    if (!table || !table.name) throw new Error('Table requires a name');
    const columns = normalizeColumns(table.columns, table.rows);
    const rows = normalizeRows(table.rows, columns);
    this.tables.set(table.name, { name: table.name, columns, rows });
    return this.tables.get(table.name);
  }

  /** Find a table by name (case-insensitive). */
  getTable(name) {
    if (this.tables.has(name)) return this.tables.get(name);
    for (const table of this.tables.values()) {
      if (table.name.toLowerCase() === String(name).toLowerCase()) return table;
    }
    return null;
  }

  /** Column names of a table. */
  getColumns(tableName) {
    const table = this.getTable(tableName);
    return table ? table.columns.map((column) => column.name) : [];
  }

  /** True when the table has a column with that name (case-insensitive). */
  hasColumn(tableName, columnName) {
    return this.getColumns(tableName).some((name) => name.toLowerCase() === String(columnName).toLowerCase());
  }

  /** Resolve a column name to its canonical spelling, or null. */
  resolveColumn(tableName, columnName) {
    const found = this.getColumns(tableName).find((name) => name.toLowerCase() === String(columnName).toLowerCase());
    return found ?? null;
  }

  /** Rows of a table as plain objects keyed by canonical column names. */
  getRows(tableName) {
    const table = this.getTable(tableName);
    if (!table) return [];
    return table.rows.map((row) => {
      const object = {};
      table.columns.forEach((column, index) => {
        object[column.name] = row[index] ?? null;
      });
      return object;
    });
  }

  /** Distinct values of one column (nulls removed). */
  getColumnValues(tableName, columnName) {
    const column = this.resolveColumn(tableName, columnName);
    if (!column) return [];
    const values = new Set();
    for (const row of this.getRows(tableName)) {
      const value = row[column];
      if (value !== null && value !== undefined) values.add(value);
    }
    return [...values];
  }

  /**
   * Add a relationship. Both tables and both key columns must exist.
   * @param {object|Relationship} relationship
   */
  addRelationship(relationship) {
    const rel = relationship instanceof Relationship ? relationship : new Relationship(relationship);
    for (const [tableName, columnName] of [
      [rel.fromTable, rel.fromColumn],
      [rel.toTable, rel.toColumn],
    ]) {
      if (!this.getTable(tableName)) {
        throw new Error(`Relationship references unknown table: ${tableName}`);
      }
      if (!this.hasColumn(tableName, columnName)) {
        throw new Error(`Relationship references unknown column: ${tableName}[${columnName}]`);
      }
    }
    this.relationships.push(rel);
    return rel;
  }

  /** Find a relationship between two tables (in either direction). */
  getRelationshipBetween(tableA, tableB) {
    return this.relationships.find((rel) =>
      (rel.fromTable === tableA && rel.toTable === tableB) ||
      (rel.fromTable === tableB && rel.toTable === tableA)) ?? null;
  }

  /**
   * All tables related to `tableName`.
   * @returns {Array<{table: string, relationship: Relationship, role: 'one'|'many', direction: string}>}
   */
  getRelatedTables(tableName) {
    const result = [];
    for (const rel of this.relationships) {
      if (!rel.active) continue;
      if (rel.fromTable === tableName) {
        result.push({
          table: rel.toTable,
          relationship: rel,
          role: rel.isOneSide(rel.toTable) ? 'one' : 'many',
          direction: rel.cardinality,
        });
      } else if (rel.toTable === tableName) {
        result.push({
          table: rel.fromTable,
          relationship: rel,
          role: rel.isOneSide(rel.fromTable) ? 'one' : 'many',
          direction: rel.cardinality,
        });
      }
    }
    return result;
  }

  /**
   * Check referential integrity of every relationship.
   * @returns {{ok: boolean, errors: Array<{relationship: object, missing: any[], side: string}>}}
   */
  validate() {
    const errors = [];
    for (const rel of this.relationships) {
      const one = rel.oneSide;
      const many = rel.manySide;
      const oneValues = new Set(this.getColumnValues(one.table, one.column).map((v) => String(v)));
      const manyValues = this.getColumnValues(many.table, many.column);
      const missing = [];
      for (const value of manyValues) {
        if (value === null || value === undefined) continue;
        if (!oneValues.has(String(value))) missing.push(value);
      }
      if (rel.cardinality === CARDINALITIES.ONE_TO_ONE) {
        const manySet = new Set(manyValues.map((v) => String(v)));
        for (const value of oneValues) {
          if (!manySet.has(value)) missing.push(value);
        }
      }
      if (missing.length > 0) {
        errors.push({ relationship: rel.toJSON(), missing, side: `${many.table}[${many.column}]` });
      }
    }
    return { ok: errors.length === 0, errors };
  }

  /**
   * Load tables and relationships, enforcing referential integrity.
   * @param {Array<object>} tables
   * @param {Array<object>} [relationships]
   */
  loadTables(tables, relationships = []) {
    for (const table of tables ?? []) this.addTable(table);
    for (const relationship of relationships ?? []) this.addRelationship(relationship);
    const { ok, errors } = this.validate();
    if (!ok) {
      const first = errors[0];
      throw new ReferentialIntegrityError(
        `Referential integrity violated for ${first.side}: ${first.missing.length} unmatched key value(s)`,
        { errors },
      );
    }
    return this;
  }

  /** Register a named measure expression. */
  addMeasure(name, expression) {
    if (!name) throw new Error('Measure requires a name');
    if (typeof expression !== 'string' || expression.trim() === '') {
      throw new Error('Measure requires an expression string');
    }
    this.measures.set(name, expression);
    return expression;
  }

  /** Get a measure expression by name. */
  getMeasure(name) {
    if (this.measures.has(name)) return this.measures.get(name);
    for (const [key, value] of this.measures) {
      if (key.toLowerCase() === String(name).toLowerCase()) return value;
    }
    return null;
  }

  /** All measure names. */
  getMeasureNames() {
    return [...this.measures.keys()];
  }
}

export default DataModel;
