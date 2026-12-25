// NO REUSE: module:gridsight/public/js/grid-comments.mjs is a GridSight
// spreadsheet cell-comment DOM panel and does not serialize OOXML comments;
// module:src/document/docx.ts is reused by src/io/docx/import.mjs instead.
//
// US0397: .docx comments round-trip converter.
//
// Turns QuillDeck CommentThread objects into WordprocessingML comments
// (word/comments.xml plus w:commentRangeStart / w:commentRangeEnd markers in
// word/document.xml) and back again.
//
// Offset convention (used by both the exporter and the importer):
//   the document text is the text of the top-level paragraphs joined by "\n";
//   a thread's rangeStart / rangeEnd are offsets into that text.

import { CommentThread } from '../../editor/comments/CommentThread.mjs';

export const COMMENTS_PART = 'word/comments.xml';
export const COMMENTS_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml';
export const COMMENTS_RELATIONSHIP =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments';
export const W_NS =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
/** Foreign namespace used to carry per-reply metadata Word has no slot for. */
export const QD_NS = 'urn:quilldeck:comments:1';

const AMP = '&';

// ---------------------------------------------------------------------------
// Small XML helpers
// ---------------------------------------------------------------------------

export function escapeXml(text) {
  return String(text ?? '')
    .replace(new RegExp(AMP, 'g'), `${AMP}amp;`)
    .replace(/</g, `${AMP}lt;`)
    .replace(/>/g, `${AMP}gt;`)
    .replace(/"/g, `${AMP}quot;`)
    .replace(/'/g, `${AMP}apos;`);
}

export function decodeXml(text) {
  return String(text ?? '')
    .replace(new RegExp(`${AMP}lt;`, 'g'), '<')
    .replace(new RegExp(`${AMP}gt;`, 'g'), '>')
    .replace(new RegExp(`${AMP}quot;`, 'g'), '"')
    .replace(new RegExp(`${AMP}apos;`, 'g'), "'")
    .replace(new RegExp(`${AMP}#(\\d+);`, 'g'), (_, code) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(new RegExp(`${AMP}amp;`, 'g'), AMP);
}

function attrValue(xml, name) {
  if (!xml) return null;
  const match = new RegExp(`${name}="([^"]*)"`).exec(xml);
  return match ? decodeXml(match[1]) : null;
}

/** Initials for w:initials: first letters of the first two words. */
export function initialsOf(name) {
  const words = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function isoDate(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString();
}

// ---------------------------------------------------------------------------
// Thread -> OOXML
// ---------------------------------------------------------------------------

/**
 * One reply as a paragraph inside a w:comment.
 * The reply's author and timestamp ride along as attributes in the QuillDeck
 * namespace, because classic OOXML comments carry a single author per comment.
 */
function replyParagraphXml(reply, fallbackAuthor) {
  const author = reply?.authorName ?? fallbackAuthor ?? '';
  const authorId = reply?.authorId ?? '';
  const date = isoDate(reply?.createdAt);
  const text = String(reply?.text ?? '');
  return (
    `<w:p qd:author="${escapeXml(author)}" qd:authorId="${escapeXml(authorId)}"` +
    ` qd:date="${escapeXml(date)}">` +
    `<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>` +
    `</w:p>`
  );
}

/**
 * Serialize one thread.
 *
 * TODO_OWNER: the QuillDeck user ID -> w:author / w:initials mapping is not
 * given by the card or the spec. Until the owner supplies it, w:author is the
 * thread's display name and w:initials are derived from it; the raw user ID
 * is kept in the qd:authorId attribute of each reply paragraph.
 *
 * @param {CommentThread} thread - the thread to serialize
 * @param {number} id - the w:id to give the comment
 * @returns {{id: number, comment: string, rangeStart: string, rangeEnd: string, reference: string}}
 */
export function threadToOOXML(thread, id = 0) {
  const replies =
    Array.isArray(thread?.replies) && thread.replies.length > 0
      ? thread.replies
      : [
          {
            authorId: thread?.authorId ?? '',
            authorName: thread?.authorName ?? '',
            text: '',
            createdAt: thread?.createdAt,
          },
        ];

  const paragraphs = replies
    .map((reply) => replyParagraphXml(reply, thread?.authorName))
    .join('');

  const done = thread?.resolved ? ' w:done="1"' : '';
  const comment =
    `<w:comment w:id="${id}" w:author="${escapeXml(thread?.authorName ?? '')}"` +
    ` w:initials="${escapeXml(initialsOf(thread?.authorName))}"` +
    ` w:date="${escapeXml(isoDate(thread?.createdAt))}"${done}>` +
    `${paragraphs}</w:comment>`;

  return {
    id,
    comment,
    rangeStart: `<w:commentRangeStart w:id="${id}"/>`,
    rangeEnd: `<w:commentRangeEnd w:id="${id}"/>`,
    reference:
      `<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr>` +
      `<w:commentReference w:id="${id}"/></w:r>`,
  };
}

/**
 * Build the whole word/comments.xml part.
 * @param {CommentThread[]} threads - threads to serialize
 * @returns {string} the comments part XML
 */
export function buildCommentsXml(threads) {
  const list = Array.isArray(threads) ? threads : [];
  const comments = list
    .map((thread, index) => threadToOOXML(thread, index).comment)
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:comments xmlns:w="${W_NS}" xmlns:qd="${QD_NS}">${comments}</w:comments>`
  );
}

// ---------------------------------------------------------------------------
// OOXML -> thread
// ---------------------------------------------------------------------------

/**
 * Parse word/comments.xml.
 * @param {string} xml - the comments part
 * @returns {Map<number, {id: number, author: string, initials: string, date: string, done: boolean, replies: Array}>}
 */
export function parseCommentsXml(xml) {
  const comments = new Map();
  if (!xml) return comments;

  const blocks = xml.match(/<w:comment\b[\s\S]*?<\/w:comment>/g) ?? [];
  for (const block of blocks) {
    const open = /<w:comment\b[^>]*>/.exec(block);
    if (!open) continue;
    const id = Number(attrValue(open[0], 'w:id'));
    if (!Number.isFinite(id)) continue;

    const replies = [];
    const paragraphs = block.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
    for (const paragraph of paragraphs) {
      const openP = /<w:p\b[^>]*>/.exec(paragraph);
      const author = attrValue(openP?.[0], 'qd:author') ?? '';
      const authorId = attrValue(openP?.[0], 'qd:authorId') ?? '';
      const date = attrValue(openP?.[0], 'qd:date') ?? '';
      const text = paragraphText(paragraph);
      replies.push({ author, authorId, date, text });
    }

    comments.set(id, {
      id,
      author: attrValue(open[0], 'w:author') ?? '',
      initials: attrValue(open[0], 'w:initials') ?? '',
      date: attrValue(open[0], 'w:date') ?? '',
      done: attrValue(open[0], 'w:done') === '1',
      replies,
    });
  }
  return comments;
}

/**
 * Rebuild a CommentThread from a parsed w:comment and its range.
 * @param {Object} comment - one entry of parseCommentsXml()
 * @param {{start: number, end: number}} [ranges] - the range the comment covers
 * @returns {CommentThread} the restored thread
 */
export function ooxmlToThread(comment, ranges) {
  const range = ranges ?? { start: 0, end: 0 };
  const author = comment?.author ?? '';
  const createdAt = comment?.date ? new Date(comment.date) : new Date();
  const safeCreatedAt = Number.isNaN(createdAt.getTime())
    ? new Date()
    : createdAt;

  const replies = (comment?.replies ?? []).map((reply, index) => ({
    id: `reply-${comment.id}-${index}`,
    authorId: reply.authorId || author,
    authorName: reply.author || author,
    text: reply.text ?? '',
    createdAt: reply.date ? new Date(reply.date) : safeCreatedAt,
  }));

  return new CommentThread({
    id: `comment-${comment.id}`,
    authorId: replies[0]?.authorId ?? author,
    authorName: author,
    createdAt: safeCreatedAt,
    updatedAt: safeCreatedAt,
    rangeStart: range.start ?? 0,
    rangeEnd: range.end ?? 0,
    replies,
    resolved: Boolean(comment?.done),
  });
}

// ---------------------------------------------------------------------------
// Document text and range markers
// ---------------------------------------------------------------------------

/** Text of one paragraph's XML: w:t contents plus one character per w:br. */
export function paragraphText(paragraphXml) {
  const tokenRe =
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:br(?:\s[^>]*)?\/>/g;
  let text = '';
  let token;
  while ((token = tokenRe.exec(paragraphXml)) !== null) {
    if (token[1] !== undefined) {
      text += decodeXml(token[1]);
    } else {
      const br = token[0];
      const type = attrValue(br, 'w:type');
      if (type !== 'page') text += '\n';
    }
  }
  return text;
}

/**
 * The top-level paragraphs of a document.xml, in order.
 * Paragraphs inside tables are not top-level and are skipped.
 * @param {string} documentXml - word/document.xml
 * @returns {Array<{xml: string, text: string}>}
 */
export function extractTopLevelParagraphs(documentXml) {
  if (!documentXml) return [];
  const body = extractBody(documentXml);
  const paragraphs = [];
  let index = 0;

  while (index < body.length) {
    const pIdx = body.indexOf('<w:p', index);
    const tIdx = body.indexOf('<w:tbl', index);
    if (pIdx === -1 && tIdx === -1) break;

    if (tIdx !== -1 && (pIdx === -1 || tIdx < pIdx)) {
      const end = body.indexOf('</w:tbl>', tIdx);
      index = end === -1 ? body.length : end + '</w:tbl>'.length;
      continue;
    }

    const end = body.indexOf('</w:p>', pIdx);
    const stop = end === -1 ? body.length : end + '</w:p>'.length;
    const xml = body.slice(pIdx, stop);
    paragraphs.push({ xml, text: paragraphText(xml) });
    index = stop;
  }
  return paragraphs;
}

function extractBody(documentXml) {
  const start = documentXml.indexOf('<w:body');
  if (start === -1) return documentXml;
  const bodyStart = documentXml.indexOf('>', start) + 1;
  const end = documentXml.lastIndexOf('</w:body>');
  return end === -1
    ? documentXml.slice(bodyStart)
    : documentXml.slice(bodyStart, end);
}

/**
 * Find the range each comment covers in word/document.xml.
 * @param {string} documentXml - word/document.xml
 * @returns {Map<number, {start: number, end: number}>} ranges by w:id
 */
export function scanCommentRanges(documentXml) {
  const ranges = new Map();
  const all = extractTopLevelParagraphs(documentXml);
  // The offset space counts only paragraphs that carry text, joined by "\n".
  const paragraphs = all.filter((p) => p.text.length > 0);
  let offset = 0;

  for (let i = 0; i < paragraphs.length; i += 1) {
    const paragraph = paragraphs[i];
    const tokenRe =
      /<w:commentRangeStart\b[^>]*\/>|<w:commentRangeEnd\b[^>]*\/>|<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:br(?:\s[^>]*)?\/>/g;
    let token;
    while ((token = tokenRe.exec(paragraph.xml)) !== null) {
      if (token[0].startsWith('<w:commentRangeStart')) {
        const id = Number(attrValue(token[0], 'w:id'));
        if (Number.isFinite(id) && !ranges.has(id)) {
          ranges.set(id, { start: offset, end: offset });
        }
      } else if (token[0].startsWith('<w:commentRangeEnd')) {
        const id = Number(attrValue(token[0], 'w:id'));
        if (Number.isFinite(id)) {
          const range = ranges.get(id) ?? { start: offset, end: offset };
          range.end = offset;
          ranges.set(id, range);
        }
      } else if (token[1] !== undefined) {
        offset += decodeXml(token[1]).length;
      } else {
        const type = attrValue(token[0], 'w:type');
        if (type !== 'page') offset += 1;
      }
    }

    if (i < paragraphs.length - 1) offset += 1; // the "\n" between paragraphs
  }

  return ranges;
}
