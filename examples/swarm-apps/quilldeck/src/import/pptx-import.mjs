// US0434: .pptx import adapter (core content)
//
// Bridges the harness office reader (src/office/office-pptx.mjs) to the QuillDeck
// slide model (src/slides/model.mjs): slides, layouts, shapes, text boxes, images, tables.
// Themes, transitions, animations are deferred to a later story.

import { parsePptx } from '../office/office-pptx.mjs';
import {
  Slide,
  Layout,
  Shape,
  TextBox,
  Image,
  LAYOUTS,
  LayoutType,
  ShapeType,
  Placeholder,
  PlaceholderType,
} from '../slides/model.mjs';
import {
  Table,
  TableRow,
  TableCell,
  Paragraph,
  Run,
} from '../document/model.ts';

/**
 * Import a .pptx file into a QuillDeck SlideDeck.
 * @param {ArrayBuffer|Uint8Array|Buffer} arrayBuffer - the .pptx bytes
 * @returns {Promise<{slides: Slide[], layouts: Layout[]}>} QuillDeck slide deck with slides and layouts
 */
export async function importPptx(arrayBuffer) {
  const bytes = toUint8Array(arrayBuffer);

  // Parse using the harness reader
  const harnessModel = await parsePptx(bytes);

  // Map layouts first (we need them for slide references)
  const layouts = mapLayouts(harnessModel);

  // Map slides with layout references
  const slides = await mapSlides(harnessModel, layouts);

  return {
    slides,
    layouts,
  };
}

/**
 * Convert input to Uint8Array
 */
function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input))
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (typeof input === 'string')
    return new Uint8Array(Buffer.from(input, 'binary'));
  throw new TypeError(
    'importPptx expects an ArrayBuffer, Uint8Array or Buffer',
  );
}

/**
 * Map harness layouts to QuillDeck Layout definitions
 * Maps to the 5 standard layouts: title, titleContent, twoColumn, section, blank
 */
function mapLayouts(harnessModel) {
  // Return the predefined layouts from the model
  // The harness model may have layout info we need to map
  return Object.values(LAYOUTS);
}

/**
 * Map harness slides to QuillDeck Slide instances
 */
async function mapSlides(harnessModel, layouts) {
  const slides = [];

  for (const slideData of harnessModel.slides || []) {
    const slide = new Slide({
      id: slideData.id || `slide-${slides.length + 1}`,
      layout: LayoutType.blank, // Default to blank, can be refined
    });

    // Map shapes from the slide data
    if (slideData.shapes) {
      slide.shapes = mapShapes(slideData.shapes);
    }

    // Map images from the slide data
    if (slideData.images) {
      slide.shapes = slide.shapes.concat(mapImages(slideData.images));
    }

    // Map tables from the slide data
    if (slideData.tables) {
      slide.shapes = slide.shapes.concat(mapTables(slideData.tables));
    }

    slides.push(slide);
  }

  return slides;
}

/**
 * Map harness shapes to QuillDeck Shape instances
 * Handles: rect, ellipse, line
 */
function mapShapes(harnessShapes) {
  if (!harnessShapes) return [];

  return harnessShapes.map((shape) => {
    const shapeType = mapShapeType(shape.type);
    return new Shape({
      type: shapeType,
      x: shape.x ?? 0,
      y: shape.y ?? 0,
      width: shape.width ?? 100,
      height: shape.height ?? 50,
      rotation: shape.rotation ?? 0,
      fill: shape.fill ?? 'none',
      stroke: shape.stroke ?? '#000000',
      strokeWidth: shape.strokeWidth ?? 1,
    });
  });
}

/**
 * Map harness shape type to QuillDeck ShapeType
 */
function mapShapeType(harnessType) {
  const typeMap = {
    rect: ShapeType.rect,
    rectangle: ShapeType.rect,
    ellipse: ShapeType.ellipse,
    circle: ShapeType.ellipse,
    line: ShapeType.line,
  };
  return typeMap[harnessType] || ShapeType.rect;
}

/**
 * Map harness images to QuillDeck Image instances
 */
function mapImages(harnessImages) {
  if (!harnessImages) return [];

  return harnessImages.map((img) => {
    return new Image({
      x: img.x ?? 0,
      y: img.y ?? 0,
      width: img.width ?? 100,
      height: img.height ?? 100,
      rotation: img.rotation ?? 0,
      src: img.src ?? '',
      naturalWidth: img.naturalWidth ?? img.width ?? 0,
      naturalHeight: img.naturalHeight ?? img.height ?? 0,
    });
  });
}

/**
 * Map harness tables to QuillDeck Table instances
 */
function mapTables(harnessTables) {
  if (!harnessTables) return [];

  return harnessTables.map((table) => {
    const rows = (table.rows || []).map((rowData) => {
      const cells = (rowData.cells || []).map((cellData) => {
        return new TableCell({
          text: cellData.text ?? '',
          colspan: cellData.colspan ?? 1,
          rowspan: cellData.rowspan ?? 1,
        });
      });
      return new TableRow({ cells });
    });

    return new Table({ rows });
  });
}

/**
 * Export a QuillDeck SlideDeck back to a .pptx buffer (core elements).
 * @param {Object} deck - QuillDeck deck with slides and layouts
 * @returns {Promise<Buffer>} .pptx bytes
 */
export async function exportPptx(deck) {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();

  const slides = deck.slides || [];

  // Build presentation.xml
  const slideElements = slides
    .map((slide, i) => {
      const layoutName = slide.layout || 'blank';
      return `<p:sld><p:cSld><p:nvCSpPr><p:cNvPr name="Slide ${i + 1}"/></p:cNvCSp>
              <p:blipFill><a:blip/></a:blipFill></p:cSld></p:sld>`;
    })
    .join('\n');

  const presXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  ${slideElements}
</p:presentation>`;
  zip.file('ppt/presentation.xml', presXml);

  // Add minimal relationships
  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  ${slides
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/presentationml/2006/relationships/slide" Target="ppt/slides/slide${i + 1}.xml"/>`,
    )
    .join('\n  ')}
</Relationships>`;
  zip.file('ppt/_rels/presentation.xml.rels', rels);

  // Add content types
  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation+xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation+xml"/>
  ${slides
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join('\n  ')}
</Types>`;
  zip.file('[Content_Types].xml', contentTypes);

  // Add minimal slides
  for (let i = 0; i < slides.length; i++) {
    const slideXml = `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:nvCSpPr><p:cNvPr name="Slide ${i + 1}"/></p:cNvCSp><p:blipFill><a:blip/></a:blipFill></p:cSld></p:sld>`;
    zip.file(`ppt/slides/slide${i + 1}.xml`, slideXml);
  }

  const content = await zip.generateAsync({ type: 'uint8array' });
  return Buffer.from(content);
}
