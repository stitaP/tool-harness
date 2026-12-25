/**
 * Table of Contents generator for QuillDeck documents.
 * Generates TOC entries from Heading 1-3 elements.
 */

import { Heading, Paragraph, Run, MIN_HEADING_LEVEL, MAX_HEADING_LEVEL } from './model.ts';

/** Heading levels supported by the model */
export type HeadingLevel = 1 | 2 | 3;

/** A single TOC entry */
export interface TOCEntry {
  level: HeadingLevel;
  text: string;
  pageNumber?: number;
}

/** Serialized TOC entry */
export interface SerializedTOCEntry {
  level: HeadingLevel;
  text: string;
  pageNumber?: number;
}

/** Table of Contents */
export class TOC {
  entries: TOCEntry[];

  constructor(entries: TOCEntry[] = []) {
    this.entries = [...entries];
  }

  /** Add an entry */
  add(entry: TOCEntry): this {
    this.entries.push(entry);
    return this;
  }

  /** Get number of entries */
  get count(): number {
    return this.entries.length;
  }

  /** Serialize to JSON */
  toJSON(): SerializedTOCEntry[] {
    return this.entries.map(e => ({
      level: e.level,
      text: e.text,
      pageNumber: e.pageNumber,
    }));
  }

  /** Deserialize from JSON */
  static fromJSON(data: SerializedTOCEntry[] | TOC): TOC {
    if (!Array.isArray(data)) {
      throw new TypeError('TOC.fromJSON expects an array');
    }
    return new TOC(data.map(e => ({
      level: e.level,
      text: e.text,
      pageNumber: e.pageNumber,
    })));
  }
}

/**
 * Generate a TOC from document elements.
 * Extracts headings (levels 1-3) and creates TOC entries.
 * @param elements - Array of Paragraph or Heading elements
 * @returns TOC with entries for each heading found
 */
export function generateTOC(elements: (Paragraph | Heading)[]): TOC {
  const entries: TOCEntry[] = [];

  for (const element of elements) {
    if (element instanceof Heading) {
      const level = element.level;
      if (level >= MIN_HEADING_LEVEL && level <= MAX_HEADING_LEVEL) {
        const text = element.text;
        entries.push({ level, text });
      }
    }
  }

  return new TOC(entries);
}

/**
 * Generate TOC with page numbers from a document.
 * @param elements - Array of Paragraph or Heading elements
 * @param pageBreaks - Array of element indices where page breaks occur
 * @returns TOC with page numbers calculated
 */
export function generateTOCPaginated(
  elements: (Paragraph | Heading)[],
  pageBreaks: number[] = [],
): TOC {
  const entries: TOCEntry[] = [];
  let currentPage = 1;

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];

    if (element instanceof Heading) {
      const level = element.level;
      if (level >= MIN_HEADING_LEVEL && level <= MAX_HEADING_LEVEL) {
        entries.push({ level, text: element.text, pageNumber: currentPage });
      }
    }

    // Check if next element is a page break
    if (pageBreaks.includes(i)) {
      currentPage++;
    }
  }

  return new TOC(entries);
}

/**
 * Get nested HTML for TOC entries.
 * @param toc - TOC entries
 * @returns HTML string with nested structure
 */
export function toHTML(toc: TOC): string {
  if (toc.count === 0) {
    return '<nav class="toc"><p>No table of contents</p></nav>';
  }

  let result = '<nav class="toc"><ol>\n';
  for (let i = 0; i < toc.entries.length; i++) {
    const entry = toc.entries[i];
    const indent = (entry.level - 1) * 2;
    const pageInfo = entry.pageNumber !== undefined ? ` <span class="toc-page">${entry.pageNumber}</span>` : '';
    result += '  '.repeat(indent) + `<li class="toc-level-${entry.level}"><a href="#heading-${entry.level}-${i}">${escapeHTML(entry.text)}</a>${pageInfo}</li>\n`;
  }
  result += '</ol></nav>';

  return result;
}

function escapeHTML(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}