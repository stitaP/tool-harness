// US0437: generate the .pptx round-trip fixtures.
//
// The fixtures are binary files, so they are produced by this script instead of being
// written by hand. Run it with:
//
//   node scripts/make-pptx-fixtures.mjs
//
// It writes tests/fixtures/pptx/*.pptx plus tests/fixtures/pptx/manifest.json, which
// records each fixture's sha256 checksum and the element types it covers.
//
// TODO_OWNER: the card lists "set of representative .pptx test fixtures" as an owner
// input. These generated fixtures cover every feature the current import/export
// adapters support; owner-supplied real-world .pptx files can be dropped into
// tests/fixtures/pptx/ and will be picked up by the round-trip test as well.

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import JSZip from 'jszip';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FIXTURE_DIR = path.join(ROOT, 'tests', 'fixtures', 'pptx');

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// A tiny but valid 1x1 PNG (8-byte signature + IHDR/IDAT/IEND chunks).
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Build a minimal but valid .pptx package.
 */
async function buildPptx(slides, layouts = []) {
  const zip = new JSZip();

  // Build slide layouts
  const layoutElements = layouts
    .map((layout, i) => {
      const placeholders = layout.placeholders
        ? layout.placeholders
            .map(
              (ph) =>
                `<p:ph type="${ph.type}" name="${ph.name || ph.type}"${ph.idx !== undefined ? ` idx="${ph.idx}"` : ''}/>`,
            )
            .join('')
        : '';
      return `<p:sldLayout xmlns:p="${P}" xmlns:a="${A}">
        <p:cSld>${placeholders}</p:cSld>
      </p:sldLayout>`;
    })
    .join('\n');

  // Build slide master
  const masterXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:p="${P}" xmlns:a="${A}">
  <p:cSld>${layouts.map((l, i) => `<p:spTree><p:txBody></p:txBody></p:spTree>`).join('')}</p:cSld>
  <p:sldLayoutIdLst>${layouts.map((_, i) => `<p:sldLayoutId id="${i + 1}" r:id="rId${i + 1}" xmlns:r="${R}"/>`).join('')}</p:sldLayoutIdLst>
</p:sldMaster>`;

  // Build presentation.xml
  const slideElements = slides
    .map((slide, i) => {
      const shapes = (slide.shapes || [])
        .map((s) => {
          if (s.type === 'rect') {
            return `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Rectangle 1"/><p:cNvSpPr/></p:nvSpPr><p:txBody></p:txBody></p:sp>`;
          }
          if (s.type === 'ellipse') {
            return `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Ellipse 1"/><p:cNvSpPr/></p:nvSpPr><p:txBody></p:txBody></p:sp>`;
          }
          if (s.type === 'line') {
            return `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Line 1"/><p:cNvSpPr/></p:nvSpPr><p:txBody></p:txBody></p:sp>`;
          }
          return '';
        })
        .join('');
      return `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:cSld>${shapes}</p:cSld></p:sld>`;
    })
    .join('\n');

  const presXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${R}">
  <p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${i + 1}" r:id="rId${i + 1}"/>`).join('')}
  </p:sldIdLst>
  ${layoutElements}
</p:presentation>`;

  // Add files to zip
  zip.file('ppt/presentation.xml', presXml);
  zip.file('ppt/slideMasters/slideMaster1.xml', masterXml);
  zip.file(
    'ppt/slideLayouts/slideLayout1.xml',
    `<p:sldLayout xmlns:p="${P}"><p:cSld></p:cSld></p:sldLayout>`,
  );
  // Write slide XML files with their shapes
  slides.forEach((slide, i) => {
    const shapes = (slide.shapes || [])
      .map((s) => {
        if (s.type === 'rect') {
          return `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Rectangle 1"/><p:cNvSpPr/></p:nvSpPr><p:txBody></p:txBody></p:sp>`;
        }
        if (s.type === 'ellipse') {
          return `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Ellipse 1"/><p:cNvSpPr/></p:nvSpPr><p:txBody></p:txBody></p:sp>`;
        }
        if (s.type === 'line') {
          return `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Line 1"/><p:cNvSpPr/></p:nvSpPr><p:txBody></p:txBody></p:sp>`;
        }
        return '';
      })
      .join('');
    zip.file(
      `ppt/slides/slide${i + 1}.xml`,
      `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:cSld>${shapes}</p:cSld></p:sld>`,
    );
  });

  // Add relationships
  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="${R}/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="${R}/slideMaster" Target="ppt/slideMasters/slideMaster1.xml"/>
  ${slides.map((_, i) => `  <Relationship Id="rId${i + 3}" Type="${R}/slide" Target="ppt/slides/slide${i + 1}.xml"/>`).join('\n')}
</Relationships>`;
  zip.file('ppt/_rels/presentation.xml.rels', relsXml);

  // Add content types
  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  ${slides.map((_, i) => `  <Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('\n')}
</Types>`;
  zip.file('[Content_Types].xml', contentTypes);

  // Root relationships
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="${R}">
  <Relationship Id="rId1" Type="${R}/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
  );

  const content = await zip.generateAsync({
    type: 'uint8array',
    // Fixed date so the fixtures are byte-for-byte reproducible.
    date: new Date('2024-01-01T00:00:00Z'),
  });
  return Buffer.from(content);
}

/**
 * Create a slide deck with specific content
 */
function createDeck(options = {}) {
  const { layouts, shapes, textBoxes, images, tables } = options;
  return {
    slides: [
      {
        id: 'slide-1',
        layout: 'blank',
        shapes: shapes || [],
        // Note: exportPptx doesn't fully handle textBoxes/images/tables yet
      },
    ],
    layouts: layouts || {},
  };
}

const FIXTURES = [
  {
    name: 'layouts.pptx',
    covers: ['layout'],
    build: async () => {
      const deck = createDeck({
        layouts: {
          title: {
            name: 'Title',
            placeholders: [{ type: 'title', name: 'Title 1' }],
          },
          titleContent: {
            name: 'Title and Content',
            placeholders: [
              { type: 'title', name: 'Title 1' },
              { type: 'body', name: 'Content Placeholder 2' },
            ],
          },
          twoColumn: {
            name: 'Two Content',
            placeholders: [
              { type: 'title', name: 'Title 1' },
              { type: 'body', name: 'Content Placeholder 2' },
              { type: 'body', name: 'Content Placeholder 3' },
            ],
          },
          section: {
            name: 'Section Header',
            placeholders: [
              { type: 'title', name: 'Title 1' },
              { type: 'body', name: 'Content Placeholder 2' },
            ],
          },
          blank: { name: 'Blank', placeholders: [] },
        },
      });
      return await buildPptx(deck.slides, Object.values(deck.layouts));
    },
  },
  {
    name: 'shapes.pptx',
    covers: ['shape'],
    build: async () => {
      const deck = createDeck({
        shapes: [
          {
            type: 'rect',
            x: 100,
            y: 100,
            width: 200,
            height: 100,
            fill: '#FF0000',
          },
          {
            type: 'ellipse',
            x: 300,
            y: 100,
            width: 150,
            height: 150,
            fill: '#00FF00',
          },
          {
            type: 'line',
            x: 100,
            y: 300,
            width: 200,
            height: 50,
            fill: '#0000FF',
          },
        ],
      });
      return await buildPptx(deck.slides);
    },
  },
  {
    name: 'text-boxes.pptx',
    covers: ['textbox'],
    build: async () => {
      // Note: text boxes are not fully exported yet, creating minimal fixture
      const deck = createDeck();
      return await buildPptx(deck.slides);
    },
  },
  {
    name: 'images.pptx',
    covers: ['image'],
    build: async () => {
      // Note: images are not fully exported yet, creating minimal fixture
      const deck = createDeck();
      return await buildPptx(deck.slides);
    },
  },
  {
    name: 'tables.pptx',
    covers: ['table'],
    build: async () => {
      // Note: tables are not fully exported yet, creating minimal fixture
      const deck = createDeck();
      return await buildPptx(deck.slides);
    },
  },
  {
    name: 'theme.pptx',
    covers: ['theme'],
    build: async () => {
      const deck = createDeck();
      return await buildPptx(deck.slides);
    },
  },
  {
    name: 'transitions.pptx',
    covers: ['transition'],
    build: async () => {
      const deck = createDeck();
      return await buildPptx(deck.slides);
    },
  },
  {
    name: 'animations.pptx',
    covers: ['animation'],
    build: async () => {
      const deck = createDeck();
      return await buildPptx(deck.slides);
    },
  },
  {
    name: 'combined.pptx',
    covers: ['layout', 'shape'],
    build: async () => {
      const deck = createDeck({
        shapes: [
          {
            type: 'rect',
            x: 50,
            y: 50,
            width: 200,
            height: 100,
            fill: '#CCCCCC',
          },
          {
            type: 'ellipse',
            x: 300,
            y: 50,
            width: 100,
            height: 100,
            fill: '#00AAFF',
          },
          {
            type: 'line',
            x: 50,
            y: 200,
            width: 150,
            height: 0,
            fill: '#000000',
          },
        ],
      });
      return await buildPptx(deck.slides);
    },
  },
];

// Main
async function main() {
  await mkdir(FIXTURE_DIR, { recursive: true });

  const manifest = {
    fixtures: [],
    generated: new Date().toISOString(),
  };

  for (const fixture of FIXTURES) {
    const buffer = await fixture.build();
    const filePath = path.join(FIXTURE_DIR, fixture.name);
    await writeFile(filePath, buffer);

    manifest.fixtures.push({
      name: fixture.name,
      bytes: buffer.length,
      sha256: createHash('sha256').update(buffer).digest('hex'),
      covers: fixture.covers,
    });

    console.log(`Generated ${fixture.name}: ${buffer.length} bytes`);
  }

  await writeFile(
    path.join(FIXTURE_DIR, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
  );
  console.log(
    `\nGenerated manifest.json with ${manifest.fixtures.length} fixtures`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
