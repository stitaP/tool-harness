// TypeScript type definitions - see types.mjs for implementation
export const CellError = {
  DIV_ZERO: '#DIV/0!',
  REF: '#REF!',
  NAME: '#NAME?',
  VALUE: '#VALUE!',
  NA: '#N/A',
  CYCLE: '#CYCLE!',
} as const;

export type CellErrorValue = typeof CellError[keyof typeof CellError];

export interface FormulaValue {
  readonly __formula: true;
  expression: string;
}

export type CellValue = number | string | Date | boolean | FormulaValue | CellErrorValue;

export interface CellAddress {
  sheet?: string;
  row: number;
  col: number;
  rowAbsolute?: boolean;
  colAbsolute?: boolean;
}

export interface CellRange {
  start: CellAddress;
  end: CellAddress;
}

export type SheetName = string;

export interface CellFormat {
  numberFormat?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fontSize?: number;
  fontFamily?: string;
  textColor?: string;
  backgroundColor?: string;
  horizontalAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
}

export interface SerializedCell {
  value: CellValue;
  formula?: string;
  format?: CellFormat;
  computedValue?: CellValue;
}