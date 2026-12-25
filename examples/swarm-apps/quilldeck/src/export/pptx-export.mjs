// US0435: Implement .pptx export adapter (core content)
// Exports a QuillDeck SlideDeck to .pptx ArrayBuffer, preserving
// slides, layouts, shapes, text, images, and tables.

import JSZip from 'jszip';
import { LayoutType, LAYOUTS, ShapeType } from '../slides/model.mjs';
import { Paragraph, Run } from '../document/model.ts';

// ---------------------------------------------------------------------------
// Helper: escape XML
// ---------------------------------------------------------------------------
function escapeXml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// ---------------------------------------------------------------------------
// Helper: generate Content Types XML for .pptx
// ---------------------------------------------------------------------------
function generateContentTypes(imageCount) {
  const imageOverrides = [];
  for (let i = 1; i <= imageCount; i++) {
    imageOverrides.push(
      `  <Override PartName="/ppt/media/image${i}.png" ContentType="image/png" />`,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
${imageOverrides.join('\n')}
</Types>`;
}

// ---------------------------------------------------------------------------
// Helper: generate relationships XML
// ---------------------------------------------------------------------------
function generateRelationships(rels) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${rels.map((r) => `  <Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join('\n')}
</Relationships>`;
}

// ---------------------------------------------------------------------------
// Helper: convert run formatting to a:pPr
// ---------------------------------------------------------------------------
function buildRunXml(run) {
  const text = run.text || '';
  const formatting = run.formatting || {};

  let rPr = '';
  if (formatting.bold) rPr += '<a:b/>';
  if (formatting.italic) rPr += '<a:i/>';
  if (formatting.underline) rPr += '<a:u/>';
  if (formatting.color)
    rPr += `<a:solidFill><a:srgbClr val="${formatting.color}"/></a:solidFill>`;
  if (formatting.size) {
    const size = formatting.size;
    rPr += `<a:latin typeface="Arial"/>`;
  }

  const rPrXml = rPr ? `<a:rPr>${rPr}</a:rPr>` : '';
  return `<a:r>${rPrXml}<a:t>${escapeXml(text)}</a:t></a:r>`;
}

// ---------------------------------------------------------------------------
// Helper: build paragraph XML
// ---------------------------------------------------------------------------
function buildParagraphXml(paragraph) {
  if (!paragraph || !paragraph.runs) return '<a:p/>';

  const runsXml = paragraph.runs.map(buildRunXml).join('');
  return `<a:p>${runsXml}</a:p>`;
}

// ---------------------------------------------------------------------------
// Helper: build table cell XML
// ---------------------------------------------------------------------------
function buildTableCellXml(cell) {
  const content = cell.content || [];
  const paragraphs = content.map(buildParagraphXml).join('');
  return `<a:tc><a:tcPr><a:tblCellMar><a:tl mar="86400"/><a:tr mar="86400"/><a:br mar="86400"/><a:bl mar="86400"/></a:tcPr>${paragraphs}</a:tc>`;
}

// ---------------------------------------------------------------------------
// Helper: build table XML
// ---------------------------------------------------------------------------
function buildTableXml(table) {
  if (!table || !table.rows) return '';

  const rows = table.rows || [];
  const colCount = rows.reduce(
    (max, row) => Math.max(max, (row.cells || []).length),
    0,
  );

  // Build grid
  const gridCols = Array(colCount)
    .fill(0)
    .map((_, i) => `<a:gridCol w="100"/>`)
    .join('');

  // Build rows
  const rowElements = rows
    .map((row) => {
      const cells = row.cells || [];
      const cellElements = cells.map(buildTableCellXml).join('');
      return `<a:tr>${cellElements}</a:tr>`;
    })
    .join('');

  return `<a:tbl><a:tblPr/><a:tblGrid>${gridCols}</a:tblGrid><a:tr>${rowElements}</a:tr></a:tbl>`;
}

// ---------------------------------------------------------------------------
// Helper: build shape XML (sp:sp with xfrm, prstGeom, txBody)
// ---------------------------------------------------------------------------
function buildShapeXml(shape, imageCount, imageMap) {
  const x = shape.x || 0;
  const y = shape.y || 0;
  const w = shape.width || 100;
  const h = shape.height || 50;

  // Convert to EMUs (English Metric Units) - 1 point = 12700 EMUs
  const toEmu = (val) => Math.round((val || 0) * 12700);

  const xfrm = `<a:xfrm><a:off x="${toEmu(x)}" y="${toEmu(y)}"/>
<a:ext cx="${toEmu(w)}" cy="${toEmu(h)}"/></a:xfrm>`;

  let prstGeom = '';
  let txBody = '';

  if (shape.type === 'rect') {
    prstGeom = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  } else if (shape.type === 'ellipse') {
    prstGeom = '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>';
  } else if (shape.type === 'line') {
    prstGeom = '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>';
  }

  // Handle fill
  let fill = '';
  if (shape.fill && shape.fill !== 'none') {
    fill = `<a:solidFill><a:srgbClr val="${shape.fill}"/></a:solidFill>`;
  }

  // Handle stroke
  let stroke = '';
  if (shape.stroke) {
    stroke = `<a:ln w="${toEmu(shape.strokeWidth || 1)}"><a:solidFill><a:srgbClr val="${shape.stroke}"/></a:solidFill></a:ln>`;
  }

  // Handle text content (for TextBox)
  if (shape.paragraphs && shape.paragraphs.length > 0) {
    const paragraphs = shape.paragraphs.map(buildParagraphXml).join('');
    txBody = `<a:txBody>${paragraphs}</a:txBody>`;
  }

  // Handle image content - check for src property (Image class has src, not type='image')
  if (shape.src && typeof shape.src === 'string') {
    const imgId = imageMap.get(shape);
    if (imgId) {
      return `<p:pic><p:nvPic><p:cNvPr id="1" name="image${imgId}.png"/>
<p:cNvPicPr/>
<p:nvPr/></p:nvPic>
<p:blipFill><a:blip r:embed="rIdImg${imgId}"/></a:blipFill>
${xfrm}</p:pic>`;
    }
  }

  // Handle table content
  if (shape.rows) {
    const tableXml = buildTableXml(shape);
    return `<p:graphicFrame><p:nvGraphicFrame><p:cNvPr id="1" name="table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFrame>${xfrm}${tableXml}</p:graphicFrame>`;
  }

  // Generate shape name from type for round-trip fidelity
  const shapeName =
    shape.type === 'ellipse'
      ? 'Ellipse 1'
      : shape.type === 'line'
        ? 'Line 1'
        : 'Rectangle 1';

  return `<p:sp><p:nvSpPr><p:cNvPr id="1" name="${shapeName}"/><p:cNvSpPr/></p:nvSpPr>
${xfrm}${prstGeom}${fill}${stroke}${txBody}</p:sp>`;
}

// ---------------------------------------------------------------------------
// Helper: build slide layout XML
// ---------------------------------------------------------------------------
function buildSlideLayoutXml(layout, index) {
  const placeholders = layout.placeholders || [];
  const placeholderElements = placeholders
    .map((p) => {
      const x = p.x || 0;
      const y = p.y || 0;
      const w = p.width || 100;
      const h = p.height || 50;
      const toEmu = (val) => Math.round((val || 0) * 12700);

      return `<p:sp><p:nvSp><p:cNvPr id="${p.id}" name="${p.type}Placeholder"/>
<p:cNvSpPr/>
<p:nvPr/></p:nvSp>
<p:spPr><a:xfrm><a:off x="${toEmu(x)}" y="${toEmu(y)}"/>
<a:ext cx="${toEmu(w)}" cy="${toEmu(h)}"/></a:xfrm></p:spPr>
<p:txBody><a:p/></p:txBody></p:sp>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  type="slide">
  <p:cSld>
    <p:spTree>
${placeholderElements}
    </p:spTree>
  </p:cSld>
</p:sldLayout>`;
}

// ---------------------------------------------------------------------------
// Helper: build slide master XML
// ---------------------------------------------------------------------------
function buildSlideMasterXml(layoutCount) {
  const layoutRefs = [];
  for (let i = 1; i <= layoutCount; i++) {
    layoutRefs.push(`<p:sldLayoutIdLst>
  <p:sldLayoutId id="${i}" r:id="rId${i + 1}"/>
</p:sldLayoutIdLst>`);
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree/>
  </p:cSld>
  <p:sldLayoutIdLst>
${layoutRefs.map((r) => '    ' + r.split('\n')[1]).join('\n')}
  </p:sldLayoutIdLst>
</p:sldMaster>`;
}

// ---------------------------------------------------------------------------
// Helper: build slide XML
// ---------------------------------------------------------------------------
function buildSlideXml(slide, imageCount, imageMap) {
  const shapes = slide.shapes || [];
  const shapeElements = shapes
    .map((shape) => buildShapeXml(shape, imageCount, imageMap))
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
${shapeElements}
    </p:spTree>
  </p:cSld>
</p:sld>`;
}

// ---------------------------------------------------------------------------
// Main export function
// ---------------------------------------------------------------------------
export async function exportPptx(slideDeck) {
  const zip = new JSZip();
  const slides = slideDeck.slides || [];
  const layouts = slideDeck.layouts || LAYOUTS;

  // Track images for media files
  const imageCount = { current: 0 };
  const images = [];
  const imageMap = new Map();

  // Collect all images from slides
  for (const slide of slides) {
    if (slide.shapes) {
      for (const shape of slide.shapes) {
        // Check for Image objects (have src property but no type='image')
        if (
          shape.src &&
          typeof shape.src === 'string' &&
          shape.src.startsWith('data:image')
        ) {
          imageMap.set(shape, imageCount.current + 1);
          images.push(shape);
        }
      }
    }
  }
  imageCount.current = images.length;

  // Build presentation.xml
  const slideElements = slides
    .map((slide, i) => {
      const layoutId = getLayoutId(slide.layout);
      return `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree/>
  </p:cSld>
  <p:clrMapOvr><a:clrMap/></p:clrMapOvr>
</p:sld>`;
    })
    .join('\n');

  const presXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
${slides.map((s, i) => `    <p:sldId id="${i + 2}" r:id="rIdSld${i + 1}"/>`).join('\n')}
  </p:sldIdLst>
  <p:sldSz cx="9144000" cy="5148000" />
  <p:notesSz cx="9144000" cy="6858000" />
</p:presentation>`;

  zip.file('ppt/presentation.xml', presXml);

  // Build presentation relationships
  const presRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
${slides.map((s, i) => `  <Relationship Id="rIdSld${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('\n')}
</Relationships>`;

  zip.file('ppt/_rels/presentation.xml.rels', presRels);

  // Build slide master
  const layoutCount = Object.keys(layouts).length;
  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    buildSlideMasterXml(layoutCount),
  );

  // Build slide layouts
  const layoutNames = [
    'title',
    'titleContent',
    'twoColumn',
    'section',
    'blank',
  ];
  for (let i = 0; i < layoutCount; i++) {
    const layoutType = layoutNames[i];
    const layoutDef = layouts[layoutType];
    if (layoutDef) {
      zip.file(
        `ppt/slideLayouts/slideLayout${i + 1}.xml`,
        buildSlideLayoutXml(layoutDef, i + 1),
      );
    }
  }

  // Build slide layout relationships
  const layoutRels = [];
  for (let i = 1; i <= layoutCount; i++) {
    layoutRels.push(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout${i}.xml"/>
</Relationships>`);
    zip.file(
      `ppt/slideMasters/_rels/slideMaster1.xml.rels`,
      layoutRels.join('\n'),
    );
  }

  // Build slides
  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    zip.file(
      `ppt/slides/slide${i + 1}.xml`,
      buildSlideXml(slide, imageCount, imageMap),
    );
  }

  // Build slide relationships
  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    const layoutId = getLayoutId(slide.layout);

    // Check for images in this slide
    const slideImages = [];
    if (slide.shapes) {
      for (const shape of slide.shapes) {
        if (imageMap.has(shape)) {
          const imgId = imageMap.get(shape);
          slideImages.push(
            `  <Relationship Id="rIdImg${imgId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${imgId}.png"/>`,
          );
        }
      }
    }

    const slideRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout${layoutId}.xml"/>
${slideImages.join('\n')}
</Relationships>`;
    zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, slideRels);
  }

  // Add images to media folder
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    if (img.src && img.src.startsWith('data:image')) {
      // Extract base64 data from data URL
      const base64Data = img.src.split(',')[1];
      zip.file(`ppt/media/image${i + 1}.png`, base64Data, { base64: true });
    }
  }

  // Build content types
  zip.file('[Content_Types].xml', generateContentTypes(imageCount.current));

  // Build root relationships
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`;

  zip.file('_rels/.rels', rootRels);

  // Generate the zip file
  const content = await zip.generateAsync({ type: 'uint8array' });
  return content.buffer.slice(
    content.byteOffset,
    content.byteOffset + content.byteLength,
  );
}

// ---------------------------------------------------------------------------
// Helper: get layout ID from layout type
// ---------------------------------------------------------------------------
function getLayoutId(layoutType) {
  const layoutMap = {
    [LayoutType.title]: 1,
    [LayoutType.titleContent]: 2,
    [LayoutType.twoColumn]: 3,
    [LayoutType.section]: 4,
    [LayoutType.blank]: 5,
  };
  return layoutMap[layoutType] || 5;
}
