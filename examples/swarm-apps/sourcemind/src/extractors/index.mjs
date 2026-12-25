// Unified source extractor dispatching across text, web, pdf, docx, pptx, and audio.

import { extractDocx, extractPptx } from './office.mjs';
import { extractPdf } from './pdf.mjs';
import { extractHtmlArticle, fetchAndExtractWebPage } from './web.mjs';
import { extractAudioTranscript } from './audio.mjs';

export const SOURCE_KINDS = ['pdf', 'web', 'text', 'docx', 'pptx', 'audio'];

export function countWords(text) {
  const matches = String(text ?? '').trim().match(/\S+/g);
  return matches ? matches.length : 0;
}

function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) return Buffer.from(input);
  if (typeof input === 'string') {
    // Allow base64-encoded payloads from JSON API requests.
    const cleaned = input.replace(/^data:[^;]+;base64,/, '');
    return Buffer.from(cleaned, 'base64');
  }
  throw new Error('Binary buffer or base64 content is required');
}

/**
 * Extract normalized text + metadata for any supported source kind.
 * @param {object} params
 * @returns {Promise<{kind:string, title:string, origin:string, text:string, metadata:object, wordCount:number}>}
 */
export async function extractSource({
  kind,
  title = '',
  content = '',
  buffer = null,
  filename = '',
  url = '',
  html = '',
  transcript = '',
  fetchImpl,
} = {}) {
  const normalizedKind = String(kind ?? '').toLowerCase().trim();
  if (!SOURCE_KINDS.includes(normalizedKind)) {
    const err = new Error(`Unsupported source kind: ${kind}`);
    err.status = 400;
    throw err;
  }

  let extractedText = '';
  let resolvedTitle = String(title ?? '').trim();
  let origin = url || filename || '';
  const metadata = {};

  switch (normalizedKind) {
    case 'text': {
      extractedText = String(content ?? '').replace(/\r\n/g, '\n').trim();
      if (!extractedText) throw Object.assign(new Error('Text content is required'), { status: 400 });
      resolvedTitle = resolvedTitle || 'Pasted Note';
      break;
    }

    case 'web': {
      if (html) {
        const art = extractHtmlArticle(html, url);
        extractedText = art.text;
        resolvedTitle = resolvedTitle || art.title;
        origin = url || origin;
      } else if (url) {
        const fetched = await fetchAndExtractWebPage(url, { fetchImpl });
        extractedText = fetched.text;
        resolvedTitle = resolvedTitle || fetched.title;
        origin = fetched.url;
      } else {
        throw Object.assign(new Error('Web source requires url or html'), { status: 400 });
      }
      break;
    }

    case 'pdf': {
      const buf = toBuffer(buffer ?? content);
      const pdf = extractPdf(buf);
      extractedText = pdf.text;
      metadata.pageCount = pdf.pageCount;
      resolvedTitle = resolvedTitle || filename || 'PDF Document';
      break;
    }

    case 'docx': {
      const buf = toBuffer(buffer ?? content);
      const doc = extractDocx(buf);
      extractedText = doc.text;
      metadata.sections = doc.sections;
      resolvedTitle = resolvedTitle || filename || 'Word Document';
      break;
    }

    case 'pptx': {
      const buf = toBuffer(buffer ?? content);
      const ppt = extractPptx(buf);
      extractedText = ppt.text;
      metadata.slideCount = ppt.slideCount;
      resolvedTitle = resolvedTitle || filename || 'Presentation';
      break;
    }

    case 'audio': {
      const audio = extractAudioTranscript(transcript || content);
      extractedText = audio.text;
      metadata.segmentCount = audio.segmentCount;
      if (filename) metadata.audioFilename = filename;
      resolvedTitle = resolvedTitle || filename || 'Audio Transcript';
      break;
    }
  }

  if (!extractedText.trim()) {
    throw Object.assign(new Error(`No readable text could be extracted from ${normalizedKind} source`), { status: 400 });
  }

  return {
    kind: normalizedKind,
    title: resolvedTitle,
    origin,
    text: extractedText,
    metadata,
    wordCount: countWords(extractedText),
  };
}

export default { extractSource, SOURCE_KINDS, countWords };
