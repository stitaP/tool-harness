/**
 * GridSight Cell class (US0021).
 * Represents a single cell with value, format, formula string, and computed value cache.
 */

import { CellError, isFormulaValue, createFormulaValue } from './types.mjs';

export class Cell {
  constructor(value = '', format = undefined) {
    this._value = value;
    this._format = format;
    this._formula = undefined;
    this._computedValue = undefined;
  }

  // Get the raw value (could be a formula string, number, string, etc.)
  get value() {
    return this._value;
  }

  // Set the raw value
  set value(val) {
    this._value = val;
    // Clear computed value when raw value changes
    this._computedValue = undefined;
  }

  // Get the format
  get format() {
    return this._format;
  }

  // Set the format
  set format(fmt) {
    this._format = fmt;
  }

  // Get the formula string (if this cell contains a formula)
  get formula() {
    return this._formula;
  }

  // Set the formula string
  set formula(f) {
    this._formula = f;
    if (f !== undefined && f.startsWith('=')) {
      // Store the formula expression in the value as a FormulaValue
      this._value = createFormulaValue(f);
    }
    // If not a formula, keep the original value (don't overwrite)
    this._computedValue = undefined;
  }

  // Get the computed (evaluated) value
  get computedValue() {
    return this._computedValue;
  }

  // Set the computed value (used by formula evaluator)
  set computedValue(val) {
    this._computedValue = val;
  }

  // Check if this cell contains a formula
  get isFormula() {
    return this._formula !== undefined && this._formula.startsWith('=');
  }

  // Check if this cell contains an error
  get isError() {
    const val = this._computedValue ?? this._value;
    return Object.values(CellError).includes(val);
  }

  // Get the display value (computed value if available, otherwise raw value)
  get displayValue() {
    return this._computedValue ?? this._value;
  }

  // Serialize to JSON for storage
  toJSON() {
    return {
      value: this._value,
      formula: this._formula,
      format: this._format,
      computedValue: this._computedValue,
    };
  }

  // Create a Cell from serialized JSON
  static fromJSON(data) {
    const cell = new Cell(data.value, data.format);
    cell._formula = data.formula;
    cell._computedValue = data.computedValue;
    return cell;
  }

  // Create a cell with an error value
  static error(error) {
    return new Cell(error);
  }

  // Create a cell with a formula
  static formula(expression) {
    const cell = new Cell(createFormulaValue(expression));
    cell._formula = expression;
    return cell;
  }
}