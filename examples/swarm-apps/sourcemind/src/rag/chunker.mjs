// Section-aware overlapping text chunker with offset tracking for citations.

export const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from', 'had', 'has',
  'have', 'he', 'her', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'of',
  'on', 'or', 'our', 'she', 'so', 'such', 'than', 'that', 'the', 'their', 'them', 'then',
  'there', 'these', 'they', 'this', 'to', 'was', 'we', 'were', 'what', 'when', 'where',
  'which', 'who', 'why', 'will', 'with', 'you', 'your',
]);

export function tokenize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function splitLongBlock(text, maxChars) {
  if (text.length <= maxChars) return [text];
  const sentences = text.split(/(?<=[.!?])\s+/);
  const out = [];
  let buf = '';
  for (const s of sentences) {
    if (s.length > maxChars) {
      if (buf) {
        out.push(buf.trim());
        buf = '';
      }
      for (let i = 0; i < s.length; i += maxChars) {
        out.push(s.slice(i, i + maxChars).trim());
      }
      continue;
    }
    if (buf && buf.length + 1 + s.length > maxChars) {
      out.push(buf.trim());
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

/**
 * Chunk normalized source text into overlapping passages while preserving
 * section headings and character offsets into the source text.
 *
 * @param {string} rawText
 * @param {{ chunkSize?: number, overlap?: number, defaultHeading?: string }} [options]
 * @returns {Array<{ chunkIndex: number, heading: string, text: string, startOffset: number, endOffset: number, tokenCount: number }>}
 */
function stripPdfPageBreaks(text) {
  let out = String(text ?? '').replace(/\r\n/g, '\n');
  // Strip PDF conversion page-break banners so multi-page procedures remain intact.
  out = out.replace(/\n*---+\s*\n+## Page \d+\s*\n+(?:[^\n]{1,60}\n){0,2}?[^\n]*\b\d{1,4}\s*\n/g, '\n');
  out = out.replace(/\n*---+\s*\n+## Page \d+\s*\n/g, '\n');
  out = out.replace(/^## Page \d+\s*$/gm, '');
  // Promote standalone PDF section headers (single line with Title Case, followed by sentence/step) into paragraph breaks.
  const lines = out.split('\n');
  const promoted = [];
  for (let i = 0; i < lines.length; i += 1) {
    const cur = lines[i].trim();
    const prev = i > 0 ? lines[i - 1].trim() : '';
    const next = i + 1 < lines.length ? lines[i + 1].trim() : '';
    const isTitleLine =
      cur.length >= 5 &&
      cur.length <= 64 &&
      prev.length > 0 &&
      next.length > 0 &&
      !/[.!?:,;]$/.test(cur) &&
      !/^[-•*\d<`#]/.test(cur) &&
      !cur.includes('...') &&
      !/^(Note|Tip|Example|Information|Details):/i.test(cur) &&
      /^[A-Z][A-Za-z0-9/()&, -]+$/.test(cur) &&
      /^(1\.|[A-Z][a-z]|When |In |To |If |For |Use |You |Select |Click |Under |•)/.test(next);
    if (isTitleLine) promoted.push('');
    promoted.push(lines[i]);
  }
  return promoted.join('\n').trim();
}

export function chunkText(rawText, { chunkSize = 1100, overlap = 180, defaultHeading = '' } = {}) {
  const source = stripPdfPageBreaks(rawText);
  if (!source) return [];

  // Keep fenced code blocks and XML <Query>...</Query> blocks intact during paragraph splitting.
  const rawParagraphs = source.split(/\n{2,}/);
  const paragraphs = [];
  let inFence = false;
  let inXmlQuery = false;
  for (const para of rawParagraphs) {
    if ((inFence || inXmlQuery) && paragraphs.length > 0 && paragraphs[paragraphs.length - 1].length < chunkSize * 1.4) {
      paragraphs[paragraphs.length - 1] += `\n\n${para}`;
    } else {
      paragraphs.push(para);
    }
    const fenceToggles = (para.match(/```/g) || []).length;
    if (fenceToggles % 2 === 1) inFence = !inFence;
    if (/<(Query|xql:XQL|env:Envelope|ASCSRequests)\b/i.test(para)) inXmlQuery = true;
    if (/<\/(Query|xql:XQL|env:Envelope|ASCSRequests)>/i.test(para)) inXmlQuery = false;
  }

  const units = [];
  let activeHeading = defaultHeading;

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    // Check if paragraph starts with a markdown heading, bold API/section heading, or standalone Title-Case heading.
    const lines = trimmed.split('\n');
    const first = lines[0].trim();
    const isPdfPageHeading = /^Page \d+$/i.test(first.replace(/^#+\s*/, ''));
    const plainTitle =
      lines.length >= 2 &&
      first.length >= 4 &&
      first.length <= 68 &&
      !/[.!?:,;]$/.test(first) &&
      !/^[-•*\d<`]/.test(first) &&
      /^[A-Z][A-Za-z0-9/()&, -]+$/.test(first) &&
      lines[1].trim().length > 0;
    const headingMatch = !isPdfPageHeading && (
      first.match(/^#{1,6}\s+(.+)$/)
      || (first.length <= 90 ? first.match(/^\*\*([A-Za-z0-9_ .:/()-]{3,80})\*\*:?$/) : null)
      || (plainTitle ? [first, first] : null)
    );
    if (headingMatch) {
      const nextHeading = headingMatch[1].trim();
      if (!/^Page \d+$/i.test(nextHeading)) {
        activeHeading = nextHeading;
      }
      const rest = lines.slice(1).join('\n').trim();
      if (!rest) continue;
      for (const piece of splitLongBlock(rest, chunkSize)) {
        units.push({ heading: activeHeading, text: piece });
      }
      continue;
    }

    for (const piece of splitLongBlock(trimmed, chunkSize)) {
      units.push({ heading: activeHeading, text: piece });
    }
  }

  // If the entire text consisted only of heading lines, emit them as a single unit.
  if (units.length === 0) {
    units.push({ heading: activeHeading, text: source.replace(/^#{1,6}\s+/gm, '') });
  }

  const chunks = [];
  let currentText = '';
  let currentHeading = units[0].heading;
  let searchCursor = 0;

  function pushChunk(text, heading) {
    const clean = text.trim();
    if (!clean) return;

    // Locate approximate offset in source for UI passage highlighting.
    const probe = clean.slice(0, Math.min(48, clean.length));
    let startOffset = source.indexOf(probe, Math.max(0, searchCursor - overlap));
    if (startOffset === -1) startOffset = source.indexOf(probe);
    if (startOffset === -1) startOffset = Math.min(searchCursor, source.length);
    const endOffset = Math.min(source.length, startOffset + clean.length);
    searchCursor = Math.max(searchCursor, startOffset + Math.max(1, clean.length - overlap));

    const tokenCount = clean.split(/\s+/).filter(Boolean).length;
    chunks.push({
      chunkIndex: chunks.length,
      heading,
      text: clean,
      startOffset,
      endOffset,
      tokenCount,
    });
  }

  for (const unit of units) {
    const headingChanged = unit.heading !== currentHeading && currentText.length > 0;
    const wouldOverflow = currentText.length > 0 && currentText.length + 2 + unit.text.length > chunkSize;

    if (headingChanged || wouldOverflow) {
      pushChunk(currentText, currentHeading);
      if (!headingChanged && overlap > 0) {
        const tail = currentText.slice(-overlap).trim();
        const spaceIdx = tail.indexOf(' ');
        const cleanTail = spaceIdx > 0 ? tail.slice(spaceIdx + 1) : tail;
        currentText = cleanTail ? `${cleanTail}\n\n${unit.text}` : unit.text;
      } else {
        currentText = unit.text;
      }
      currentHeading = unit.heading;
    } else {
      currentText = currentText ? `${currentText}\n\n${unit.text}` : unit.text;
      currentHeading = unit.heading;
    }
  }

  if (currentText.trim()) {
    pushChunk(currentText, currentHeading);
  }

  return chunks;
}

export default { chunkText, tokenize, STOP_WORDS };
