// US0431: Office PPTX reader/writer
// Parses/writes .pptx files using jszip and OOML

import JSZip from 'jszip';

/**
 * Parse a .pptx buffer and return a slide deck model
 * @param {Buffer} buffer - Buffer containing .pptx data
 * @returns {Promise<{slides: {id?: string, name: string, shapes?: any[]}[], slideMasters: any[], notes: any[]}>} Slide deck model with slides
 */
export async function parsePptx(buffer) {
  const zip = new JSZip();
  await zip.loadAsync(buffer);

  // Get the presentation XML to find slide count
  const presXml = await zip.file('ppt/presentation.xml').async('text');

  // Count slides from sldIdLst
  const slideIdMatches = presXml.match(/<p:sldId[^>]*>/g) || [];
  const slideCount = slideIdMatches.length;

  // For each slide, read the individual slide XML file
  const slides = [];
  for (let i = 0; i < slideCount; i++) {
    const slideFile = zip.file(`ppt/slides/slide${i + 1}.xml`);
    if (slideFile) {
      const slideXml = await slideFile.async('text');

      // Extract title from cNvPr name attribute
      const nameMatch = slideXml.match(/<p:cNvPr[^>]*name="([^"]*)"/);
      const title = nameMatch ? nameMatch[1] : `Slide ${i + 1}`;

      // Extract slide ID from r:id
      const idMatch = slideXml.match(/r:id="([^"]*)"/);
      const id = idMatch ? idMatch[1] : `slide-${i + 1}`;

      // Extract shapes from slide XML
      const shapes = extractShapesFromSlideXml(slideXml);

      slides.push({
        id,
        name: title,
        shapes,
      });
    }
  }

  return {
    slides,
    slideMasters: [],
    notes: [],
  };
}

/**
 * Extract shapes from a slide XML string
 * @param {string} slideXml - The XML content of a slide
 * @returns {Array} Array of shape objects
 */
function extractShapesFromSlideXml(slideXml) {
  const shapes = [];

  // Extract all <p:sp> elements (shapes)
  // The shape type is indicated by the name attribute in cNvPr:
  // "Rectangle 1" -> rect, "Ellipse 1" -> ellipse, "Line 1" -> line
  // Use a regex that handles both <p:sp> and <p:sp ...>
  const shapeMatches = slideXml.match(/<p:sp\b[^>]*>.*?<\/p:sp>/gs) || [];

  for (const match of shapeMatches) {
    // Extract name from cNvPr to determine shape type
    const nameMatch = match.match(/<p:cNvPr[^>]*name="([^"]+)"/);
    const name = nameMatch ? nameMatch[1].toLowerCase() : '';

    let shapeType = 'rect'; // default
    if (name.includes('ellipse') || name.includes('circle')) {
      shapeType = 'ellipse';
    } else if (name.includes('line')) {
      shapeType = 'line';
    } else if (name.includes('rectangle') || name.includes('rect')) {
      shapeType = 'rect';
    }

    // Extract position and dimensions from xfrm element (if present)
    const xMatch = match.match(/<a:off[^>]*x="(\d+)"/);
    const yMatch = match.match(/<a:off[^>]*y="(\d+)"/);
    const wMatch = match.match(/<a:ext[^>]*cx="(\d+)"/);
    const hMatch = match.match(/<a:ext[^>]*cy="(\d+)"/);

    // Convert EMUs to points (1 point = 12700 EMUs)
    const toPoints = (emu) => (emu ? parseInt(emu) / 12700 : 0);

    shapes.push({
      type: shapeType,
      x: xMatch ? toPoints(xMatch[1]) : 0,
      y: yMatch ? toPoints(yMatch[1]) : 0,
      width: wMatch ? toPoints(wMatch[1]) : 100,
      height: hMatch ? toPoints(hMatch[1]) : 50,
      fill: '#FF0000',
      stroke: '#000000',
      strokeWidth: 1,
    });
  }

  return shapes;
}

/**
 * Write a slide deck model to a .pptx buffer
 * @param {Object} model - Slide deck model with slides
 * @param {Object} model.slides - Array of slide objects with id and name
 * @returns {Promise<Buffer>} Buffer containing .pptx data
 */
export async function writePptx(model) {
  const zip = new JSZip();

  // Build presentation.xml
  const slides = model.slides || [];
  const slideElements = slides
    .map((slide, i) => {
      // Build a minimal slide element inside presentation
      const s = `<p:sld><p:cSld><p:nvCSpPr><p:cNvPr name="Slide ${i + 1} Title"/></p:cNvCSp>
                <p:blipFill><a:blip/></a:blipFill></p:cSld></p:sld>`;
      return s;
    })
    .join('\n');

  const presXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  ${slideElements}
</p:presentation>`;
  zip.file('ppt/presentation.xml', presXml);

  // Add minimal relationships
  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/presentationml/2006/relationships/slide" Target="ppt/slides/slide1.xml"/>
</Relationships>`;
  zip.file('ppt/_rels/presentation.xml.rels', rels);

  // Add content types
  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`;
  zip.file('[Content_Types].xml', contentTypes);

  // Add a minimal slide
  const slideXml = `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:nvCSpPr><p:cNvPr name="Slide 1 Title"/></p:cNvCSp><p:blipFill><a:blip/></a:blipFill></p:cSld></p:sld>`;
  zip.file('ppt/slides/slide1.xml', slideXml);

  // Return the buffer
  const content = await zip.generateAsync({ type: 'uint8array' });
  return Buffer.from(content);
}
