// GridSight CSV/TSV parser and serializer (US0027).
//
// RFC 4180 style parsing with support for:
//   - quoted fields containing the delimiter, quotes or newlines
//   - escaped quotes inside quoted fields ("" -> ")
//   - a configurable delimiter (comma for CSV, tab for TSV)
//   - delimiter detection from a sample of the text

export type Delimiter = ',' | '\t' | ';' | '|' | ' ';

export const DELIMITERS: readonly Delimiter[] = [',', '\t', ';', '|', ' '];

/** Default delimiter used for CSV export (comma). */
export const DEFAULT_DELIMITER: Delimiter = ',';

/** Delimiter used for TSV export. */
export const TSV_DELIMITER: Delimiter = '\t';

export interface ParseOptions {
  delimiter?: string;
}

export interface SerializeOptions {
  delimiter?: string;
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * True when the quote at `index` closes a quoted field: only whitespace may
 * follow it before a delimiter, a newline or the end of the text.
 */
function isClosingQuote(text: string, index: number, delimiter: string): boolean {
  let cursor = index + 1;
  while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t')) cursor += 1;
  if (cursor >= text.length) return true;
  const char = text[cursor];
  return char === delimiter || char === '\n';
}

/**
 * Parse delimited text into rows of string fields.
 *
 * @param text the text to parse
 * @param options delimiter option, or the delimiter string directly
 */
export function parseCSV(text: string, options: ParseOptions | string = {}): string[][] {
  const delimiter = typeof options === 'string'
    ? options
    : (options?.delimiter ?? DEFAULT_DELIMITER);
  if (!delimiter) throw new Error('delimiter must not be empty');

  const source = normalizeNewlines(String(text ?? ''));
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let index = 0;

  while (index < source.length) {
    const char = source[index];

    if (char === '"' && field === '') {
      // Quoted field: read until the closing quote.
      index += 1;
      let content = '';
      let closed = false;
      while (index < source.length) {
        if (source[index] === '"') {
          if (isClosingQuote(source, index, delimiter)) {
            index += 1;
            closed = true;
            break;
          }
          content += '"';
          index += 1;
          continue;
        }
        content += source[index];
        index += 1;
      }
      if (!closed) {
        // Unterminated quote: keep what we have.
        field = content.replace(/""/g, '"');
        continue;
      }
      field = content.replace(/""/g, '"');
      continue;
    }

    if (char === delimiter) {
      row.push(field);
      field = '';
      index += 1;
      continue;
    }

    if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      index += 1;
      continue;
    }

    field += char;
    index += 1;
  }

  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/**
 * Serialize rows of fields to delimited text. Fields containing the
 * delimiter, a double quote, a newline or a carriage return are quoted and
 * their quotes are doubled.
 */
export function serializeCSV(rows: (string | number | boolean | null | undefined)[][], options: SerializeOptions | string = {}): string {
  const delimiter = typeof options === 'string'
    ? options
    : (options?.delimiter ?? DEFAULT_DELIMITER);
  if (!delimiter) throw new Error('delimiter must not be empty');

  const lines = (rows ?? []).map((row) => (row ?? []).map((value) => {
    const text = value === null || value === undefined ? '' : String(value);
    if (text.includes(delimiter) || text.includes('"') || text.includes('\n') || text.includes('\r')) {
      return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
  }).join(delimiter));

  return lines.join('\n');
}

/**
 * Detect the delimiter of a sample using frequency analysis on the first
 * ten lines. Quotes are ignored so that delimiters inside quoted fields do
 * not count.
 */
export function detectDelimiter(sample: string): Delimiter {
  const text = normalizeNewlines(String(sample ?? ''));
  const lines = text.split('\n').slice(0, 10);

  let best: Delimiter = DEFAULT_DELIMITER;
  let bestScore = -1;

  for (const delimiter of DELIMITERS) {
    let total = 0;
    let maxInLine = 0;
    for (const line of lines) {
      let count = 0;
      let inQuotes = false;
      for (let i = 0; i < line.length; i += 1) {
        const char = line[i];
        if (char === '"') {
          if (inQuotes && line[i + 1] === '"') { i += 1; continue; }
          inQuotes = !inQuotes;
          continue;
        }
        if (!inQuotes && char === delimiter) count += 1;
      }
      total += count;
      if (count > maxInLine) maxInLine = count;
    }
    const score = maxInLine * 1000 + total;
    if (score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }

  return best;
}

/** Alias kept for the API described in the card context capsule. */
export const parse = parseCSV;
/** Alias kept for the API described in the card context capsule. */
export const serialize = serializeCSV;

export default { parseCSV, serializeCSV, detectDelimiter, parse, serialize, DELIMITERS, DEFAULT_DELIMITER, TSV_DELIMITER };
