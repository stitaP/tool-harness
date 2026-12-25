// US0397: .docx import with comments and WordprocessingML styles.
//
// Reads a .docx package and rebuilds:
//   * the document (paragraphs, runs, headings, styles, tables, images)
//   * its comment threads: word/comments.xml gives the comments, the
//     w:commentRangeStart / w:commentRangeEnd markers in word/document.xml
//     give the ranges.
//
// The document itself is parsed with the existing adapter
// (src/document/docx.ts -> src/import/docx-import.mjs), which is reused
// rather than rewritten.

import JSZip from 'jszip';
import { Document, Heading, Paragraph, Run } from '../../document/model.ts';
import { parseDocx } from '../../document/docx.ts';
import { CommentsManager } from '../../editor/comments/CommentsManager.mjs';
import {
  COMMENTS_PART,
  ooxmlToThread,
  parseCommentsXml,
  scanCommentRanges,
} from './comment-converter.mjs';
import { decodeXml, stylesFromOOXML } from './style-converter.mjs';

/**
 * Import a .docx file and its comments.
 * @param {ArrayBuffer|Uint8Array|Buffer} arrayBuffer - the .docx bytes
 * @param {{documentId?: string}} [options] - options
 * @returns {Promise<{document: Object, comments: CommentsManager}>}
 */
export async function importDocxWithComments(arrayBuffer, options = {}) {
  const document = await parseDocx(arrayBuffer);
  await attachStyles(document, arrayBuffer);
  const threads = await importCommentThreads(arrayBuffer);
  const comments = CommentsManager.fromJSON({
    documentId: options.documentId ?? 'imported',
    threads: threads.map((thread) => thread.toJSON()),
  });
  return { document, comments };
}

/**
 * Import only the comment threads of a .docx file.
 * @param {ArrayBuffer|Uint8Array|Buffer} arrayBuffer - the .docx bytes
 * @returns {Promise<Array>} CommentThread objects
 */
export async function importCommentThreads(arrayBuffer) {
  const zip = await JSZip.loadAsync(toUint8Array(arrayBuffer));

  const commentsFile = zip.file(COMMENTS_PART);
  if (!commentsFile) return [];
  const commentsXml = await commentsFile.async('text');

  const documentFile = zip.file('word/document.xml');
  const documentXml = documentFile ? await documentFile.async('text') : '';
  const ranges = scanCommentRanges(documentXml);

  const parsed = parseCommentsXml(commentsXml);
  const threads = [];
  for (const comment of parsed.values()) {
    const range = ranges.get(comment.id) ?? { start: 0, end: 0 };
    threads.push(ooxmlToThread(comment, range));
  }
  return threads;
}

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input))
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (typeof input === 'string')
    return new Uint8Array(Buffer.from(input, 'binary'));
  throw new TypeError(
    'importDocxWithComments expects an ArrayBuffer, Uint8Array or Buffer',
  );
}

/**
 * Give the imported document its style registry and per-paragraph style names.
 * @param {Object} document - the imported document
 * @param {ArrayBuffer|Uint8Array|Buffer} bytes - the .docx bytes
 */
async function attachStyles(document, bytes) {
  const zip = await JSZip.loadAsync(toUint8Array(bytes));
  const stylesFile = zip.file('word/styles.xml');
  if (!stylesFile) return;
  const { registry, ids } = stylesFromOOXML(await stylesFile.async('text'));
  document.styleRegistry = registry;
  document.styles = registry;

  const documentFile = zip.file('word/document.xml');
  if (!documentFile) return;
  const xml = await documentFile.async('text');
  const paragraphs = [...xml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)];
  const elements = document.elements ?? [];
  let index = 0;
  for (const match of paragraphs) {
    const styleId = /<w:pStyle\s+w:val="([^"]*)"/.exec(match[0])?.[1];
    const element = elements[index];
    index += 1;
    if (!element || !styleId) continue;
    const name = ids.get(styleId) ?? styleId;
    element.styleId = styleId;
    element.styleName = name;
  }
}

// ---------------------------------------------------------------------------
// Style-aware import (US0396)
// ---------------------------------------------------------------------------

function attr(xml, name) {
  const match = new RegExp(`(?:w:)?${name}="([^"]*)"`).exec(xml ?? '');
  return match ? decodeXml(match[1]) : null;
}

function tag(xml, name) {
  const match = new RegExp(`<w:${name}(?:\\s[^>]*)?/?>`).exec(xml ?? '');
  if (!match) return null;
  if (match[0].endsWith('/>')) return match[0];
  const end = xml.indexOf(`</w:${name}>`, match.index + match[0].length);
  return end < 0 ? null : xml.slice(match.index, end + `</w:${name}>`.length);
}

function directRunFormatting(xml) {
  const rPr = tag(xml, 'rPr') ?? '';
  const formatting = {};
  if (tag(rPr, 'b')) formatting.bold = attr(tag(rPr, 'b'), 'val') !== '0';
  if (tag(rPr, 'i')) formatting.italic = attr(tag(rPr, 'i'), 'val') !== '0';
  if (tag(rPr, 'u'))
    formatting.underline = attr(tag(rPr, 'u'), 'val') !== 'none';
  const fonts = tag(rPr, 'rFonts');
  if (fonts) formatting.font = attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi');
  const size = Number(attr(tag(rPr, 'sz'), 'val'));
  if (size > 0) formatting.size = size / 2;
  const color = attr(tag(rPr, 'color'), 'val');
  if (color && color !== 'auto')
    formatting.color = `#${color.replace(/^#/, '')}`;
  return formatting;
}

function importParagraph(xml, ids) {
  const pPr = tag(xml, 'pPr') ?? '';
  const paragraphId = attr(tag(pPr, 'pStyle'), 'val');
  const styleName = ids.get(paragraphId) ?? paragraphId ?? 'Normal';
  const runs = [];
  for (const match of xml.matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)) {
    const runXml = match[0];
    const text = [...runXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
      .map((part) => decodeXml(part[1]))
      .join('');
    if (!text) continue;
    const run = new Run(text, directRunFormatting(runXml));
    const runId = attr(tag(tag(runXml, 'rPr') ?? '', 'rStyle'), 'val');
    if (runId) {
      run.styleId = runId;
      run.styleName = ids.get(runId) ?? runId;
    }
    runs.push(run);
  }
  const heading = /^Heading ([1-3])$/.exec(styleName);
  const paragraph = heading
    ? new Heading(Number(heading[1]), runs)
    : new Paragraph(runs);
  paragraph.styleId = paragraphId ?? 'Normal';
  paragraph.styleName = styleName;
  return paragraph;
}

/** Import DOCX bytes, returning a Document with its own styleRegistry. */
export async function importDocx(input) {
  const zip = await JSZip.loadAsync(input);
  const stylesFile = zip.file('word/styles.xml');
  const documentFile = zip.file('word/document.xml');
  if (!documentFile)
    throw new Error('DOCX package is missing word/document.xml');
  const { registry, ids } = stylesFromOOXML(
    stylesFile ? await stylesFile.async('text') : '',
  );
  const xml = await documentFile.async('text');
  const body = tag(xml, 'body') ?? xml;
  const elements = [...body.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)].map(
    (match) => importParagraph(match[0], ids),
  );
  const document = new Document(elements);
  document.styleRegistry = registry;
  // Alias for callers that use the shorter term.
  document.styles = registry;
  return document;
}

export default importDocx;
