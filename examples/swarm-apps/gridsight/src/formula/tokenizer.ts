/**
 * Formula tokenizer - converts formula strings into token arrays.
 * The leading '=' should be stripped before calling tokenize().
 */

import { TokenType, ParseError } from './ast.ts';
import type { Token } from './ast.ts';

const OPERATORS = ['+', '-', '*', '/', '^', '=', '<>', '<=', '>=', '<', '>', '&', ':', ',', '(', ')', '!', '$'];

function isDigit(char: string): boolean {
  return char >= '0' && char <= '9';
}

function isAlpha(char: string): boolean {
  return (char >= 'A' && char <= 'Z') || (char >= 'a' && char <= 'z') || char === '_';
}

function isAlphaNumeric(char: string): boolean {
  return isAlpha(char) || isDigit(char);
}

function isWhitespace(char: string): boolean {
  return char === ' ' || char === '\t' || char === '\n' || char === '\r';
}

export function tokenize(formula: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = formula.length;

  while (i < len) {
    const char = formula[i];

    // Skip whitespace
    if (isWhitespace(char)) {
      i++;
      continue;
    }

    const start = i;

    // String literal (double-quoted)
    if (char === '"') {
      i++;
      let value = '';
      while (i < len && formula[i] !== '"') {
        if (formula[i] === '\\' && i + 1 < len) {
          value += formula[i + 1];
          i += 2;
        } else {
          value += formula[i];
          i++;
        }
      }
      if (i >= len) {
        throw new ParseError('Unterminated string literal', start);
      }
      i++; // skip closing quote
      tokens.push({ type: TokenType.String, value, start, end: i });
      continue;
    }

    // Number (integer or decimal)
    if (isDigit(char) || (char === '.' && i + 1 < len && isDigit(formula[i + 1]))) {
      let hasDecimal = false;
      while (i < len && (isDigit(formula[i]) || (!hasDecimal && formula[i] === '.'))) {
        if (formula[i] === '.') hasDecimal = true;
        i++;
      }
      const value = formula.slice(start, i);
      tokens.push({ type: TokenType.Number, value, start, end: i });
      continue;
    }

    // Quoted sheet name (single-quoted)
    if (char === "'") {
      i++;
      let value = '';
      while (i < len && formula[i] !== "'") {
        if (formula[i] === "\\'" || formula[i] === "''") {
          value += "'";
          i += 2;
        } else {
          value += formula[i];
          i++;
        }
      }
      if (i >= len) {
        throw new ParseError('Unterminated sheet name', start);
      }
      i++; // skip closing quote
      tokens.push({ type: TokenType.SheetName, value, start, end: i });
      continue;
    }

    // Identifier (function names, cell references, etc.)
    // Allow dots in identifiers for functions like ERROR.TYPE
    if (isAlpha(char)) {
      while (i < len && (isAlphaNumeric(formula[i]) || formula[i] === '.')) {
        i++;
      }
      const value = formula.slice(start, i);
      tokens.push({ type: TokenType.Identifier, value, start, end: i });
      continue;
    }

    // Operators and punctuation
    // Check for multi-character operators first
    if (i + 1 < len) {
      const twoChar = formula.slice(i, i + 2);
      if (twoChar === '<>' || twoChar === '<=' || twoChar === '>=') {
        tokens.push({ type: TokenType.Operator, value: twoChar, start, end: i + 2 });
        i += 2;
        continue;
      }
    }

    // Single character operators
    if (OPERATORS.includes(char)) {
      let type: TokenType;
      switch (char) {
        case '(':
          type = TokenType.ParenOpen;
          break;
        case ')':
          type = TokenType.ParenClose;
          break;
        case ',':
          type = TokenType.Comma;
          break;
        case ':':
          type = TokenType.Colon;
          break;
        case '$':
          type = TokenType.Dollar;
          break;
        case '!':
          type = TokenType.Bang;
          break;
        default:
          type = TokenType.Operator;
      }
      tokens.push({ type, value: char, start, end: i + 1 });
      i++;
      continue;
    }

    throw new ParseError(`Unexpected character: ${char}`, start);
  }

  tokens.push({ type: TokenType.EOF, value: '', start: len, end: len });
  return tokens;
}