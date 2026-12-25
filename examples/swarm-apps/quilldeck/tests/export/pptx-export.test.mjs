// US0435: .pptx export adapter tests
// Tests for exportPptx function preserving slides, layouts, shapes, text, images, and tables.

import { exportPptx } from '../../src/export/pptx-export.mjs';
import {
  LayoutType,
  LAYOUTS,
  Shape,
  TextBox,
  Image,
} from '../../src/slides/model.mjs';
import {
  Table,
  TableRow,
  TableCell,
  Paragraph,
  Run,
} from '../../src/document/model.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import JSZip from 'jszip';

// Helper to create a slide deck fixture
function createSlideDeck(slides, layouts) {
  return {
    slides: slides || [],
    layouts: layouts || LAYOUTS,
  };
}

// Helper to create a simple slide
function createSlide(id, layout, shapes) {
  return {
    id: id || `slide-${Date.now()}`,
    layout: layout || LayoutType.blank,
    shapes: shapes || [],
  };
}

// Helper to create a shape
function createShape(id, type, x, y, width, height, fill) {
  return new Shape({
    id: id || `shape-${Date.now()}`,
    type: type || 'rect',
    x: x || 0,
    y: y || 0,
    width: width || 100,
    height: height || 50,
    fill: fill || '#FF0000',
  });
}

// Helper to create a text box
function createTextBox(id, x, y, width, height, paragraphs) {
  return new TextBox({
    id: id || `textbox-${Date.now()}`,
    x: x || 0,
    y: y || 0,
    width: width || 100,
    height: height || 50,
    paragraphs: paragraphs || [new Paragraph([new Run('Hello World')])],
  });
}

// Helper to create an image
function createImage(
  id,
  x,
  y,
  width,
  height,
  src,
  naturalWidth,
  naturalHeight,
) {
  return new Image({
    id: id || `image-${Date.now()}`,
    x: x || 0,
    y: y || 0,
    width: width || 100,
    height: height || 50,
    src:
      src ||
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    naturalWidth: naturalWidth || 100,
    naturalHeight: naturalHeight || 100,
  });
}

// Helper to create a table
function createTable(rows) {
  return new Table(rows || []);
}

// Helper to create a table row
function createTableRow(cells) {
  return new TableRow(cells || []);
}

// Helper to create a table cell
function createTableCell(content, colspan, rowspan) {
  return new TableCell(colspan || 1, rowspan || 1, content || []);
}

describe('exportPptx', function () {
  it('exports a valid .pptx ArrayBuffer with [Content_Types].xml', async function () {
    const deck = createSlideDeck([]);
    const buffer = await exportPptx(deck);

    assert.ok(buffer instanceof ArrayBuffer, 'Should return ArrayBuffer');
    assert.ok(buffer.byteLength > 0, 'Should produce non-empty buffer');

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    assert.ok(
      zip.file('[Content_Types].xml'),
      'Should have [Content_Types].xml',
    );
  });

  it('exports slideLayoutId references for 5 layouts', async function () {
    const slides = [
      createSlide('slide-1', LayoutType.title),
      createSlide('slide-2', LayoutType.titleContent),
      createSlide('slide-3', LayoutType.twoColumn),
      createSlide('slide-4', LayoutType.section),
      createSlide('slide-5', LayoutType.blank),
    ];
    const deck = createSlideDeck(slides);
    const buffer = await exportPptx(deck);

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    const presXml = await zip.file('ppt/presentation.xml').async('text');
    assert.ok(presXml.includes('p:sldIdLst'), 'Should have slide ID list');

    const masterXml = await zip
      .file('ppt/slideMasters/slideMaster1.xml')
      .async('text');
    assert.ok(
      masterXml.includes('p:sldLayoutIdLst'),
      'Should have layout ID list in master',
    );
  });

  it('exports shapes with spTree containing xfrm and prstGeom', async function () {
    const shapes = [
      createShape('rect-1', 'rect', 100, 100, 200, 100, '#FF0000'),
      createShape('ellipse-1', 'ellipse', 300, 100, 150, 150, '#00FF00'),
      createShape('line-1', 'line', 100, 300, 200, 50, '#0000FF'),
    ];
    const slides = [createSlide('slide-1', LayoutType.blank, shapes)];
    const deck = createSlideDeck(slides);
    const buffer = await exportPptx(deck);

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    const slideXml = await zip.file('ppt/slides/slide1.xml').async('text');
    assert.ok(slideXml.includes('p:spTree'), 'Should have spTree');
    assert.ok(slideXml.includes('a:xfrm'), 'Should have xfrm for transform');
    assert.ok(
      slideXml.includes('a:prstGeom'),
      'Should have prstGeom for geometry',
    );
    assert.ok(slideXml.includes('prst="rect"'), 'Should have rect geometry');
    assert.ok(
      slideXml.includes('prst="ellipse"'),
      'Should have ellipse geometry',
    );
    assert.ok(slideXml.includes('prst="line"'), 'Should have line geometry');
  });

  it('exports text boxes with txBody containing runs', async function () {
    const paragraphs = [
      new Paragraph([
        new Run('Hello ', { bold: true }),
        new Run('World', { italic: true }),
      ]),
    ];
    const textBoxes = [createTextBox('tb-1', 100, 100, 300, 100, paragraphs)];
    const slides = [createSlide('slide-1', LayoutType.blank, textBoxes)];
    const deck = createSlideDeck(slides);
    const buffer = await exportPptx(deck);

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    const slideXml = await zip.file('ppt/slides/slide1.xml').async('text');
    assert.ok(slideXml.includes('a:txBody'), 'Should have txBody for text');
    assert.ok(slideXml.includes('a:p'), 'Should have paragraph');
    assert.ok(slideXml.includes('a:r'), 'Should have run');
    assert.ok(slideXml.includes('Hello'), 'Should contain text content');
  });

  it('exports images with blips and relationships', async function () {
    const imageDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const images = [
      createImage('img-1', 100, 100, 200, 150, imageDataUrl, 200, 150),
    ];
    const slides = [createSlide('slide-1', LayoutType.blank, images)];
    const deck = createSlideDeck(slides);
    const buffer = await exportPptx(deck);

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    const slideXml = await zip.file('ppt/slides/slide1.xml').async('text');
    assert.ok(slideXml.includes('p:pic'), 'Should have pic element for image');
    assert.ok(slideXml.includes('a:blip'), 'Should have blipFill with blip');

    const rels = await zip
      .file('ppt/slides/_rels/slide1.xml.rels')
      .async('text');
    assert.ok(rels.includes('rIdImg1'), 'Should have image relationship');
    assert.ok(rels.includes('image'), 'Should reference image type');

    const mediaFiles = Object.keys(zip.files).filter((f) =>
      f.startsWith('ppt/media/'),
    );
    assert.ok(mediaFiles.length > 0, 'Should have media files');
  });

  it('exports tables with tbl containing grid, rows, and cells', async function () {
    const table = createTable([
      createTableRow([
        createTableCell([new Paragraph([new Run('Cell 1')])]),
        createTableCell([new Paragraph([new Run('Cell 2')])]),
      ]),
      createTableRow([
        createTableCell([new Paragraph([new Run('Cell 3')])]),
        createTableCell([new Paragraph([new Run('Cell 4')])]),
      ]),
    ]);
    const slides = [createSlide('slide-1', LayoutType.blank, [table])];
    const deck = createSlideDeck(slides);
    const buffer = await exportPptx(deck);

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    const slideXml = await zip.file('ppt/slides/slide1.xml').async('text');
    assert.ok(slideXml.includes('a:tbl'), 'Should have table element');
    assert.ok(slideXml.includes('a:tblGrid'), 'Should have table grid');
    assert.ok(slideXml.includes('a:tr'), 'Should have table rows');
    assert.ok(slideXml.includes('a:tc'), 'Should have table cells');
    assert.ok(slideXml.includes('Cell 1'), 'Should contain cell text');
  });

  it('round-trips: export produces valid .pptx with all required parts', async function () {
    const slides = [
      createSlide('slide-1', LayoutType.title, [
        createShape('rect-1', 'rect', 50, 50, 200, 100, '#CCCCCC'),
        createTextBox('tb-1', 100, 100, 300, 100, [
          new Paragraph([
            new Run('Title Text', { bold: true, font: 'Arial', size: 24 }),
          ]),
        ]),
      ]),
    ];
    const deck = createSlideDeck(slides);
    const buffer = await exportPptx(deck);

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    // Check all required parts exist
    assert.ok(
      zip.file('[Content_Types].xml'),
      'Should have [Content_Types].xml',
    );
    assert.ok(zip.file('ppt/presentation.xml'), 'Should have presentation.xml');
    assert.ok(
      zip.file('ppt/_rels/presentation.xml.rels'),
      'Should have presentation relationships',
    );
    assert.ok(
      zip.file('ppt/slideMasters/slideMaster1.xml'),
      'Should have slide master',
    );
    assert.ok(
      zip.file('ppt/slideLayouts/slideLayout1.xml'),
      'Should have slide layout 1',
    );
    assert.ok(zip.file('ppt/slides/slide1.xml'), 'Should have slide 1');
    assert.ok(
      zip.file('ppt/slides/_rels/slide1.xml.rels'),
      'Should have slide 1 relationships',
    );
    assert.ok(zip.file('_rels/.rels'), 'Should have root relationships');
  });

  it('exports slide master with 5 layout placeholders', async function () {
    const slides = [createSlide('slide-1', LayoutType.blank)];
    const deck = createSlideDeck(slides);
    const buffer = await exportPptx(deck);

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    // Check that all 5 layouts are created
    for (let i = 1; i <= 5; i++) {
      const layoutXml = await zip
        .file(`ppt/slideLayouts/slideLayout${i}.xml`)
        .async('text');
      assert.ok(layoutXml, `Should have slideLayout${i}.xml`);
    }
  });

  it('handles empty slide deck', async function () {
    const deck = createSlideDeck([]);
    const buffer = await exportPptx(deck);

    assert.ok(buffer instanceof ArrayBuffer, 'Should return ArrayBuffer');
    assert.ok(buffer.byteLength > 0, 'Should produce non-empty buffer');

    const zip = new JSZip();
    await zip.loadAsync(Buffer.from(buffer));

    assert.ok(
      zip.file('[Content_Types].xml'),
      'Should have [Content_Types].xml',
    );
  });
});
