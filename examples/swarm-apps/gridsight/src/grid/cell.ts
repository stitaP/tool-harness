// TypeScript class - see cell.mjs for implementation
import { CellValue, CellFormat, SerializedCell, FormulaValue, CellError } from './types.js';

export class Cell {
  private _value: CellValue;
  private _format: CellFormat | undefined;
  private _formula: string | undefined;
  private _computedValue: CellValue | undefined;

  constructor(value: CellValue = '', format?: CellFormat) {
    this._value = value;
    this._format = format;
    this._formula = undefined;
    this._computedValue = undefined;
  }

  get value(): CellValue { return this._value; }
  set value(val: CellValue) { this._value = val; this._computedValue = undefined; }

  get format(): CellFormat | undefined { return this._format; }
  set format(fmt: CellFormat | undefined) { this._format = fmt; }

  get formula(): string | undefined { return this._formula; }
  set formula(f: string | undefined) {
    this._formula = f;
    if (f !== undefined && f.startsWith('=')) {
      this._value = { __formula: true, expression: f } as FormulaValue;
    }
    this._computedValue = undefined;
  }

  get computedValue(): CellValue | undefined { return this._computedValue; }
  set computedValue(val: CellValue | undefined) { this._computedValue = val; }

  get isFormula(): boolean { return this._formula !== undefined && this._formula.startsWith('='); }
  get isError(): boolean {
    const val = this._computedValue ?? this._value;
    return Object.values(CellError).includes(val as any);
  }
  get displayValue(): CellValue { return this._computedValue ?? this._value; }

  toJSON(): SerializedCell {
    return { value: this._value, formula: this._formula, format: this._format, computedValue: this._computedValue };
  }

  static fromJSON(data: SerializedCell): Cell {
    const cell = new Cell(data.value, data.format);
    cell._formula = data.formula;
    cell._computedValue = data.computedValue;
    return cell;
  }

  static error(error: typeof CellError[keyof typeof CellError]): Cell { return new Cell(error); }
  static formula(expression: string): Cell {
    const cell = new Cell({ __formula: true, expression } as FormulaValue);
    cell._formula = expression;
    return cell;
  }
}