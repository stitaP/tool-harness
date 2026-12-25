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
};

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
};

// Type definitions (for documentation, not enforced at runtime)
/**
 * @typedef {Object} Token
 * @property {TokenType} type
 * @property {string} value
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} BaseNode
 * @property {NodeType} type
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} LiteralNode
 * @property {NodeType.Literal} type
 * @property {number|string|boolean} value
 * @property {'number'|'string'|'boolean'} valueType
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} ReferenceNode
 * @property {NodeType.Reference} type
 * @property {string|null} sheet
 * @property {string} column
 * @property {number} row
 * @property {boolean} absoluteColumn
 * @property {boolean} absoluteRow
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} RangeNode
 * @property {NodeType.Range} type
 * @property {string|null} sheet
 * @property {string} startColumn
 * @property {number} startRow
 * @property {string} endColumn
 * @property {number} endRow
 * @property {boolean} startAbsoluteColumn
 * @property {boolean} startAbsoluteRow
 * @property {boolean} endAbsoluteColumn
 * @property {boolean} endAbsoluteRow
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} FunctionCallNode
 * @property {NodeType.FunctionCall} type
 * @property {string} name
 * @property {ASTNode[]} args
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} BinaryOpNode
 * @property {NodeType.BinaryOp} type
 * @property {BinaryOperator} operator
 * @property {ASTNode} left
 * @property {ASTNode} right
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} UnaryOpNode
 * @property {NodeType.UnaryOp} type
 * @property {UnaryOperator} operator
 * @property {ASTNode} operand
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} ParenNode
 * @property {NodeType.Paren} type
 * @property {ASTNode} expression
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {LiteralNode|ReferenceNode|RangeNode|FunctionCallNode|BinaryOpNode|UnaryOpNode|ParenNode} ASTNode
 */

/**
 * @typedef {'+'|'-'|'*'|'/'|'^'|'='|'<>'|'<'|'>'|'<='|'>='|'&'} BinaryOperator
 */

/**
 * @typedef {'+'|'-'} UnaryOperator
 */

/** Factory functions for creating AST nodes */

export function createLiteralNode(value, start, end) {
  const valueType = typeof value === 'number' ? 'number' :
    typeof value === 'string' ? 'string' : 'boolean';
  return { type: NodeType.Literal, value, valueType, start, end };
}

export function createReferenceNode(sheet, column, row, absoluteColumn, absoluteRow, start, end) {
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
  end
) {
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

export function createFunctionCallNode(name, args, start, end) {
  return { type: NodeType.FunctionCall, name, args, start, end };
}

export function createBinaryOpNode(operator, left, right, start, end) {
  return { type: NodeType.BinaryOp, operator, left, right, start, end };
}

export function createUnaryOpNode(operator, operand, start, end) {
  return { type: NodeType.UnaryOp, operator, operand, start, end };
}

export function createParenNode(expression, start, end) {
  return { type: NodeType.Paren, expression, start, end };
}

export class ParseError extends Error {
  constructor(message, position, token) {
    super(message);
    this.name = 'ParseError';
    this.position = position;
    this.token = token;
  }
}