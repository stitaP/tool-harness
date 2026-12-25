// US0431: Office DOCX reader/writer
// Parses/writes .docx files using jszip and OOXML

import JSZip from 'jszip';

/**
 * Parse a .docx buffer and return a document model
 * @param {Buffer} buffer - Buffer containing .docx data
 * @returns {Promise<{paragraphs: {text: string}[]}>} Document model with paragraphs
 */
export async function parseDocx(buffer) {
  const zip = new JSZip();
  await zip.loadAsync(buffer);

  // Extract the document.xml content
  const docXml = await zip.file('word/document.xml').async('text');

  // Parse paragraphs from the XML
  const paragraphs = [];
  // Simple paragraph extraction - find <w:p> elements
  const paragraphMatches = docXml.match(/<w:p[^>]*>(.*?)<\/w:p>/gs);
  if (paragraphMatches) {
    for (const match of paragraphMatches) {
      // Extract text content from <w:t> elements within each paragraph
      const textMatches = match.match(/<w:t[^>]*>(.*?)<\/w:t>/gs);
      const text = textMatches
        ? textMatches.map((m) => stripWt(m)).join('')
        : '';
      if (text.trim()) {
        paragraphs.push({ text: text.trim() });
      }
    }
  }

  return { paragraphs };
}

/**
 * Write a document model to a .docx buffer
 * @param {Object} model - Document model with paragraphs
 * @param {string[]} model.paragraphs - Array of paragraph objects with text property
 * @returns {Promise<Buffer>} Buffer containing .docx data
 */
export async function writeDocx(model) {
  const zip = new JSZip();

  // Create document.xml with paragraphs
  let xml =
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">';
  xml += '<w:body>';
  for (const paragraph of model.paragraphs) {
    xml += `<w:p><w:t>${escapeXml(paragraph.text)}</w:t></w:p>`;
  }
  xml += '</w:body></w:document>';

  zip.file('word/document.xml', xml);
  zip.file('[Content_Types].xml', generateContentTypes());
  zip.file('_rels/.rels', generateRelationships());

  const content = await zip.generateAsync({ type: 'uint8array' });
  return Buffer.from(content);
}

/** Strip w:t XML tags */
function stripWt(text) {
  return text.replace(/<[^>]*>/g, '');
}

/** Escape XML special characters */
function escapeXml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

/** Generate Content Types XML */
function generateContentTypes() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="xml" ContentType="application/xml" />
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml" />
</Types>`;
}

/** Generate Relationships XML */
function generateRelationships() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml" />
</Relationships>`;
}
