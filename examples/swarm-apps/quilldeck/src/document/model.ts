/**
 * QuillDeck document model core.
 *
 * Pure logic: paragraphs, runs and headings (levels 1-3) with a JSON-like
 * intermediate format for round-trip serialization.
 *
 * Serialization pattern (toJSON / static fromJSON) follows the GridSight
 * workbook model (module:gridsight/src/grid/workbook.ts), adapted to rich text.
 */

/** Character formatting applied to a run of text. */
export interface RunFormatting {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  font?: string;
  size?: number;
  color?: string;
}

/** JSON shape of a run. */
export interface SerializedRun {
  type: 'run';
  text: string;
  formatting: RunFormatting;
}

/** JSON shape of a paragraph. */
export interface SerializedParagraph {
  type: 'paragraph';
  runs: SerializedRun[];
}

/** JSON shape of a heading. */
export interface SerializedHeading {
  type: 'heading';
  level: HeadingLevel;
  runs: SerializedRun[];
}

/** Heading levels supported by the model. */
export type HeadingLevel = 1 | 2 | 3;

/** Lowest supported heading level. */
export const MIN_HEADING_LEVEL: HeadingLevel = 1;
/** Highest supported heading level. */
export const MAX_HEADING_LEVEL: HeadingLevel = 3;

function isHeadingLevel(value: unknown): value is HeadingLevel {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_HEADING_LEVEL &&
    value <= MAX_HEADING_LEVEL
  );
}

/** Normalize formatting: booleans default to false, other keys are kept as given. */
export function normalizeFormatting(formatting?: RunFormatting): RunFormatting {
  const source = formatting ?? {};
  const normalized: RunFormatting = {
    bold: source.bold === true,
    italic: source.italic === true,
    underline: source.underline === true,
  };
  if (source.font !== undefined) normalized.font = source.font;
  if (source.size !== undefined) normalized.size = source.size;
  if (source.color !== undefined) normalized.color = source.color;
  return normalized;
}

/** A run of text sharing one set of character formatting. */
export class Run {
  text: string;
  formatting: RunFormatting;

  constructor(text = '', formatting?: RunFormatting) {
    this.text = text;
    this.formatting = normalizeFormatting(formatting);
  }

  /** Plain text of the run. */
  getText(): string {
    return this.text;
  }

  /** Replace the text of the run. */
  setText(text: string): this {
    this.text = text;
    return this;
  }

  /** Merge extra formatting into the run's formatting. */
  applyFormatting(formatting: RunFormatting): this {
    this.formatting = normalizeFormatting({ ...this.formatting, ...formatting });
    return this;
  }

  toJSON(): SerializedRun {
    return {
      type: 'run',
      text: this.text,
      formatting: { ...this.formatting },
    };
  }

  static fromJSON(data: SerializedRun | Run): Run {
    if (!data || typeof data !== 'object') {
      throw new TypeError('Run.fromJSON expects an object');
    }
    const text = typeof data.text === 'string' ? data.text : '';
    const formatting = (data as SerializedRun).formatting;
    return new Run(text, formatting);
  }
}

/** A paragraph: an ordered list of runs. */
export class Paragraph {
  runs: Run[];

  constructor(runs: Run[] = []) {
    this.runs = [...runs];
  }

  /** Concatenated text of all runs. */
  get text(): string {
    return this.runs.map((run) => run.text).join('');
  }

  /** Append a run and return it. */
  addRun(run: Run): Run {
    this.runs.push(run);
    return run;
  }

  /** Number of runs in the paragraph. */
  get runCount(): number {
    return this.runs.length;
  }

  toJSON(): SerializedParagraph {
    return {
      type: 'paragraph',
      runs: this.runs.map((run) => run.toJSON()),
    };
  }

  static fromJSON(data: SerializedParagraph | Paragraph): Paragraph {
    if (!data || typeof data !== 'object') {
      throw new TypeError('Paragraph.fromJSON expects an object');
    }
    const runs = Array.isArray(data.runs) ? data.runs : [];
    return new Paragraph(runs.map((run) => Run.fromJSON(run)));
  }
}

/** A heading: a paragraph with a level between 1 and 3. */
export class Heading extends Paragraph {
  level: HeadingLevel;

  constructor(level: HeadingLevel, runs: Run[] = []) {
    super(runs);
    if (!isHeadingLevel(level)) {
      throw new RangeError(
        `Heading level must be an integer between ${MIN_HEADING_LEVEL} and ${MAX_HEADING_LEVEL}, got ${String(level)}`,
      );
    }
    this.level = level;
  }

  /** Change the heading level; throws for levels outside 1-3. */
  setLevel(level: HeadingLevel): this {
    if (!isHeadingLevel(level)) {
      throw new RangeError(
        `Heading level must be an integer between ${MIN_HEADING_LEVEL} and ${MAX_HEADING_LEVEL}, got ${String(level)}`,
      );
    }
    this.level = level;
    return this;
  }

  toJSON(): SerializedHeading {
    return {
      type: 'heading',
      level: this.level,
      runs: this.runs.map((run) => run.toJSON()),
    };
  }

  static fromJSON(data: SerializedHeading | Heading): Heading {
    if (!data || typeof data !== 'object') {
      throw new TypeError('Heading.fromJSON expects an object');
    }
    const level = (data as SerializedHeading).level;
    if (!isHeadingLevel(level)) {
      throw new RangeError(
        `Heading level must be an integer between ${MIN_HEADING_LEVEL} and ${MAX_HEADING_LEVEL}, got ${String(level)}`,
      );
    }
    const runs = Array.isArray(data.runs) ? data.runs : [];
    return new Heading(level, runs.map((run) => Run.fromJSON(run)));
  }
}

// ============================================================================
// Extended document model: Lists, Tables, Images, Page Breaks
// ============================================================================

/** List numbering state: level, ordered/unordered, and start number. */
export interface ListNumbering {
  level: number;
  ordered: boolean;
  startNumber?: number;
}

/** JSON shape of a list item. */
export interface SerializedListItem {
  type: 'listItem';
  level: number;
  ordered: boolean;
  startNumber?: number;
  content: SerializedParagraph | SerializedHeading;
}

/** A list item in a bulleted or numbered list. */
export class ListItem {
  level: number;
  ordered: boolean;
  startNumber?: number;
  content: Paragraph | Heading;

  constructor(
    level: number,
    ordered: boolean,
    content: Paragraph | Heading,
    startNumber?: number,
  ) {
    if (level < 1) {
      throw new RangeError('ListItem level must be at least 1');
    }
    this.level = level;
    this.ordered = ordered;
    this.content = content;
    this.startNumber = startNumber;
  }

  toJSON(): SerializedListItem {
    return {
      type: 'listItem',
      level: this.level,
      ordered: this.ordered,
      startNumber: this.startNumber,
      content: this.content.toJSON() as SerializedParagraph | SerializedHeading,
    };
  }

  static fromJSON(data: SerializedListItem | ListItem): ListItem {
    if (!data || typeof data !== 'object') {
      throw new TypeError('ListItem.fromJSON expects an object');
    }
    const contentData = data.content;
    let content: Paragraph | Heading;
    if (contentData.type === 'heading') {
      content = Heading.fromJSON(contentData as SerializedHeading);
    } else {
      content = Paragraph.fromJSON(contentData as SerializedParagraph);
    }
    return new ListItem(
      data.level,
      data.ordered,
      content,
      data.startNumber,
    );
  }
}

/** JSON shape of a table cell. */
export interface SerializedTableCell {
  type: 'tableCell';
  colspan: number;
  rowspan: number;
  content: SerializedParagraph[];
}

/** A table cell with optional colspan and rowspan for merged cells. */
export class TableCell {
  colspan: number;
  rowspan: number;
  content: Paragraph[];

  constructor(colspan: number = 1, rowspan: number = 1, content: Paragraph[] = []) {
    if (colspan < 1) {
      throw new RangeError('TableCell colspan must be at least 1');
    }
    if (rowspan < 1) {
      throw new RangeError('TableCell rowspan must be at least 1');
    }
    this.colspan = colspan;
    this.rowspan = rowspan;
    this.content = [...content];
  }

  /** Get the text content of all paragraphs in the cell. */
  get text(): string {
    return this.content.map((p) => p.text).join(' ');
  }

  toJSON(): SerializedTableCell {
    return {
      type: 'tableCell',
      colspan: this.colspan,
      rowspan: this.rowspan,
      content: this.content.map((p) => p.toJSON()),
    };
  }

  static fromJSON(data: SerializedTableCell | TableCell): TableCell {
    if (!data || typeof data !== 'object') {
      throw new TypeError('TableCell.fromJSON expects an object');
    }
    const content = Array.isArray(data.content)
      ? data.content.map((c) => Paragraph.fromJSON(c))
      : [];
    return new TableCell(data.colspan, data.rowspan, content);
  }
}

/** JSON shape of a table row. */
export interface SerializedTableRow {
  type: 'tableRow';
  cells: SerializedTableCell[];
}

/** A table row containing cells. */
export class TableRow {
  cells: TableCell[];

  constructor(cells: TableCell[] = []) {
    this.cells = [...cells];
  }

  /** Get the number of columns (cells) in this row. */
  get columnCount(): number {
    return this.cells.length;
  }

  toJSON(): SerializedTableRow {
    return {
      type: 'tableRow',
      cells: this.cells.map((cell) => cell.toJSON()),
    };
  }

  static fromJSON(data: SerializedTableRow | TableRow): TableRow {
    if (!data || typeof data !== 'object') {
      throw new TypeError('TableRow.fromJSON expects an object');
    }
    const cells = Array.isArray(data.cells)
      ? data.cells.map((c) => TableCell.fromJSON(c))
      : [];
    return new TableRow(cells);
  }
}

/** JSON shape of a table. */
export interface SerializedTable {
  type: 'table';
  rows: SerializedTableRow[];
}

/** A table with rows and cells. */
export class Table {
  rows: TableRow[];

  constructor(rows: TableRow[] = []) {
    this.rows = [...rows];
  }

  /** Get the number of rows in the table. */
  get rowCount(): number {
    return this.rows.length;
  }

  /** Get the number of columns (max cells in any row). */
  get columnCount(): number {
    return this.rows.reduce((max, row) => Math.max(max, row.columnCount), 0);
  }

  /** Get cell at row and column index, accounting for colspan/rowspan. */
  getCell(row: number, col: number): TableCell | undefined {
    if (row < 0 || row >= this.rows.length) return undefined;
    const rowObj = this.rows[row];
    if (col < 0 || col >= rowObj.cells.length) return undefined;
    return rowObj.cells[col];
  }

  toJSON(): SerializedTable {
    return {
      type: 'table',
      rows: this.rows.map((row) => row.toJSON()),
    };
  }

  static fromJSON(data: SerializedTable | Table): Table {
    if (!data || typeof data !== 'object') {
      throw new TypeError('Table.fromJSON expects an object');
    }
    const rows = Array.isArray(data.rows)
      ? data.rows.map((r) => TableRow.fromJSON(r))
      : [];
    return new Table(rows);
  }
}

/** JSON shape of an image. */
export interface SerializedImage {
  type: 'image';
  src: string;
  alt?: string;
  width?: number;
  height?: number;
}

/** An image with src, alt text, and optional dimensions. */
export class Image {
  src: string;
  alt?: string;
  width?: number;
  height?: number;

  constructor(src: string, alt?: string, width?: number, height?: number) {
    if (!src || typeof src !== 'string') {
      throw new TypeError('Image src must be a non-empty string');
    }
    this.src = src;
    this.alt = alt;
    this.width = width;
    this.height = height;
  }

  toJSON(): SerializedImage {
    return {
      type: 'image',
      src: this.src,
      alt: this.alt,
      width: this.width,
      height: this.height,
    };
  }

  static fromJSON(data: SerializedImage | Image): Image {
    if (!data || typeof data !== 'object') {
      throw new TypeError('Image.fromJSON expects an object');
    }
    return new Image(data.src, data.alt, data.width, data.height);
  }
}

/** JSON shape of a page break. */
export interface SerializedPageBreak {
  type: 'pageBreak';
}

/** A page break element. */
export class PageBreak {
  toJSON(): SerializedPageBreak {
    return {
      type: 'pageBreak',
    };
  }

  static fromJSON(data: SerializedPageBreak | PageBreak): PageBreak {
    if (!data || typeof data !== 'object') {
      throw new TypeError('PageBreak.fromJSON expects an object');
    }
    return new PageBreak();
  }
}

/** Union type for all serializable document elements. */
export type DocumentElement =
  | Paragraph
  | Heading
  | ListItem
  | Table
  | TableRow
  | TableCell
  | Image
  | PageBreak;

/** Union type for all serialized document elements. */
export type SerializedDocumentElement =
  | SerializedParagraph
  | SerializedHeading
  | SerializedListItem
  | SerializedTable
  | SerializedTableRow
  | SerializedTableCell
  | SerializedImage
  | SerializedPageBreak;

/** JSON shape of a whole document. */
export interface SerializedDocument {
  type: 'document';
  elements: SerializedDocumentElement[];
}

/** A QuillDeck document: an ordered list of document elements. */
export class Document {
  elements: DocumentElement[];

  constructor(elements: DocumentElement[] = []) {
    this.elements = [...elements];
  }

  /** Append an element and return it. */
  add(element: DocumentElement): DocumentElement {
    this.elements.push(element);
    return element;
  }

  /** Number of elements in the document. */
  get elementCount(): number {
    return this.elements.length;
  }

  /** All headings in the document, in order. */
  get headings(): Heading[] {
    return this.elements.filter((el): el is Heading => el instanceof Heading);
  }

  toJSON(): SerializedDocument {
    return {
      type: 'document',
      elements: this.elements.map((el) => el.toJSON() as SerializedDocumentElement),
    };
  }

  static fromJSON(data: SerializedDocument | Document): Document {
    if (!data || typeof data !== 'object') {
      throw new TypeError('Document.fromJSON expects an object');
    }
    const elements = Array.isArray(data.elements) ? data.elements : [];
    return new Document(elements.map((el) => deserializeElement(el)));
  }
}

function deserializeElement(data: SerializedDocumentElement): DocumentElement {
  switch (data.type) {
    case 'heading':
      return Heading.fromJSON(data);
    case 'listItem':
      return ListItem.fromJSON(data);
    case 'table':
      return Table.fromJSON(data);
    case 'tableRow':
      return TableRow.fromJSON(data);
    case 'tableCell':
      return TableCell.fromJSON(data);
    case 'image':
      return Image.fromJSON(data);
    case 'pageBreak':
      return PageBreak.fromJSON(data);
    case 'paragraph':
    default:
      return Paragraph.fromJSON(data as SerializedParagraph);
  }
}