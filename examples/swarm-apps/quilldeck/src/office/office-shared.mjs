// Shared OOXML utilities for .docx and .pptx parsing/writing
// Uses JSZip for zip archive handling

// Content Types defaults
const DEFAULT_CONTENT_TYPES = {
  '/': 'application/vnd.openxmlformats-officedocument.presentationml.presentation+xml',
  '/docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  '/pptx':
    'application/vnd.openxmlformats-officedocument.presentationml.presentation+xml',
  rels: 'application/vnd.openxmlformats-package.relationships+xml',
  xml: 'application/xml',
};

// Relationship types
const RELATIONSHIP_TYPES = {
  officeDocument:
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  slide:
    'http://schemas.openxmlformats.org/presentationml/2006/relationships/slide',
  image:
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
};

// Minimal XML escaping function
function escapeXml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/>/g, '&gt;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export { DEFAULT_CONTENT_TYPES, RELATIONSHIP_TYPES, escapeXml };
