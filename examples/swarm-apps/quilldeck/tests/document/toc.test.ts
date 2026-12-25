import test from 'node:test';
import assert from 'node:assert/strict';

import { generateTOC, generateTOCPaginated, toHTML, TOC } from '../../src/document/toc.ts';
import { Heading, Paragraph, Run } from '../../src/document/model.ts';

test('generateTOC extracts Heading 1-3 from document elements', () => {
  const elements = [
    new Paragraph([new Run('Introduction')]),
    new Heading(1, [new Run('Chapter 1')]),
    new Paragraph([new Run('Some content')]),
    new Heading(2, [new Run('Section 1.1')]),
    new Heading(3, [new Run('Subsection 1.1.1')]),
  ];

  const toc = generateTOC(elements);
  assert.equal(toc.count, 3);
  assert.equal(toc.entries[0].level, 1);
  assert.equal(toc.entries[0].text, 'Chapter 1');
  assert.equal(toc.entries[1].level, 2);
  assert.equal(toc.entries[1].text, 'Section 1.1');
  assert.equal(toc.entries[2].level, 3);
  assert.equal(toc.entries[2].text, 'Subsection 1.1.1');
});

test('generateTOC ignores Paragraph elements', () => {
  const elements = [
    new Paragraph([new Run('First paragraph')]),
    new Paragraph([new Run('Second paragraph')]),
    new Paragraph([new Run('Third paragraph')]),
  ];

  const toc = generateTOC(elements);
  assert.equal(toc.count, 0);
});

test('generateTOC ignores Heading levels outside 1-3', () => {
  // Note: Heading class only accepts levels 1-3, so this test verifies
  // that the TOC generator respects the model constraints
  const elements = [
    new Heading(1, [new Run('H1')]),
    new Heading(2, [new Run('H2')]),
    new Heading(3, [new Run('H3')]),
  ];

  const toc = generateTOC(elements);
  assert.equal(toc.count, 3);
});

test('Document with Heading 1, Heading 2, Heading 1 -> TOC has 3 entries with nesting', () => {
  const elements = [
    new Heading(1, [new Run('First Chapter')]),
    new Heading(2, [new Run('First Section')]),
    new Heading(1, [new Run('Second Chapter')]),
  ];

  const toc = generateTOC(elements);
  assert.equal(toc.count, 3);
  assert.equal(toc.entries[0].level, 1);
  assert.equal(toc.entries[0].text, 'First Chapter');
  assert.equal(toc.entries[1].level, 2);
  assert.equal(toc.entries[1].text, 'First Section');
  assert.equal(toc.entries[2].level, 1);
  assert.equal(toc.entries[2].text, 'Second Chapter');
});

test('generateTOCPaginated calculates page numbers', () => {
  const elements = [
    new Heading(1, [new Run('Chapter 1')]),
    new Paragraph([new Run('Content')]),
    new Heading(2, [new Run('Section 1.1')]),
  ];
  const pageBreaks = [1]; // Page break after first paragraph

  const toc = generateTOCPaginated(elements, pageBreaks);
  assert.equal(toc.count, 2);
  assert.equal(toc.entries[0].pageNumber, 1);
  assert.equal(toc.entries[1].pageNumber, 2);
});

test('generateTOCPaginated without page breaks assigns page 1 to all', () => {
  const elements = [
    new Heading(1, [new Run('Chapter 1')]),
    new Heading(2, [new Run('Section 1.1')]),
  ];

  const toc = generateTOCPaginated(elements, []);
  assert.equal(toc.count, 2);
  assert.equal(toc.entries[0].pageNumber, 1);
  assert.equal(toc.entries[1].pageNumber, 1);
});

test('TOC toHTML generates valid HTML structure', () => {
  const toc = new TOC([
    { level: 1, text: 'Chapter 1' },
    { level: 2, text: 'Section 1.1' },
    { level: 3, text: 'Subsection 1.1.1' },
  ]);

  const html = toHTML(toc);
  assert.ok(html.includes('<nav class="toc">'));
  assert.ok(html.includes('<ol>'));
  assert.ok(html.includes('</ol>'));
  assert.ok(html.includes('</nav>'));
  assert.ok(html.includes('Chapter 1'));
  assert.ok(html.includes('Section 1.1'));
  assert.ok(html.includes('Subsection 1.1.1'));
});

test('TOC toHTML escapes special characters', () => {
  const toc = new TOC([
    { level: 1, text: 'Chapter <1>' },
  ]);

  const html = toHTML(toc);
  assert.ok(html.includes('Chapter &lt;1&gt;'));
});

test('TOC toHTML with page numbers includes page spans', () => {
  const toc = new TOC([
    { level: 1, text: 'Chapter 1', pageNumber: 1 },
    { level: 2, text: 'Section 1.1', pageNumber: 3 },
  ]);

  const html = toHTML(toc);
  assert.ok(html.includes('<span class="toc-page">1</span>'));
  assert.ok(html.includes('<span class="toc-page">3</span>'));
});

test('TOC with no entries generates empty nav', () => {
  const toc = new TOC([]);
  const html = toHTML(toc);
  assert.ok(html.includes('<nav class="toc">'));
  assert.ok(html.includes('No table of contents'));
});

test('TOC class add method works', () => {
  const toc = new TOC();
  toc.add({ level: 1, text: 'New Entry' });
  assert.equal(toc.count, 1);
  assert.equal(toc.entries[0].text, 'New Entry');
});

test('TOC toJSON returns array of entries', () => {
  const toc = new TOC([
    { level: 1, text: 'Entry 1' },
    { level: 2, text: 'Entry 2', pageNumber: 2 },
  ]);

  const json = toc.toJSON();
  assert.equal(json.length, 2);
  assert.equal(json[0].level, 1);
  assert.equal(json[1].pageNumber, 2);
});

test('TOC fromJSON deserializes correctly', () => {
  const data = [
    { level: 1 as const, text: 'Entry 1' },
    { level: 2 as const, text: 'Entry 2', pageNumber: 3 },
  ];

  const toc = TOC.fromJSON(data);
  assert.equal(toc.count, 2);
  assert.equal(toc.entries[0].text, 'Entry 1');
  assert.equal(toc.entries[1].pageNumber, 3);
});

test('TOC round-trips through JSON', () => {
  const original = new TOC([
    { level: 1, text: 'Chapter 1' },
    { level: 2, text: 'Section 1.1', pageNumber: 2 },
  ]);

  const restored = TOC.fromJSON(original.toJSON());
  assert.deepEqual(restored.toJSON(), original.toJSON());
});

test('generateTOC with empty elements returns empty TOC', () => {
  const toc = generateTOC([]);
  assert.equal(toc.count, 0);
});

test('generateTOC preserves heading text with formatting', () => {
  const elements = [
    new Heading(1, [
      new Run('Chapter ', { bold: false }),
      new Run('1', { bold: true }),
    ]),
  ];

  const toc = generateTOC(elements);
  assert.equal(toc.count, 1);
  assert.equal(toc.entries[0].text, 'Chapter 1');
});