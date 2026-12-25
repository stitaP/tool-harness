// Office Open XML (.docx and .pptx) text extractors.
// Uses pure-Node ZIP parsing (src/extractors/zip.mjs) and XML extraction.

import { readZipEntries } from './zip.mjs';

export function decodeXmlEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function cleanLine(text) {
  return decodeXmlEntities(text).replace(/[ \t]+/g, ' ').trim();
}

function extractWordParagraphs(xml) {
  const lines = [];
  const pMatches = xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g);
  for (const m of pMatches) {
    const body = m[1];
    const styleMatch = body.match(/<w:pStyle[^>]*w:val="([^"]+)"/);
    const style = styleMatch ? styleMatch[1] : '';

    // Preserve line breaks and tabs inside a paragraph before extracting <w:t>.
    const normalized = body
      .replace(/<w:tab\s*\/>/g, '\t')
      .replace(/<w:br\s*\/>/g, '\n');

    const parts = [];
    for (const t of normalized.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)) {
      parts.push(t[1]);
    }
    const text = cleanLine(parts.join(''));
    if (!text) continue;

    const headingMatch = style.match(/^Heading(\d)$/i) || style.match(/^Title$/i);
    if (headingMatch) {
      const level = headingMatch[1] ? Math.min(6, Number(headingMatch[1])) : 1;
      lines.push(`${'#'.repeat(level)} ${text}`);
    } else {
      lines.push(text);
    }
  }
  return lines;
}

/**
 * Extract structured text from a .docx buffer.
 * @param {Buffer|Uint8Array} buffer
 * @returns {{ text: string, sections: number }}
 */
export function extractDocx(buffer) {
  const entries = readZipEntries(buffer);
  const docBuf = entries.get('word/document.xml');
  if (!docBuf) {
    throw new Error('Invalid DOCX: missing word/document.xml');
  }

  const lines = extractWordParagraphs(docBuf.toString('utf8'));

  // Include footnotes or endnotes if present.
  for (const extraName of ['word/footnotes.xml', 'word/endnotes.xml']) {
    const extra = entries.get(extraName);
    if (extra) {
      const extraLines = extractWordParagraphs(extra.toString('utf8'));
      if (extraLines.length > 0) {
        lines.push('## Notes', ...extraLines);
      }
    }
  }

  const text = lines.join('\n\n').trim();
  const sections = lines.filter((l) => l.startsWith('#')).length || 1;
  return { text, sections };
}

function extractDrawingParagraphs(xml) {
  const lines = [];
  for (const p of xml.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g)) {
    const parts = [];
    for (const t of p[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)) {
      parts.push(t[1]);
    }
    const text = cleanLine(parts.join(''));
    if (text) lines.push(text);
  }
  return lines;
}

/**
 * Extract slide-by-slide text (plus speaker notes) from a .pptx buffer.
 * @param {Buffer|Uint8Array} buffer
 * @returns {{ text: string, slideCount: number }}
 */
export function extractPptx(buffer) {
  const entries = readZipEntries(buffer);
  const slides = [];

  for (const [name, data] of entries.entries()) {
    const m = name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
    if (m) {
      slides.push({ num: Number(m[1]), data });
    }
  }

  if (slides.length === 0) {
    throw new Error('Invalid PPTX: no ppt/slides/slide*.xml entries found');
  }

  slides.sort((a, b) => a.num - b.num);

  const sections = [];
  for (const slide of slides) {
    const lines = extractDrawingParagraphs(slide.data.toString('utf8'));
    const notesData = entries.get(`ppt/notesSlides/notesSlide${slide.num}.xml`);
    const notesLines = notesData ? extractDrawingParagraphs(notesData.toString('utf8')) : [];

    const heading = lines[0] ? `Slide ${slide.num}: ${lines[0]}` : `Slide ${slide.num}`;
    const body = lines.slice(lines[0] ? 1 : 0);
    const block = [`## ${heading}`, ...body];
    if (notesLines.length > 0) {
      block.push(`Speaker notes: ${notesLines.join(' ')}`);
    }
    sections.push(block.join('\n\n'));
  }

  return { text: sections.join('\n\n').trim(), slideCount: slides.length };
}

export default { extractDocx, extractPptx, decodeXmlEntities };
