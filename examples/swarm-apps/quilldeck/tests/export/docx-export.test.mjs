// US0433: .docx export adapter tests
// Tests for exportDocx function preserving paragraphs, runs, headings, lists, tables, images, and page breaks.

import { exportDocx } from '../../src/export/docx-export.mjs';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import JSZip from 'jszip';

// Test helpers that create plain objects matching the expected shape

function makeParagraphObj(text, formatting, headingLevel) {
  return {
    type: 'paragraph',
    runs: [
      {
        type: 'run',
        text: text,
        formatting: formatting || {},
      },
    ],
    headingLevel: headingLevel || null,
  };
}

function makeHeadingObj(level, text, formatting) {
  return {
    type: 'heading',
    level: level,
    runs: [
      {
        type: 'run',
        text: text,
        formatting: formatting || {},
      },
    ],
  };
}

function makeListItemObj(level, ordered, content, startNumber) {
  return {
    type: 'listItem',
    level: level,
    ordered: ordered,
    startNumber: startNumber,
    content: content || { type: 'paragraph', runs: [] },
  };
}

function makeTableObj(rows) {
  return {
    type: 'table',
    rows: rows || [],
  };
}

function makeTableRowObj(cells) {
  return {
    type: 'tableRow',
    cells: cells || [],
  };
}

function makeTableCellObj(content) {
  return {
    type: 'tableCell',
    colspan: 1,
    rowspan: 1,
    content: content || [],
  };
}

function makeImageObj(src, alt) {
  return {
    type: 'image',
    src: src,
    alt: alt,
  };
}

function makePageBreakObj() {
  return {
    type: 'pageBreak',
  };
}

function createDocument(elements) {
  return { elements: elements };
}

describe('exportDocx', function () {
  it('exports a document with Heading 1 → has w:pStyle Heading 1 in XML', async function () {
    var doc = createDocument([makeHeadingObj(1, 'Title', { bold: true })]);
    var buffer = await exportDocx(doc);
    assert.ok(buffer.length > 0, 'Should produce a non-empty .docx buffer');
    var zip = await JSZip.loadAsync(buffer);
    var docXml = await zip.file('word/document.xml').async('text');
    assert.ok(docXml.includes('w:pStyle'), 'Should contain pStyle');
    assert.ok(docXml.includes('Heading 1'), 'Should contain Heading 1 style');
  });

  it('exports a document with paragraphs → has paragraph text in XML', async function () {
    var doc = createDocument([makeParagraphObj('Hello World')]);
    var buffer = await exportDocx(doc);
    assert.ok(buffer.length > 0, 'Should produce a non-empty .docx buffer');
    var zip = await JSZip.loadAsync(buffer);
    var docXml = await zip.file('word/document.xml').async('text');
    assert.ok(docXml.includes('Hello World'), 'Should contain paragraph text');
  });

  it('exports a document with nested lists → has numbering.xml', async function () {
    var doc = createDocument([
      makeListItemObj(1, true, makeParagraphObj('First item'), 1),
      makeListItemObj(1, true, makeParagraphObj('Second item')),
    ]);
    var buffer = await exportDocx(doc);
    assert.ok(buffer.length > 0, 'Should produce a non-empty .docx buffer');
    var zip = await JSZip.loadAsync(buffer);
    assert.ok(
      zip.file('word/numbering.xml'),
      'Should have numbering.xml for lists',
    );
  });

  it('exports a document with table + image → has tbl and drawing', async function () {
    var table = makeTableObj([
      makeTableRowObj([makeTableCellObj([makeParagraphObj('Cell 1')])]),
      makeTableRowObj([makeTableCellObj([makeParagraphObj('Cell 2')])]),
    ]);
    var doc = createDocument([
      makeParagraphObj('Before table'),
      table,
      makeParagraphObj('After table'),
      makeImageObj('/path/to/image.png', 'An image'),
    ]);
    var buffer = await exportDocx(doc);
    assert.ok(buffer.length > 0, 'Should produce a non-empty .docx buffer');
    var zip = await JSZip.loadAsync(buffer);
    assert.ok(zip.file('word/document.xml'), 'Should have document.xml');
    var docXml = await zip.file('word/document.xml').async('text');
    assert.ok(
      docXml.includes('w:tbl'),
      'Exported .docx should contain a table',
    );
    assert.ok(
      docXml.includes('w:drawing'),
      'Exported .docx should contain a drawing for the image',
    );
  });

  it('exports a document with page breaks → has w:br type=page', async function () {
    var doc = createDocument([
      makeParagraphObj('Before page break'),
      makePageBreakObj(),
      makeParagraphObj('After page break'),
    ]);
    var buffer = await exportDocx(doc);
    assert.ok(buffer.length > 0, 'Should produce a non-empty .docx buffer');
    var zip = await JSZip.loadAsync(buffer);
    var docXml = await zip.file('word/document.xml').async('text');
    assert.ok(
      docXml.includes('w:br'),
      'Exported .docx should contain a page break',
    );
    assert.ok(
      docXml.includes('w:br w:type="page"'),
      'Page break should have type=page',
    );
  });

  it('round-trips: export produces valid .docx with required parts', async function () {
    var doc = createDocument([
      makeHeadingObj(1, 'Document Title', { bold: true, font: 'Arial' }),
      makeParagraphObj('Some sample text with ', { italic: true }),
      makeParagraphObj('more text'),
    ]);
    var buffer = await exportDocx(doc);
    assert.ok(buffer.length > 0, 'Should produce a non-empty .docx buffer');
    var zip = await JSZip.loadAsync(buffer);
    assert.ok(
      zip.file('[Content_Types].xml'),
      'Should have [Content_Types].xml',
    );
    assert.ok(zip.file('word/document.xml'), 'Should have word/document.xml');
    assert.ok(
      zip.file('word/_rels/document.xml.rels'),
      'Should have relationships',
    );
  });
});
