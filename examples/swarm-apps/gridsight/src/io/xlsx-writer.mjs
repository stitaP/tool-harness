/**
 * XLSX Writer for GridSight (US00215).
 * Creates Office Open XML package (zip) with workbook, sheets, shared strings, and styles.
 */

import { createZip } from '../sheets/xlsx.mjs';
import { SharedStringTable } from './xlsx-shared-strings.mjs';
import { Stylesheet, createDefaultStylesheet } from './xlsx-styles.mjs';
import { indexToCol } from '../formula/evaluator.mjs';
import { Workbook as GridWorkbook } from '../grid/workbook.mjs';
import { Cell } from '../grid/cell.mjs';
import { ErrorType, isError } from '../formula/errors.mjs';

const XML_ENTITIES = {
  amp: '&amp;',
  lt: '&lt;',
  gt: '&gt;',
  quot: '&quot;',
  apos: '&apos;',
};

function escapeXml(value) {
  return String(value)
    .replace(/&/g, XML_ENTITIES.amp)
    .replace(/</g, XML_ENTITIES.lt)
    .replace(/>/g, XML_ENTITIES.gt)
    .replace(/"/g, XML_ENTITIES.quot)
    .replace(/'/g, XML_ENTITIES.apos);
}

/**
 * Convert a cell value to its XLSX representation.
 * @param {Cell} cell - The cell to convert
 * @param {SharedStringTable} sharedStrings - Shared string table
 * @param {Stylesheet} stylesheet - Stylesheet for formatting
 * @returns {Object} Cell XML data { ref, xml, type, styleIndex, sharedStringIndex, formula, cachedValue }
 */
function cellToXmlData(cell, sharedStrings, stylesheet) {
  const ref = `${indexToCol(cell.col)}${cell.row + 1}`;
  const value = cell.value;
  const formula = cell.formula;
  const format = cell.format;

  // Determine style index
  const styleIndex = format ? stylesheet.getStyleIdForCell(format) : 0;

  // Handle formula cells
  if (formula && formula.startsWith('=')) {
    const formulaText = formula.slice(1); // Remove leading '='
    const cachedValue = cell.computedValue;

    // Determine cached value type and format
    let type = 'n';
    let vValue = '';
    let sharedStringIndex = undefined;

    if (isError(cachedValue)) {
      type = 'e';
      vValue = errorToCode(cachedValue);
    } else if (typeof cachedValue === 'number' && Number.isFinite(cachedValue)) {
      type = 'n';
      vValue = String(cachedValue);
    } else if (typeof cachedValue === 'boolean') {
      type = 'b';
      vValue = cachedValue ? '1' : '0';
    } else if (cachedValue instanceof Date) {
      type = 'n';
      vValue = String(dateToExcelSerial(cachedValue));
    } else if (typeof cachedValue === 'string') {
      type = 's';
      sharedStringIndex = sharedStrings.add(cachedValue);
      vValue = String(sharedStringIndex);
    } else if (cachedValue === null || cachedValue === undefined || cachedValue === '') {
      type = 'n';
      vValue = '0';
    } else {
      type = 's';
      sharedStringIndex = sharedStrings.add(String(cachedValue));
      vValue = String(sharedStringIndex);
    }

    const styleAttr = styleIndex > 0 ? ` s="${styleIndex}"` : '';
    const formulaXml = `<f>${escapeXml(formulaText)}</f>`;
    const valueXml = vValue !== '' ? `<v>${escapeXml(vValue)}</v>` : '';

    let cellXml = `<c r="${ref}"${styleAttr} t="${type}">${formulaXml}${valueXml}</c>`;

    return { ref, xml: cellXml, type, styleIndex, sharedStringIndex, formula: formulaText, cachedValue: vValue };
  }

  // Handle non-formula cells
  let type = 'n';
  let vValue = '';
  let sharedStringIndex = undefined;

  if (value === null || value === undefined || value === '') {
    // Empty cell - only write if there's a style or formula
    if (styleIndex === 0 && !formula) {
      return { ref, xml: '', type: 'empty', styleIndex, sharedStringIndex, formula: null, cachedValue: null };
    }
    type = 'n';
    vValue = '0';
  } else if (isError(value)) {
    type = 'e';
    vValue = errorToCode(value);
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    type = 'n';
    vValue = String(value);
  } else if (typeof value === 'boolean') {
    type = 'b';
    vValue = value ? '1' : '0';
  } else if (value instanceof Date) {
    type = 'n';
    vValue = String(dateToExcelSerial(value));
  } else if (typeof value === 'string') {
    type = 's';
    sharedStringIndex = sharedStrings.add(value);
    vValue = String(sharedStringIndex);
  } else {
    type = 's';
    sharedStringIndex = sharedStrings.add(String(value));
    vValue = String(sharedStringIndex);
  }

  const styleAttr = styleIndex > 0 ? ` s="${styleIndex}"` : '';
  const valueXml = vValue !== '' ? `<v>${escapeXml(vValue)}</v>` : '';
  const typeAttr = type !== 'n' ? ` t="${type}"` : '';

  let cellXml = `<c r="${ref}"${styleAttr}${typeAttr}>${valueXml}</c>`;

  return { ref, xml: cellXml, type, styleIndex, sharedStringIndex, formula: null, cachedValue: vValue };
}

/**
 * Convert error value to Excel error code.
 * @param {string|ErrorValue} error - Error value
 * @returns {number} Excel error code
 */
function errorToCode(error) {
  const errorStr = error instanceof Error ? error.message : String(error);
  switch (errorStr) {
    case '#DIV/0!': return 7;
    case '#REF!': return 4;
    case '#NAME?': return 5;
    case '#VALUE!': return 15;
    case '#N/A': return 42;
    case '#CYCLE!': return 1;
    case '#SPILL!': return 8;
    default: return 0;
  }
}

/**
 * Convert JavaScript Date to Excel serial number.
 * @param {Date} date - Date to convert
 * @returns {number} Excel serial number
 */
function dateToExcelSerial(date) {
  // Excel epoch: 1900-01-01 (but Excel incorrectly treats 1900 as leap year)
  // Using 1899-12-30 as base for correct conversion
  const epoch = new Date(Date.UTC(1899, 11, 30));
  const diff = date.getTime() - epoch.getTime();
  return diff / 86400000;
}

/**
 * Write a worksheet XML.
 * @param {GridWorkbook} workbook - GridSight workbook
 * @param {string} sheetId - Sheet ID
 * @param {SharedStringTable} sharedStrings - Shared string table
 * @param {Stylesheet} stylesheet - Stylesheet
 * @returns {string} Worksheet XML
 */
function writeWorksheet(workbook, sheetId, sharedStrings, stylesheet) {
  const sheet = workbook.getSheet(sheetId);
  if (!sheet) return '';

  const cells = sheet.getAllCells();
  const rows = new Map();

  for (const [key, cell] of cells) {
    const [rowStr, colStr] = key.split(',');
    const row = parseInt(rowStr, 10);
    const col = parseInt(colStr, 10);

    // Create a cell-like object with row/col for cellToXmlData
    const cellData = {
      row,
      col,
      value: cell.value,
      formula: cell.formula,
      format: cell.format,
      computedValue: cell.computedValue,
    };

    const xmlData = cellToXmlData(cellData, sharedStrings, stylesheet);
    if (!xmlData.xml) continue;

    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push(xmlData.xml);
  }

  const rowXml = [...rows.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([row, cells]) => `<row r="${row + 1}">${cells.join('')}</row>`)
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
}

/**
 * XLSXWriter class for exporting GridSight workbooks to XLSX format.
 */
export class XLSXWriter {
  constructor(options = {}) {
    this.stylesheet = options.stylesheet || createDefaultStylesheet();
  }

  /**
   * Write a workbook to XLSX format.
   * @param {GridWorkbook} workbook - GridSight workbook to export
   * @returns {Buffer} XLSX file as Buffer
   */
  write(workbook) {
    const sharedStrings = new SharedStringTable();
    const sheets = workbook.getSheets();

    // First pass: collect all strings from all cells
    for (const sheet of sheets) {
      for (const [key, cell] of sheet.getAllCells()) {
        const value = cell.value;
        const computedValue = cell.computedValue;

        // Add raw string values
        if (typeof value === 'string' && value && !value.startsWith('=')) {
          sharedStrings.add(value);
        }

        // Add computed string values (for formula results)
        if (computedValue !== undefined && computedValue !== null && typeof computedValue === 'string') {
          sharedStrings.add(computedValue);
        }

        // Add formula cached values if they're strings
        if (cell.formula && cell.formula.startsWith('=')) {
          if (typeof computedValue === 'string') {
            sharedStrings.add(computedValue);
          }
        }
      }
    }

    // Second pass: write worksheets to generate all style IDs
    const sheetXmls = [];
    sheets.forEach((sheet, index) => {
      const sheetXml = writeWorksheet(workbook, sheet.id, sharedStrings, this.stylesheet);
      sheetXmls.push({ name: `xl/worksheets/sheet${index + 1}.xml`, data: sheetXml });
    });

    // Build entries for the zip
    const entries = [];

    // [Content_Types].xml
    const contentTypes = this.buildContentTypes(sheets.length, sharedStrings.count > 0);
    entries.push({ name: '[Content_Types].xml', data: contentTypes });

    // _rels/.rels
    const rootRels = this.buildRootRelationships();
    entries.push({ name: '_rels/.rels', data: rootRels });

    // xl/workbook.xml
    const workbookXml = this.buildWorkbookXml(sheets);
    entries.push({ name: 'xl/workbook.xml', data: workbookXml });

    // xl/_rels/workbook.xml.rels
    const workbookRels = this.buildWorkbookRelationships(sheets.length, sharedStrings.count > 0);
    entries.push({ name: 'xl/_rels/workbook.xml.rels', data: workbookRels });

    // xl/sharedStrings.xml (if needed)
    if (sharedStrings.count > 0) {
      entries.push({ name: 'xl/sharedStrings.xml', data: sharedStrings.toXml() });
    }

    // xl/styles.xml (after worksheets so all style IDs are registered)
    entries.push({ name: 'xl/styles.xml', data: this.stylesheet.toXml() });

    // Worksheets
    entries.push(...sheetXmls);

    return createZip(entries);
  }

  /**
   * Build [Content_Types].xml
   */
  buildContentTypes(sheetCount, hasSharedStrings) {
    const overrides = [
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    ];

    for (let i = 1; i <= sheetCount; i++) {
      overrides.push(`<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    }

    if (hasSharedStrings) {
      overrides.push('<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>');
    }

    overrides.push('<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
${overrides.join('\n')}
</Types>`;
  }

  /**
   * Build _rels/.rels
   */
  buildRootRelationships() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
  }

  /**
   * Build xl/workbook.xml
   */
  buildWorkbookXml(sheets) {
    const sheetXmls = sheets.map((sheet, i) =>
      `<sheet name="${escapeXml(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    ).join('\n');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>
${sheetXmls}
</sheets>
</workbook>`;
  }

  /**
   * Build xl/_rels/workbook.xml.rels
   */
  buildWorkbookRelationships(sheetCount, hasSharedStrings) {
    const relationships = [];

    // Worksheet relationships
    for (let i = 1; i <= sheetCount; i++) {
      relationships.push(
        `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`
      );
    }

    // Shared strings relationship
    let nextId = sheetCount + 1;
    if (hasSharedStrings) {
      relationships.push(
        `<Relationship Id="rId${nextId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`
      );
      nextId++;
    }

    // Styles relationship
    relationships.push(
      `<Relationship Id="rId${nextId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    );

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${relationships.join('\n')}
</Relationships>`;
  }
}

/**
 * Convenience function to write a workbook to XLSX.
 * @param {GridWorkbook} workbook - GridSight workbook
 * @param {Object} options - Writer options
 * @returns {Buffer} XLSX file as Buffer
 */
export function writeXLSX(workbook, options = {}) {
  const writer = new XLSXWriter(options);
  return writer.write(workbook);
}

export default XLSXWriter;