// US0432: unit tests for the .docx import adapter (core content)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

import { importDocx, exportDocx } from '../../src/import/docx-import.mjs';
import {
  Document,
  Heading,
  Image,
  ListItem,
  PageBreak,
  Paragraph,
  Table,
} from '../../src/document/model.ts';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

async function makeDocx({ document, styles, numbering, rels, media = {} }) {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
      `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
      `<w:body>${document}</w:body></w:document>`,
  );
  if (styles) zip.file('word/styles.xml', styles);
  if (numbering) zip.file('word/numbering.xml', numbering);
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      (rels ?? '') +
      `</Relationships>`,
  );
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
      `</Types>`,
  );
  for (const [path, bytes] of Object.entries(media)) {
    zip.file(path, bytes);
  }
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }));
}

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W}">` +
  `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>` +
  `<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>` +
  `<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/></w:style>` +
  `</w:styles>`;

const NUMBERING_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W}">` +
  `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>` +
  `<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>` +
  `<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>` +
  `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>` +
  `<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>` +
  `</w:numbering>`;

describe('docx-import', () => {
  it('imports paragraphs with runs and formatting', async () => {
    const buffer = await makeDocx({
      document:
        `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Hello </w:t></w:r>` +
        `<w:r><w:rPr><w:i/></w:rPr><w:t>World</w:t></w:r></w:p>`,
    });

    const doc = await importDocx(buffer);
    assert.ok(
      doc instanceof Document,
      'importDocx returns a Document instance',
    );
    assert.strictEqual(doc.elements.length, 1);
    const paragraph = doc.elements[0];
    assert.ok(paragraph instanceof Paragraph);
    assert.strictEqual(paragraph.runs.length, 2);
    assert.strictEqual(paragraph.text, 'Hello World');
    assert.strictEqual(paragraph.runs[0].formatting.bold, true);
    assert.strictEqual(paragraph.runs[1].formatting.italic, true);
  });

  it('fixture heading-styles.docx maps to Heading 1/2/3 paragraphs', async () => {
    const buffer = await makeDocx({
      styles: STYLES_XML,
      document:
        `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p>` +
        `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Section</w:t></w:r></w:p>` +
        `<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr><w:r><w:t>Subsection</w:t></w:r></w:p>` +
        `<w:p><w:r><w:t>Body text</w:t></w:r></w:p>`,
    });

    const doc = await importDocx(buffer);
    const headings = doc.elements.filter((el) => el instanceof Heading);
    assert.strictEqual(headings.length, 3);
    assert.deepStrictEqual(
      headings.map((h) => h.level),
      [1, 2, 3],
    );
    assert.deepStrictEqual(
      headings.map((h) => h.text),
      ['Title', 'Section', 'Subsection'],
    );
    const last = doc.elements[doc.elements.length - 1];
    assert.ok(last instanceof Paragraph, 'plain paragraph stays a Paragraph');
    assert.strictEqual(last.text, 'Body text');
  });

  it('fixture lists.docx maps to numbered/bulleted list items with levels', async () => {
    const buffer = await makeDocx({
      styles: STYLES_XML,
      numbering: NUMBERING_XML,
      document:
        `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First</w:t></w:r></w:p>` +
        `<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Nested</w:t></w:r></w:p>` +
        `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Bullet</w:t></w:r></w:p>`,
    });

    const doc = await importDocx(buffer);
    const items = doc.elements.filter((el) => el instanceof ListItem);
    assert.strictEqual(items.length, 3);
    assert.strictEqual(items[0].ordered, true);
    assert.strictEqual(items[0].level, 1);
    assert.strictEqual(items[0].content.text, 'First');
    assert.strictEqual(items[1].ordered, true);
    assert.strictEqual(items[1].level, 2);
    assert.strictEqual(items[1].content.text, 'Nested');
    assert.strictEqual(items[2].ordered, false);
    assert.strictEqual(items[2].level, 1);
    assert.strictEqual(items[2].content.text, 'Bullet');
  });

  it('fixture table-image.docx maps to a Table and an Image with blob', async () => {
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
    ]);
    const buffer = await makeDocx({
      rels: `<Relationship Id="rId5" Type="${R}/image" Target="media/image1.png"/>`,
      media: { 'word/media/image1.png': pngBytes },
      document:
        `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A1</w:t></w:r></w:p></w:tc>` +
        `<w:tc><w:p><w:r><w:t>B1</w:t></w:r></w:p></w:tc></w:tr>` +
        `<w:tr><w:tc><w:p><w:r><w:t>A2</w:t></w:r></w:p></w:tc>` +
        `<w:tc><w:p><w:r><w:t>B2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
        `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="190500" cy="95250"/>` +
        `<wp:docPr id="1" name="Picture 1" descr="A picture"/>` +
        `<a:graphic><a:graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic>` +
        `</wp:inline></w:drawing></w:r></w:p>`,
    });

    const doc = await importDocx(buffer);
    const table = doc.elements.find((el) => el instanceof Table);
    assert.ok(table, 'document contains a Table');
    assert.strictEqual(table.rowCount, 2);
    assert.strictEqual(table.columnCount, 2);
    assert.strictEqual(table.getCell(0, 0).text, 'A1');
    assert.strictEqual(table.getCell(1, 1).text, 'B2');

    const image = doc.elements.find((el) => el instanceof Image);
    assert.ok(image, 'document contains an Image');
    assert.strictEqual(image.src, 'word/media/image1.png');
    assert.strictEqual(image.alt, 'A picture');
    assert.ok(image.blob instanceof Uint8Array, 'image carries its blob bytes');
    assert.deepStrictEqual(Buffer.from(image.blob), pngBytes);
    assert.strictEqual(image.contentType, 'image/png');
    assert.strictEqual(image.width, 20);
    assert.strictEqual(image.height, 10);
  });

  it('fixture page-breaks.docx maps to pageBreak elements', async () => {
    const buffer = await makeDocx({
      document:
        `<w:p><w:r><w:t>Before</w:t></w:r></w:p>` +
        `<w:p><w:r><w:br w:type="page"/></w:r></w:p>` +
        `<w:p><w:r><w:t>After</w:t></w:r></w:p>`,
    });

    const doc = await importDocx(buffer);
    const breaks = doc.elements.filter((el) => el instanceof PageBreak);
    assert.strictEqual(breaks.length, 1);
    const index = doc.elements.indexOf(breaks[0]);
    assert.strictEqual(doc.elements[index - 1].text, 'Before');
    assert.strictEqual(doc.elements[index + 1].text, 'After');
  });

  it('round-trips core elements through export and re-import', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const buffer = await makeDocx({
      styles: STYLES_XML,
      numbering: NUMBERING_XML,
      rels: `<Relationship Id="rId5" Type="${R}/image" Target="media/image1.png"/>`,
      media: { 'word/media/image1.png': pngBytes },
      document:
        `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p>` +
        `<w:p><w:r><w:t>Body</w:t></w:r></w:p>` +
        `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Item</w:t></w:r></w:p>` +
        `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
        `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="190500" cy="95250"/>` +
        `<wp:docPr id="1" name="Picture 1" descr="A picture"/>` +
        `<a:graphic><a:graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic>` +
        `</wp:inline></w:drawing></w:r></w:p>` +
        `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`,
    });

    const first = await importDocx(buffer);
    const exported = await exportDocx(first);
    assert.ok(exported.length > 0, 'exportDocx produces a non-empty buffer');

    const second = await importDocx(exported);
    const summary = (doc) =>
      doc.elements.map((el) => {
        if (el instanceof Heading) return `heading:${el.level}:${el.text}`;
        if (el instanceof ListItem)
          return `list:${el.level}:${el.ordered}:${el.content.text}`;
        if (el instanceof Table) {
          return `table:${el.rowCount}x${el.columnCount}:${el.getCell(0, 0).text}`;
        }
        if (el instanceof Image) return `image:${el.src}:${el.blob.length}`;
        if (el instanceof PageBreak) return 'pageBreak';
        return `paragraph:${el.text}`;
      });

    assert.deepStrictEqual(summary(second), summary(first));
    const image = second.elements.find((el) => el instanceof Image);
    assert.deepStrictEqual(Buffer.from(image.blob), pngBytes);
  });

  it('rejects input that is not a .docx package', async () => {
    await assert.rejects(
      () => importDocx(new Uint8Array([1, 2, 3])),
      /zip|end of data|invalid/i,
    );
  });
});
