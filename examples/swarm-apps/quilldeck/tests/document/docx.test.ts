/**
 * US0388: .docx import/export round-trip tests
 *
 * Tests for:
 * - Round-trip: create model with heading 1, paragraph, 2x2 table, image -> export .docx -> import -> verify
 * - Export .docx of simple document and verify generated XML contains expected tags
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Document,
  Paragraph,
  Run,
  Heading,
  Table,
  TableRow,
  TableCell,
  Image,
} from '../../src/document/model.ts';

// Import the docx module
let parseDocx: any;
let serializeDocx: any;

// Try to import the docx module
try {
  // Use dynamic import for ES modules
  const docxModule = await import('../../src/document/docx.ts');
  parseDocx = docxModule.parseDocx;
  serializeDocx = docxModule.serializeDocx;
} catch (e) {
  console.log('jszip not available, docx tests will fail');
}

test('US0388: serializeDocx should export a simple document with heading and paragraph', async () => {
  const doc = new Document([
    new Heading(1, [new Run('Document Title')]),
    new Paragraph([new Run('This is a paragraph.')]),
  ]);

  const buffer = await serializeDocx(doc);
  assert.ok(
    buffer instanceof Buffer || buffer instanceof Uint8Array,
    'should return a buffer',
  );
  assert.ok(buffer.length > 0, 'buffer should not be empty');
});

test('US0388: serializeDocx should export document with 2x2 table', async () => {
  const doc = new Document([
    new Paragraph([new Run('Table below:')]),
    new Table([
      new TableRow([
        new TableCell(1, 1, [new Paragraph([new Run('Cell 1,1')])]),
        new TableCell(1, 1, [new Paragraph([new Run('Cell 1,2')])]),
      ]),
      new TableRow([
        new TableCell(1, 1, [new Paragraph([new Run('Cell 2,1')])]),
        new TableCell(1, 1, [new Paragraph([new Run('Cell 2,2')])]),
      ]),
    ]),
  ]);

  const buffer = await serializeDocx(doc);
  assert.ok(buffer.length > 0, 'buffer should not be empty');
});

test('US0388: serializeDocx should export document with image', async () => {
  // Create a simple 1x1 PNG image (minimal valid PNG)
  const imageBytes = new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a, // PNG signature
    0x00,
    0x00,
    0x00,
    0x0d, // IHDR length
    0x49,
    0x48,
    0x44,
    0x52, // IHDR
    0x00,
    0x00,
    0x00,
    0x01, // width = 1
    0x00,
    0x00,
    0x00,
    0x01, // height = 1
    0x08,
    0x02, // bit depth = 8, color type = 2 (RGB)
    0x00,
    0x00,
    0x00, // compression, filter, interlace
    0x90,
    0x77,
    0x53,
    0xde, // CRC
    0x00,
    0x00,
    0x00,
    0x0c, // IDAT length
    0x49,
    0x44,
    0x41,
    0x54, // IDAT
    0x08,
    0xd7,
    0x63,
    0xf8,
    0xff,
    0xff,
    0xff,
    0x00,
    0x05,
    0xfe,
    0x02,
    0xfe, // compressed data
    0xdc,
    0xcc,
    0x59,
    0xe7, // CRC
    0x00,
    0x00,
    0x00,
    0x00, // IEND length
    0x49,
    0x45,
    0x4e,
    0x44, // IEND
    0xae,
    0x42,
    0x60,
    0x82, // CRC
  ]);

  const doc = new Document([
    new Image('test-image.png', 'Test image', 100, 100),
  ]);
  // Set the blob for export
  doc.elements[0].blob = imageBytes;

  const buffer = await serializeDocx(doc);
  assert.ok(buffer.length > 0, 'buffer should not be empty');
});

test('US0388: parseDocx should import a simple .docx with heading and paragraph', async () => {
  // First create and export a document
  const original = new Document([
    new Heading(1, [new Run('Test Heading')]),
    new Paragraph([new Run('Test paragraph content.')]),
  ]);

  const buffer = await serializeDocx(original);
  const imported = await parseDocx(buffer);

  assert.equal(imported.elements.length, 2, 'should have 2 elements');
  assert.ok(
    imported.elements[0] instanceof Heading,
    'first element should be Heading',
  );
  assert.equal(
    (imported.elements[0] as Heading).level,
    1,
    'heading level should be 1',
  );
  assert.equal(
    imported.elements[0].text,
    'Test Heading',
    'heading text should match',
  );

  assert.ok(
    imported.elements[1] instanceof Paragraph,
    'second element should be Paragraph',
  );
  assert.equal(
    imported.elements[1].text,
    'Test paragraph content.',
    'paragraph text should match',
  );
});

test('US0388: parseDocx should import document with 2x2 table', async () => {
  const original = new Document([
    new Table([
      new TableRow([
        new TableCell(1, 1, [new Paragraph([new Run('A1')])]),
        new TableCell(1, 1, [new Paragraph([new Run('A2')])]),
      ]),
      new TableRow([
        new TableCell(1, 1, [new Paragraph([new Run('B1')])]),
        new TableCell(1, 1, [new Paragraph([new Run('B2')])]),
      ]),
    ]),
  ]);

  const buffer = await serializeDocx(original);
  const imported = await parseDocx(buffer);

  assert.ok(
    imported.elements[0] instanceof Table,
    'first element should be Table',
  );
  const table = imported.elements[0] as Table;
  assert.equal(table.rowCount, 2, 'table should have 2 rows');
  assert.equal(table.columnCount, 2, 'table should have 2 columns');
});

test('US0388: round-trip heading, paragraph, table, and image', async () => {
  // Create a simple 1x1 PNG image (minimal valid PNG)
  const imageBytes = new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a, // PNG signature
    0x00,
    0x00,
    0x00,
    0x0d, // IHDR length
    0x49,
    0x48,
    0x44,
    0x52, // IHDR
    0x00,
    0x00,
    0x00,
    0x01, // width = 1
    0x00,
    0x00,
    0x00,
    0x01, // height = 1
    0x08,
    0x02, // bit depth = 8, color type = 2 (RGB)
    0x00,
    0x00,
    0x00, // compression, filter, interlace
    0x90,
    0x77,
    0x53,
    0xde, // CRC
    0x00,
    0x00,
    0x00,
    0x0c, // IDAT length
    0x49,
    0x44,
    0x41,
    0x54, // IDAT
    0x08,
    0xd7,
    0x63,
    0xf8,
    0xff,
    0xff,
    0xff,
    0x00,
    0x05,
    0xfe,
    0x02,
    0xfe, // compressed data
    0xdc,
    0xcc,
    0x59,
    0xe7, // CRC
    0x00,
    0x00,
    0x00,
    0x00, // IEND length
    0x49,
    0x45,
    0x4e,
    0x44, // IEND
    0xae,
    0x42,
    0x60,
    0x82, // CRC
  ]);

  // Create a document with all element types
  const original = new Document([
    new Heading(1, [new Run('Main Title')]),
    new Paragraph([new Run('Introduction paragraph.')]),
    new Table([
      new TableRow([
        new TableCell(1, 1, [new Paragraph([new Run('Header 1')])]),
        new TableCell(1, 1, [new Paragraph([new Run('Header 2')])]),
      ]),
      new TableRow([
        new TableCell(1, 1, [new Paragraph([new Run('Data 1')])]),
        new TableCell(1, 1, [new Paragraph([new Run('Data 2')])]),
      ]),
    ]),
    new Image('test-image.png', 'Test image', 100, 100),
  ]);
  // Set the blob for export
  original.elements[3].blob = imageBytes;

  // Export and re-import
  const buffer = await serializeDocx(original);
  const imported = await parseDocx(buffer);

  // Verify structure
  assert.equal(imported.elements.length, 4, 'should have 4 elements');

  // Verify heading
  assert.ok(
    imported.elements[0] instanceof Heading,
    'element 0 should be Heading',
  );
  assert.equal(
    (imported.elements[0] as Heading).level,
    1,
    'heading level should be 1',
  );
  assert.equal(
    imported.elements[0].text,
    'Main Title',
    'heading text should match',
  );

  // Verify paragraph
  assert.ok(
    imported.elements[1] instanceof Paragraph,
    'element 1 should be Paragraph',
  );
  assert.equal(
    imported.elements[1].text,
    'Introduction paragraph.',
    'paragraph text should match',
  );

  // Verify table
  assert.ok(imported.elements[2] instanceof Table, 'element 2 should be Table');
  const table = imported.elements[2] as Table;
  assert.equal(table.rowCount, 2, 'table should have 2 rows');
  assert.equal(table.columnCount, 2, 'table should have 2 columns');

  // Verify table cell content
  const cell00 = table.getCell(0, 0);
  assert.ok(cell00, 'cell 0,0 should exist');
  assert.equal(cell00?.text, 'Header 1', 'cell 0,0 text should match');

  const cell11 = table.getCell(1, 1);
  assert.ok(cell11, 'cell 1,1 should exist');
  assert.equal(cell11?.text, 'Data 2', 'cell 1,1 text should match');
});

test('US0388: parseDocx should import document with multiple heading levels', async () => {
  const original = new Document([
    new Heading(1, [new Run('Chapter 1')]),
    new Heading(2, [new Run('Section 1.1')]),
    new Heading(3, [new Run('Subsection 1.1.1')]),
    new Paragraph([new Run('Content here.')]),
  ]);

  const buffer = await serializeDocx(original);
  const imported = await parseDocx(buffer);

  assert.equal(imported.elements.length, 4, 'should have 4 elements');
  assert.equal(
    (imported.elements[0] as Heading).level,
    1,
    'first heading level should be 1',
  );
  assert.equal(
    (imported.elements[1] as Heading).level,
    2,
    'second heading level should be 2',
  );
  assert.equal(
    (imported.elements[2] as Heading).level,
    3,
    'third heading level should be 3',
  );
});

test('US0388: XML content verification for heading', async () => {
  const doc = new Document([new Heading(1, [new Run('Test Heading')])]);

  const buffer = await serializeDocx(doc);
  // Convert buffer to string for XML inspection
  const content = buffer.toString('utf-8');

  // Check for Word XML namespace
  assert.ok(content.includes('xmlns:w='), 'should include Word namespace');

  // Check for heading style
  assert.ok(content.includes('Heading1'), 'should include Heading1 style');
});

test('US0388: XML content verification for table', async () => {
  const doc = new Document([
    new Table([
      new TableRow([new TableCell(1, 1, [new Paragraph([new Run('Cell')])])]),
    ]),
  ]);

  const buffer = await serializeDocx(doc);
  const content = buffer.toString('utf-8');

  // Check for table tags
  assert.ok(content.includes('<w:tbl>'), 'should include table element');
  assert.ok(content.includes('<w:tr>'), 'should include table row');
  assert.ok(content.includes('<w:tc>'), 'should include table cell');
});
