/**
 * XLSX Export Tests (US00215).
 * Tests for exporting workbooks as XLSX files with formulas, styles, and shared strings.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { XLSXWriter, writeXLSX } from '../../src/io/xlsx-writer.mjs';
import { SharedStringTable } from '../../src/io/xlsx-shared-strings.mjs';
import { Stylesheet, createDefaultStylesheet } from '../../src/io/xlsx-styles.mjs';
import { Workbook } from '../../src/grid/workbook.mjs';
import { Cell } from '../../src/grid/cell.mjs';
import { readXLSX } from '../../src/io/xlsx.ts';
import { createZip } from '../../src/sheets/xlsx.mjs';
import { ErrorType, ErrorValue, divZero, refError, nameError, valueError, naError } from '../../src/formula/errors.mjs';

const TEST_DIR = join(tmpdir(), 'gridsight-xlsx-export-test');

function ensureTestDir() {
  if (!existsSync(TEST_DIR)) {
    mkdirSync(TEST_DIR, { recursive: true });
  }
}

function cleanupTestDir() {
  if (existsSync(TEST_DIR)) {
    rmSync(TEST_DIR, { recursive: true, force: true });
  }
}

function createTestWorkbook() {
  const wb = new Workbook('Test Workbook');
  const sheet1 = wb.getActiveSheet();
  sheet1.name = 'Sheet1';

  // Add various cell types
  sheet1.setCell(0, 0, 'Hello World');           // String
  sheet1.setCell(0, 1, 42);                       // Number
  sheet1.setCell(0, 2, 3.14159);                  // Float
  sheet1.setCell(0, 3, true);                     // Boolean
  sheet1.setCell(0, 4, new Date('2024-01-15'));   // Date

  // Formula with cached value
  sheet1.setFormula(1, 0, '=A1+B1', { numberFormat: '0.00' });
  sheet1.getCell(1, 0).computedValue = 45.14159;

  // Currency format
  sheet1.setCell(2, 0, 1234.56, { numberFormat: '$#,##0.00' });

  // Percentage format
  sheet1.setCell(3, 0, 0.125, { numberFormat: '0.00%' });

  // Error value
  sheet1.setCell(4, 0, '#DIV/0!');

  // Duplicate strings (should be deduplicated)
  sheet1.setCell(5, 0, 'Duplicate');
  sheet1.setCell(5, 1, 'Duplicate');
  sheet1.setCell(6, 0, 'Duplicate');

  // Add second sheet
  const sheet2 = wb.addSheet('Sheet2');
  sheet2.setCell(0, 0, 'Sheet2 Data');
  sheet2.setCell(1, 0, 100);
  sheet2.setFormula(2, 0, '=A1*2');
  sheet2.getCell(2, 0).computedValue = 200;

  // Add third sheet
  const sheet3 = wb.addSheet('Sheet3');
  sheet3.setCell(0, 0, 'Third Sheet');

  return wb;
}

describe('XLSX Export - SharedStringTable', () => {
  it('should deduplicate strings', () => {
    const table = new SharedStringTable();
    const idx1 = table.add('Hello');
    const idx2 = table.add('World');
    const idx3 = table.add('Hello'); // Duplicate

    assert.strictEqual(idx1, 0);
    assert.strictEqual(idx2, 1);
    assert.strictEqual(idx3, 0); // Should return same index
    assert.strictEqual(table.count, 2);
  });

  it('should generate correct XML', () => {
    const table = new SharedStringTable();
    table.add('Hello');
    table.add('World');
    table.add('Test & <special> chars');

    const xml = table.toXml();
    assert.ok(xml.includes('<sst'));
    assert.ok(xml.includes('count="3"'));
    assert.ok(xml.includes('uniqueCount="3"'));
    assert.ok(xml.includes('<si><t xml:space="preserve">Hello</t></si>'));
    assert.ok(xml.includes('<si><t xml:space="preserve">World</t></si>'));
    assert.ok(xml.includes('Test &amp; &lt;special&gt; chars'));
  });

  it('should handle empty table', () => {
    const table = new SharedStringTable();
    const xml = table.toXml();
    assert.ok(xml.includes('count="0"'));
    assert.ok(xml.includes('uniqueCount="0"'));
  });
});

describe('XLSX Export - Stylesheet', () => {
  it('should create default stylesheet', () => {
    const stylesheet = createDefaultStylesheet();
    const xml = stylesheet.toXml();

    assert.ok(xml.includes('<styleSheet'));
    assert.ok(xml.includes('<numFmts'));
    assert.ok(xml.includes('<fonts'));
    assert.ok(xml.includes('<fills'));
    assert.ok(xml.includes('<borders'));
    assert.ok(xml.includes('<cellXfs'));
    assert.ok(xml.includes('<cellStyles'));
  });

  it('should map built-in number formats', () => {
    const stylesheet = new Stylesheet();
    const id1 = stylesheet.getNumberFormatId('0.00');
    const id2 = stylesheet.getNumberFormatId('$#,##0.00');
    const id3 = stylesheet.getNumberFormatId('0.00%');

    // These are built-in format IDs
    assert.ok(id1 > 0);
    assert.ok(id2 > 0);
    assert.ok(id3 > 0);
  });

  it('should create custom format IDs for unknown formats', () => {
    const stylesheet = new Stylesheet();
    const id1 = stylesheet.getNumberFormatId('CUSTOM_FORMAT');
    const id2 = stylesheet.getNumberFormatId('CUSTOM_FORMAT'); // Should reuse

    assert.strictEqual(id1, 164);
    assert.strictEqual(id2, 164); // Same ID for same format
  });

  it('should generate style ID for cell format', () => {
    const stylesheet = createDefaultStylesheet();
    const styleId = stylesheet.getStyleIdForCell({
      numberFormat: '$#,##0.00',
      fontName: 'Arial',
      fontSize: 12,
      bold: true,
      backgroundColor: 'FFFF0000',
    });

    assert.ok(styleId > 0);
  });

  it('should return 0 for null format', () => {
    const stylesheet = createDefaultStylesheet();
    const styleId = stylesheet.getStyleIdForCell(null);
    assert.strictEqual(styleId, 0);
  });
});

describe('XLSX Export - XLSXWriter', () => {
  let testWorkbook;

  before(() => {
    ensureTestDir();
    testWorkbook = createTestWorkbook();
  });

  after(() => {
    cleanupTestDir();
  });

  it('should write XLSX file', () => {
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);

    assert.ok(Buffer.isBuffer(buffer));
    assert.ok(buffer.length > 0);

    // Verify it's a valid zip by checking signature
    assert.strictEqual(buffer.readUInt32LE(0), 0x04034b50); // Local file header signature
  });

  it('should write file to disk', () => {
    const outputPath = join(TEST_DIR, 'test-output.xlsx');
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);
    writeFileSync(outputPath, buffer);

    assert.ok(existsSync(outputPath));
    const stats = statSync(outputPath);
    assert.ok(stats.size > 0);
  });

  it('should export workbook with formulas and cached values', () => {
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);

    // Parse the XLSX to verify content
    const workbook = readXLSX(buffer);

    assert.strictEqual(workbook.sheets.length, 3);
    assert.strictEqual(workbook.sheets[0].name, 'Sheet1');
    assert.strictEqual(workbook.sheets[1].name, 'Sheet2');
    assert.strictEqual(workbook.sheets[2].name, 'Sheet3');

    // Check formula cell (B2 = A1+B1)
    const formulaCell = workbook.sheets[0].getCell('A2');
    assert.ok(formulaCell);
    assert.strictEqual(formulaCell.formula, 'A1+B1');
    assert.ok(typeof formulaCell.cachedValue === 'number');
  });

  it('should export with shared strings deduplicated', () => {
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);
    const workbook = readXLSX(buffer);

    // "Duplicate" appears 3 times but should be one shared string entry
    const sharedStrings = workbook.sharedStrings;
    const duplicateCount = sharedStrings.filter(s => s === 'Duplicate').length;
    assert.strictEqual(duplicateCount, 1);
  });

  it('should export currency format', () => {
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);
    const workbook = readXLSX(buffer);

    // Check currency cell (A3)
    const currencyCell = workbook.sheets[0].getCell('A3');
    assert.ok(currencyCell);
    assert.ok(currencyCell.numberFormat);
    assert.ok(currencyCell.numberFormat.includes('$'));
  });

  it('should export percentage format', () => {
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);
    const workbook = readXLSX(buffer);

    // Check percentage cell (A4)
    const pctCell = workbook.sheets[0].getCell('A4');
    assert.ok(pctCell);
    assert.ok(pctCell.numberFormat);
    assert.ok(pctCell.numberFormat.includes('%'));
  });

  it('should export error values', () => {
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);
    const workbook = readXLSX(buffer);

    // Check error cell (A5)
    const errorCell = workbook.sheets[0].getCell('A5');
    assert.ok(errorCell);
    assert.strictEqual(errorCell.type, 'e');
  });

  it('should export multiple sheets correctly', () => {
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);
    const workbook = readXLSX(buffer);

    // Should have exactly 3 sheets
    assert.strictEqual(workbook.sheets.length, 3);

    // Sheet1 data
    assert.strictEqual(workbook.sheets[0].name, 'Sheet1');
    assert.ok(workbook.sheets[0].getCell('A1'));
    assert.strictEqual(workbook.sheets[0].getCell('A1').value, 'Hello World');

    // Sheet2 data
    assert.strictEqual(workbook.sheets[1].name, 'Sheet2');
    assert.ok(workbook.sheets[1].getCell('A1'));
    assert.strictEqual(workbook.sheets[1].getCell('A1').value, 'Sheet2 Data');

    // Sheet3 data
    assert.strictEqual(workbook.sheets[2].name, 'Sheet3');
    assert.ok(workbook.sheets[2].getCell('A1'));
    assert.strictEqual(workbook.sheets[2].getCell('A1').value, 'Third Sheet');
  });

  it('should round-trip import/export preserving data', () => {
    // Write original
    const writer = new XLSXWriter();
    const buffer = writer.write(testWorkbook);

    // Read back
    const imported = readXLSX(buffer);

    // Verify key data preserved
    assert.strictEqual(imported.sheets.length, 3);
    assert.strictEqual(imported.sheets[0].name, 'Sheet1');
    assert.strictEqual(imported.sheets[0].getCell('A1').value, 'Hello World');
    assert.strictEqual(imported.sheets[0].getCell('B1').value, 42);
    assert.strictEqual(imported.sheets[0].getCell('C1').value, 3.14159);
    assert.strictEqual(imported.sheets[0].getCell('D1').value, true);

    // Formula preserved
    const formulaCell = imported.sheets[0].getCell('A2');
    assert.ok(formulaCell);
    assert.strictEqual(formulaCell.formula, 'A1+B1');

    // Currency format preserved
    const currencyCell = imported.sheets[0].getCell('A3');
    assert.ok(currencyCell.numberFormat);
    assert.ok(currencyCell.numberFormat.includes('$'));

    // Percentage format preserved
    const pctCell = imported.sheets[0].getCell('A4');
    assert.ok(pctCell.numberFormat);
    assert.ok(pctCell.numberFormat.includes('%'));
  });

  it('should handle empty workbook', () => {
    const wb = new Workbook('Empty');
    const writer = new XLSXWriter();
    const buffer = writer.write(wb);

    assert.ok(buffer.length > 0);
    const imported = readXLSX(buffer);
    assert.strictEqual(imported.sheets.length, 1);
  });

  it('should handle cells with only formatting', () => {
    const wb = new Workbook('Format Test');
    const sheet = wb.getActiveSheet();
    sheet.setCell(0, 0, '', { numberFormat: '$#,##0.00', bold: true });

    const writer = new XLSXWriter();
    const buffer = writer.write(wb);
    const imported = readXLSX(buffer);

    const cell = imported.sheets[0].getCell('A1');
    assert.ok(cell);
    assert.ok(cell.numberFormat);
    assert.ok(cell.numberFormat.includes('$'));
  });
});

describe('XLSX Export - writeXLSX convenience function', () => {
  it('should work as a convenience function', () => {
    const wb = new Workbook('Convenience Test');
    const sheet = wb.getActiveSheet();
    sheet.setCell(0, 0, 'Test');

    const buffer = writeXLSX(wb);
    assert.ok(Buffer.isBuffer(buffer));
    assert.ok(buffer.length > 0);

    const imported = readXLSX(buffer);
    assert.strictEqual(imported.sheets[0].getCell('A1').value, 'Test');
  });
});

describe('XLSX Export - Edge cases', () => {
  it('should handle special XML characters in strings', () => {
    const wb = new Workbook('Special Chars');
    const sheet = wb.getActiveSheet();
    sheet.setCell(0, 0, 'A & B < C > D "quotes" \'apostrophe\'');

    const writer = new XLSXWriter();
    const buffer = writer.write(wb);
    const imported = readXLSX(buffer);

    assert.strictEqual(imported.sheets[0].getCell('A1').value, 'A & B < C > D "quotes" \'apostrophe\'');
  });

  it('should handle very long strings', () => {
    const wb = new Workbook('Long String');
    const sheet = wb.getActiveSheet();
    const longStr = 'x'.repeat(10000);
    sheet.setCell(0, 0, longStr);

    const writer = new XLSXWriter();
    const buffer = writer.write(wb);
    const imported = readXLSX(buffer);

    assert.strictEqual(imported.sheets[0].getCell('A1').value, longStr);
  });

  it('should handle many sheets', () => {
    const wb = new Workbook('Many Sheets');
    // First sheet is created by default as 'Sheet1'
    wb.getActiveSheet().setCell(0, 0, 'Data 0');
    for (let i = 1; i < 10; i++) {
      const sheet = wb.addSheet(`Sheet${i + 1}`);
      sheet.setCell(0, 0, `Data ${i}`);
    }

    const writer = new XLSXWriter();
    const buffer = writer.write(wb);
    const imported = readXLSX(buffer);

    assert.strictEqual(imported.sheets.length, 10); // 1 default + 9 added
    for (let i = 0; i < 10; i++) {
      assert.strictEqual(imported.sheets[i].name, `Sheet${i + 1}`);
      assert.strictEqual(imported.sheets[i].getCell('A1').value, `Data ${i}`);
    }
  });

  it('should handle date values correctly', () => {
    const wb = new Workbook('Date Test');
    const sheet = wb.getActiveSheet();
    const testDate = new Date('2024-06-15T12:30:00');
    sheet.setCell(0, 0, testDate, { numberFormat: 'yyyy-mm-dd' });

    const writer = new XLSXWriter();
    const buffer = writer.write(wb);
    const imported = readXLSX(buffer);

    const cell = imported.sheets[0].getCell('A1');
    assert.ok(cell);
    assert.ok(cell.value instanceof Date || typeof cell.value === 'number');
  });

  it('should handle boolean values', () => {
    const wb = new Workbook('Boolean Test');
    const sheet = wb.getActiveSheet();
    sheet.setCell(0, 0, true);
    sheet.setCell(1, 0, false);

    const writer = new XLSXWriter();
    const buffer = writer.write(wb);
    const imported = readXLSX(buffer);

    assert.strictEqual(imported.sheets[0].getCell('A1').value, true);
    assert.strictEqual(imported.sheets[0].getCell('A2').value, false);
  });
});