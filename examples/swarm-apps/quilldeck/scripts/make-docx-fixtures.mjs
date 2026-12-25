// US0436: generate the .docx round-trip fixtures.
//
// The fixtures are binary files, so they are produced by this script instead of being
// written by hand. Run it with:
//
//   node scripts/make-docx-fixtures.mjs
//
// It writes tests/fixtures/docx/*.docx plus tests/fixtures/docx/manifest.json, which
// records each fixture's sha256 checksum and the element types it covers.
//
// TODO_OWNER: the card lists "set of representative .docx test fixtures" as an owner
// input. These generated fixtures cover every feature the current import/export
// adapters support; owner-supplied real-world .docx files can be dropped into
// tests/fixtures/docx/ and will be picked up by the round-trip test as well.

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import JSZip from 'jszip';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FIXTURE_DIR = path.join(ROOT, 'tests', 'fixtures', 'docx');

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W}">` +
  `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>` +
  `<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>` +
  `<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/></w:style>` +
  `<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/></w:style>` +
  `</w:styles>`;

const NUMBERING_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W}">` +
  `<w:abstractNum w:abstractNumId="0">` +
  `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>` +
  `<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>` +
  `</w:abstractNum>` +
  `<w:abstractNum w:abstractNumId="1">` +
  `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl>` +
  `</w:abstractNum>` +
  `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>` +
  `<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>` +
  `</w:numbering>`;

// A tiny but valid 1x1 PNG (8-byte signature + IHDR/IDAT/IEND chunks).
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function documentXml(body) {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="${W}" xmlns:r="${R}" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
    `<w:body>${body}</w:body></w:document>`
  );
}

function contentTypesXml(media = []) {
  let xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>`;
  for (const name of media) {
    xml += `<Default Extension="${name.split('.').pop()}" ContentType="image/png"/>`;
  }
  xml +=
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>` +
    `</Types>`;
  return xml;
}

function rootRelsXml() {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`
  );
}

function documentRelsXml(rels = []) {
  let xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rIdNumbering" Type="${R}/numbering" Target="numbering.xml"/>`;
  for (const rel of rels) {
    xml += `<Relationship Id="${rel.id}" Type="${R}/${rel.type}" Target="${rel.target}"/>`;
  }
  xml += `</Relationships>`;
  return xml;
}

/**
 * Build a .docx package.
 * @param {{body: string, styles?: boolean, numbering?: boolean, rels?: Array, media?: Object, comments?: string, extraParts?: Object}} spec
 */
async function buildDocx(spec) {
  const zip = new JSZip();
  zip.file('word/document.xml', documentXml(spec.body));
  if (spec.styles !== false) zip.file('word/styles.xml', STYLES_XML);
  if (spec.numbering !== false) zip.file('word/numbering.xml', NUMBERING_XML);
  zip.file('word/_rels/document.xml.rels', documentRelsXml(spec.rels ?? []));
  zip.file('_rels/.rels', rootRelsXml());
  zip.file('[Content_Types].xml', contentTypesXml(Object.keys(spec.media ?? {})));
  if (spec.comments) {
    zip.file('word/comments.xml', spec.comments);
  }
  for (const [name, bytes] of Object.entries(spec.media ?? {})) {
    zip.file(name, bytes);
  }
  for (const [name, content] of Object.entries(spec.extraParts ?? {})) {
    zip.file(name, content);
  }
  const content = await zip.generateAsync({
    type: 'uint8array',
    // Fixed date so the fixtures are byte-for-byte reproducible.
    date: new Date('2024-01-01T00:00:00Z'),
  });
  return Buffer.from(content);
}

function paragraph(text, { style, numId, ilvl = 0, bold, italic, underline, font, size, color } = {}) {
  let pPr = '';
  if (style) pPr += `<w:pStyle w:val="${style}"/>`;
  if (numId !== undefined) {
    pPr += `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`;
  }
  const pPrXml = pPr ? `<w:pPr>${pPr}</w:pPr>` : '';
  let rPr = '';
  if (bold) rPr += '<w:b/>';
  if (italic) rPr += '<w:i/>';
  if (underline) rPr += '<w:u w:val="single"/>';
  if (font) rPr += `<w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>`;
  if (size) rPr += `<w:sz w:val="${size * 2}"/>`;
  if (color) rPr += `<w:color w:val="${color}"/>`;
  const rPrXml = rPr ? `<w:rPr>${rPr}</w:rPr>` : '';
  return `<w:p>${pPrXml}<w:r>${rPrXml}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

function imageParagraph(relId, { name, descr, cx = 190500, cy = 95250 } = {}) {
  return (
    `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="1" name="${name}" descr="${descr}"/>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="1" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  );
}

function table(rows) {
  const rowXml = rows
    .map(
      (cells) =>
        `<w:tr>${cells
          .map((cell) => `<w:tc><w:tcPr><w:gridSpan w:val="1"/></w:tcPr>${cell}</w:tc>`)
          .join('')}</w:tr>`,
    )
    .join('');
  return `<w:tbl><w:tblGrid><w:gridCol w:w="600"/><w:gridCol w:w="600"/></w:tblGrid>${rowXml}</w:tbl>`;
}

const FIXTURES = [
  {
    name: 'headings.docx',
    covers: ['heading'],
    build: () =>
      buildDocx({
        body:
          paragraph('Document Title', { style: 'Heading1' }) +
          paragraph('First Section', { style: 'Heading2' }) +
          paragraph('A Subsection', { style: 'Heading3' }) +
          paragraph('Body text below the headings.'),
      }),
  },
  {
    name: 'lists.docx',
    covers: ['listItem'],
    build: () =>
      buildDocx({
        body:
          paragraph('First item', { numId: 1 }) +
          paragraph('Nested item', { numId: 1, ilvl: 1 }) +
          paragraph('Bullet item', { numId: 2 }) +
          paragraph('Second bullet', { numId: 2 }),
      }),
  },
  {
    name: 'table-image.docx',
    covers: ['table', 'image'],
    build: () =>
      buildDocx({
        rels: [{ id: 'rId5', type: 'image', target: 'media/image1.png' }],
        media: { 'word/media/image1.png': PNG_BYTES },
        body:
          table([
            [paragraph('A1'), paragraph('B1')],
            [paragraph('A2'), paragraph('B2')],
          ]) +
          imageParagraph('rId5', { name: 'Picture 1', descr: 'A picture' }),
      }),
  },
  {
    name: 'page-breaks.docx',
    covers: ['pageBreak'],
    build: () =>
      buildDocx({
        body:
          paragraph('Before the break') +
          '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
          paragraph('After the break'),
      }),
  },
  {
    name: 'styles.docx',
    covers: ['paragraph', 'heading'],
    build: () =>
      buildDocx({
        body:
          paragraph('Bold and italic', { bold: true, italic: true }) +
          paragraph('Underlined', { underline: true }) +
          paragraph('Arial 14pt', { font: 'Arial', size: 14 }) +
          paragraph('Coloured', { color: 'FF0000' }) +
          paragraph('Styled Heading', { style: 'Heading2' }),
      }),
  },
  {
    name: 'track-changes.docx',
    covers: ['paragraph', 'run'],
    build: () =>
      buildDocx({
        body:
          '<w:p><w:r><w:t xml:space="preserve">Inserted text </w:t></w:r>' +
          '<w:ins w:id="1" w:author="QA" w:date="2024-01-01T00:00:00Z">' +
          '<w:r><w:t>with a tracked insertion</w:t></w:r></w:ins></w:p>' +
          '<w:p><w:r><w:t xml:space="preserve">Kept text </w:t></w:r>' +
          '<w:del w:id="2" w:author="QA" w:date="2024-01-01T00:00:00Z">' +
          '<w:r><w:delText>removed text</w:delText></w:r></w:del></w:p>',
      }),
  },
  {
    name: 'comments.docx',
    covers: ['paragraph', 'comment'],
    build: () =>
      buildDocx({
        body:
          '<w:p><w:r><w:t>Commented paragraph</w:t></w:r>' +
          '<w:commentRangeStart w:id="0"/></w:p>' +
          '<w:p><w:commentRangeEnd w:id="0"/><w:r><w:t>More text</w:t></w:r></w:p>',
        comments:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<w:comments xmlns:w="${W}">` +
          `<w:comment w:id="0" w:author="QA" w:date="2024-01-01T00:00:00Z">` +
          `<w:p><w:r><w:t>A reviewer note</w:t></w:r></w:p></w:comment></w:comments>`,
      }),
  },
  {
    name: 'combined.docx',
    covers: ['heading', 'paragraph', 'listItem', 'table', 'image', 'pageBreak'],
    build: () =>
      buildDocx({
        rels: [{ id: 'rId7', type: 'image', target: 'media/image1.png' }],
        media: { 'word/media/image1.png': PNG_BYTES },
        body:
          paragraph('Combined Document', { style: 'Heading1' }) +
          paragraph('Intro paragraph with bold text.', { bold: true }) +
          paragraph('Numbered item', { numId: 1 }) +
          paragraph('Bulleted item', { numId: 2 }) +
          table([
            [paragraph('Cell A'), paragraph('Cell B')],
            [paragraph('Cell C'), paragraph('Cell D')],
          ]) +
          imageParagraph('rId7', { name: 'Picture 1', descr: 'Combined picture' }) +
          '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
          paragraph('Closing paragraph.'),
      }),
  },
  {
    name: 'empty.docx',
    covers: ['document'],
    build: () => buildDocx({ body: '' }),
  },
];

async function main() {
  await mkdir(FIXTURE_DIR, { recursive: true });
  const manifest = { generator: 'scripts/make-docx-fixtures.mjs', fixtures: [] };

  for (const fixture of FIXTURES) {
    const bytes = await fixture.build();
    const file = path.join(FIXTURE_DIR, fixture.name);
    await writeFile(file, bytes);
    manifest.fixtures.push({
      name: fixture.name,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      covers: fixture.covers,
    });
    process.stdout.write(`wrote ${path.relative(ROOT, file)} (${bytes.length} bytes)\n`);
  }

  await writeFile(
    path.join(FIXTURE_DIR, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  process.stdout.write(`wrote ${path.relative(ROOT, path.join(FIXTURE_DIR, 'manifest.json'))}\n`);
}

await main();
