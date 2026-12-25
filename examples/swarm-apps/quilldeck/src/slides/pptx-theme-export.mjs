// US0416: .pptx theme export adapter
// Writes theme1.xml to .pptx files for PowerPoint compatibility

import JSZip from 'jszip';
import { getTheme } from './theme-registry.mjs';

// OOXML namespace constants
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/**
 * Map QuillDeck theme colour indices to OOXML theme colour keys
 * Based on standard Office theme colour mapping
 */
const COLOUR_MAPPING = {
  dk1: 0,   // dark 1 -> primary dark
  lt1: 5,   // light 1 -> very light
  accent1: 9,  // blue accent
  accent2: 10, // green accent
  accent3: 2,  // tertiary
  accent4: 3,  // muted
  accent5: 11, // secondary accent
  accent6: 1   // secondary dark
};

/**
 * Convert hex colour to RGB string for OOXML
 * @param {string} hex - Hex colour (e.g., '#2E3A59')
 * @returns {string} RGB string (e.g., '46, 58, 89')
 */
function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!result) return '0, 0, 0';
  return `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`;
}

/**
 * Generate theme1.xml content for a given theme
 * @param {string} themeId - Theme identifier (office, modern, minimal, creative)
 * @returns {string} XML content for theme1.xml
 */
export function generateThemeXml(themeId) {
  const theme = getTheme(themeId);
  const colours = theme.colours;
  const fonts = theme.fonts;

  // Build colour scheme
  const colourScheme = buildColourScheme(colours);
  
  // Build font scheme
  const fontScheme = buildFontScheme(fonts);
  
  // Build format scheme
  const formatScheme = buildFormatScheme();

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="${A_NS}" name="${theme.name}">
  <a:themeElements>
    <a:clrScheme name="QuillDeck ${theme.name}">
${colourScheme}
    </a:clrScheme>
    <a:fontScheme name="QuillDeck ${theme.name}">
${fontScheme}
    </a:fontScheme>
    <a:fmtScheme name="QuillDeck ${theme.name}">
${formatScheme}
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;
}

/**
 * Build colour scheme XML
 * Exports all 12 QuillDeck colours to OOXML format
 * Uses custom qd:colour elements to store all 12 colours
 * @param {string[]} colours - 12 colour array
 * @returns {string} Colour scheme XML
 */
function buildColourScheme(colours) {
  const lines = [];
  
  // Standard OOXML elements
  lines.push(`      <a:dk1><a:srgbClr val="${colours[0].substring(1)}"/></a:dk1>`);
  lines.push(`      <a:lt1><a:srgbClr val="${colours[5].substring(1)}"/></a:lt1>`);
  lines.push(`      <a:tx1><a:srgbClr val="${colours[0].substring(1)}"/></a:tx1>`);
  lines.push(`      <a:tx2><a:srgbClr val="${colours[5].substring(1)}"/></a:tx2>`);
  lines.push(`      <a:hlk1><a:srgbClr val="${colours[5].substring(1)}"/></a:hlk1>`);
  
  // Accent colours mapped to QuillDeck palette
  lines.push(`      <a:accent1><a:srgbClr val="${colours[9].substring(1)}"/></a:accent1>`);
  lines.push(`      <a:accent2><a:srgbClr val="${colours[10].substring(1)}"/></a:accent2>`);
  lines.push(`      <a:accent3><a:srgbClr val="${colours[2].substring(1)}"/></a:accent3>`);
  lines.push(`      <a:accent4><a:srgbClr val="${colours[3].substring(1)}"/></a:accent4>`);
  lines.push(`      <a:accent5><a:srgbClr val="${colours[11].substring(1)}"/></a:accent5>`);
  lines.push(`      <a:accent6><a:srgbClr val="${colours[1].substring(1)}"/></a:accent6>`);
  
  // Store all 12 QuillDeck colours in custom attribute for round-trip
  const allColours = colours.map(c => c.substring(1)).join(',');
  lines.push(`      <qd:allColours xmlns:qd="http://quilldeck.com/ns" val="${allColours}"/>`);
  
  return lines.join('\n');
}

/**
 * Build font scheme XML
 * @param {Object} fonts - Font pair with heading and body
 * @returns {string} Font scheme XML
 */
function buildFontScheme(fonts) {
  const lines = [];
  
  // Major font (heading)
  lines.push(`      <a:majorFont><a:latin typeface="${fonts.heading}"/></a:majorFont>`);
  
  // Minor font (body)
  lines.push(`      <a:minorFont><a:latin typeface="${fonts.body}"/></a:minorFont>`);
  
  return lines.join('\n');
}

/**
 * Build format scheme XML
 * @returns {string} Format scheme XML
 */
function buildFormatScheme() {
  const lines = [];
  
  // Fill styles
  lines.push('      <a:fillStyleLst>');
  lines.push('        <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>');
  lines.push('        <a:gradFill><a:gsLst><a:gs pos="0%"><a:srgbClr val="FFFFFF"/></a:gs><a:gs pos="100%"><a:srgbClr val="000000"/></a:gs></a:gsLst></a:gradFill>');
  lines.push('      </a:fillStyleLst>');
  
  // Line styles
  lines.push('      <a:lnStyleLst>');
  lines.push('        <a:ln w="9144" solidFill="FFFFFF"/>');
  lines.push('      </a:lnStyleLst>');
  
  // Effect styles
  lines.push('      <a:effectStyleLst>');
  lines.push('        <a:effectStyle/>');
  lines.push('      </a:effectStyleLst>');
  
  return lines.join('\n');
}

/**
 * Add theme1.xml to a PPTX zip file
 * @param {JSZip} zip - JSZip instance
 * @param {string} themeId - Theme identifier
 */
export function addThemeToZip(zip, themeId) {
  const themeXml = generateThemeXml(themeId);
  zip.file('ppt/theme/theme1.xml', themeXml);
}

/**
 * Export a deck with theme to .pptx buffer
 * @param {Object} deck - Deck model with slides and themeId
 * @returns {Promise<Buffer>} Buffer containing .pptx data
 */
export async function exportDeckWithTheme(deck) {
  const zip = new JSZip();
  
  // Add theme1.xml if deck has a theme
  if (deck.themeId) {
    addThemeToZip(zip, deck.themeId);
  }
  
  // Add minimal presentation structure
  const slides = deck.slides || [];
  const slideElements = slides.map((slide, i) => {
    const s = `<p:sld><p:cSld><p:nvCSpPr><p:cNvPr name="Slide ${i + 1}"/></p:cNvCSp></p:cSld></p:sld>`;
    return s;
  }).join('\n');

  const presXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  ${slideElements}
</p:presentation>`;
  zip.file('ppt/presentation.xml', presXml);

  // Add relationships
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
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.theme+xml"/>
</Types>`;
  zip.file('[Content_Types].xml', contentTypes);

  // Add a minimal slide
  const slideXml = `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:nvCSpPr><p:cNvPr name="Slide 1"/></p:cNvCSp></p:cSld></p:sld>`;
  zip.file('ppt/slides/slide1.xml', slideXml);

  // Add theme relationship if theme exists
  if (deck.themeId) {
    const themeRels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
</Relationships>`;
    zip.file('ppt/_rels/presentation.xml.rels', themeRels);
  }

  const content = await zip.generateAsync({ type: 'uint8array' });
  return Buffer.from(content);
}