/**
 * Abstract Syntax Tree (AST) node types for formula parsing.
 * Each node represents a syntactic element in a spreadsheet formula.
 */

export const NodeType = {
  Literal: 'Literal',
  Reference: 'Reference',
  Range: 'Range',
  FunctionCall: 'FunctionCall',
  BinaryOp: 'BinaryOp',
  UnaryOp: 'UnaryOp',
  Paren: 'Paren',
} as const;

export const TokenType = {
  Number: 'Number',
  String: 'String',
  Identifier: 'Identifier',
  Operator: 'Operator',
  ParenOpen: 'ParenOpen',
  ParenClose: 'ParenClose',
  Comma: 'Comma',
  Colon: 'Colon',
  Dollar: 'Dollar',
  Bang: 'Bang',
  SheetName: 'SheetName',
  EOF: 'EOF',
} as const;

export type NodeType = typeof NodeType[keyof typeof NodeType];
export type TokenType = typeof TokenType[keyof typeof TokenType];

export interface Token {
  type: TokenType;
  value: string;
  start: number;
  end: number;
}

export interface BaseNode {
  type: NodeType;
  start: number;
  end: number;
}

export interface LiteralNode extends BaseNode {
  type: typeof NodeType.Literal;
  value: number | string | boolean;
  valueType: 'number' | 'string' | 'boolean';
}

export interface ReferenceNode extends BaseNode {
  type: typeof NodeType.Reference;
  sheet: string | null;
  column: string;
  row: number;
  absoluteColumn: boolean;
  absoluteRow: boolean;
}

export interface RangeNode extends BaseNode {
  type: typeof NodeType.Range;
  sheet: string | null;
  startColumn: string;
  startRow: number;
  endColumn: string;
  endRow: number;
  startAbsoluteColumn: boolean;
  startAbsoluteRow: boolean;
  endAbsoluteColumn: boolean;
  endAbsoluteRow: boolean;
}

export interface FunctionCallNode extends BaseNode {
  type: typeof NodeType.FunctionCall;
  name: string;
  args: ASTNode[];
}

export interface BinaryOpNode extends BaseNode {
  type: typeof NodeType.BinaryOp;
  operator: BinaryOperator;
  left: ASTNode;
  right: ASTNode;
}

export interface UnaryOpNode extends BaseNode {
  type: typeof NodeType.UnaryOp;
  operator: UnaryOperator;
  operand: ASTNode;
}

export interface ParenNode extends BaseNode {
  type: typeof NodeType.Paren;
  expression: ASTNode;
}

// Export ASTNode as a type alias that can be used at runtime
export type ASTNode = LiteralNode | ReferenceNode | RangeNode | FunctionCallNode | BinaryOpNode | UnaryOpNode | ParenNode;

// Also export as a const for runtime use
export const ASTNodeTypes = {
  Literal: 'Literal',
  Reference: 'Reference',
  Range: 'Range',
  FunctionCall: 'FunctionCall',
  BinaryOp: 'BinaryOp',
  UnaryOp: 'UnaryOp',
  Paren: 'Paren',
} as const;

// Runtime exports for operator types
export const BinaryOperator = {
  Add: '+',
  Subtract: '-',
  Multiply: '*',
  Divide: '/',
  Power: '^',
  Equal: '=',
  NotEqual: '<>',
  LessThan: '<',
  GreaterThan: '>',
  LessThanOrEqual: '<=',
  GreaterThanOrEqual: '>=',
  Concatenate: '&',
} as const;

export const UnaryOperator = {
  Plus: '+',
  Minus: '-',
} as const;

export type BinaryOperator = typeof BinaryOperator[keyof typeof BinaryOperator];
export type UnaryOperator = typeof UnaryOperator[keyof typeof UnaryOperator];

/** Factory functions for creating AST nodes */

export function createLiteralNode(value: number | string | boolean, start: number, end: number): LiteralNode {
  const valueType = typeof value === 'number' ? 'number' :
    typeof value === 'string' ? 'string' : 'boolean';
  return { type: NodeType.Literal, value, valueType, start, end };
}

export function createReferenceNode(
  sheet: string | null,
  column: string,
  row: number,
  absoluteColumn: boolean,
  absoluteRow: boolean,
  start: number,
  end: number
): ReferenceNode {
  return {
    type: NodeType.Reference,
    sheet,
    column,
    row,
    absoluteColumn,
    absoluteRow,
    start,
    end,
  };
}

export function createRangeNode(
  sheet: string | null,
  startColumn: string,
  startRow: number,
  endColumn: string,
  endRow: number,
  startAbsoluteColumn: boolean,
  startAbsoluteRow: boolean,
  endAbsoluteColumn: boolean,
  endAbsoluteRow: boolean,
  start: number,
  end: number
): RangeNode {
  return {
    type: NodeType.Range,
    sheet,
    startColumn,
    startRow,
    endColumn,
    endRow,
    startAbsoluteColumn,
    startAbsoluteRow,
    endAbsoluteColumn,
    endAbsoluteRow,
    start,
    end,
  };
}

export function createFunctionCallNode(name: string, args: ASTNode[], start: number, end: number): FunctionCallNode {
  return { type: NodeType.FunctionCall, name, args, start, end };
}

export function createBinaryOpNode(operator: BinaryOperator, left: ASTNode, right: ASTNode, start: number, end: number): BinaryOpNode {
  return { type: NodeType.BinaryOp, operator, left, right, start, end };
}

export function createUnaryOpNode(operator: UnaryOperator, operand: ASTNode, start: number, end: number): UnaryOpNode {
  return { type: NodeType.UnaryOp, operator, operand, start, end };
}

export function createParenNode(expression: ASTNode, start: number, end: number): ParenNode {
  return { type: NodeType.Paren, expression, start, end };
}

export class ParseError extends Error {
  public position: number;
  public token?: Token;
  constructor(
    message: string,
    position: number,
    token?: Token
  ) {
    super(message);
    this.name = 'ParseError';
    this.position = position;
    this.token = token;
  }
}