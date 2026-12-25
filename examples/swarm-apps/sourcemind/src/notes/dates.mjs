// Chronological date & event extraction from source chunks for Timeline generation.

const MONTHS = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

const MONTH_PATTERN =
  '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)';

const DATE_PATTERNS = [
  // ISO: 2024-03-15
  {
    re: /\b((?:18|19|20)\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g,
    parse: (m) => ({
      label: m[0],
      sortKey: Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]),
    }),
  },
  // Month Day, Year: March 15, 2024
  {
    re: new RegExp(`\\b(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+((?:18|19|20)\\d{2})\\b`, 'gi'),
    parse: (m) => {
      const month = MONTHS[m[1].toLowerCase()] || 1;
      const day = Math.min(31, Number(m[2]));
      const year = Number(m[3]);
      return { label: m[0], sortKey: year * 10000 + month * 100 + day };
    },
  },
  // Day Month Year: 15 March 2024
  {
    re: new RegExp(`\\b(\\d{1,2})\\s+(${MONTH_PATTERN})\\.?\\s+((?:18|19|20)\\d{2})\\b`, 'gi'),
    parse: (m) => {
      const day = Math.min(31, Number(m[1]));
      const month = MONTHS[m[2].toLowerCase()] || 1;
      const year = Number(m[3]);
      return { label: m[0], sortKey: year * 10000 + month * 100 + day };
    },
  },
  // Month Year: March 2024
  {
    re: new RegExp(`\\b(${MONTH_PATTERN})\\.?\\s+((?:18|19|20)\\d{2})\\b`, 'gi'),
    parse: (m) => {
      const month = MONTHS[m[1].toLowerCase()] || 1;
      const year = Number(m[2]);
      return { label: m[0], sortKey: year * 10000 + month * 100 };
    },
  },
  // Quarter Year: Q3 2025
  {
    re: /\bQ([1-4])\s+((?:18|19|20)\d{2})\b/gi,
    parse: (m) => {
      const month = (Number(m[1]) - 1) * 3 + 1;
      const year = Number(m[2]);
      return { label: m[0], sortKey: year * 10000 + month * 100 };
    },
  },
  // Standalone year: 1998, 2024
  {
    re: /\b((?:18|19|20)\d{2})\b/g,
    parse: (m) => ({
      label: m[1],
      sortKey: Number(m[1]) * 10000,
    }),
  },
];

function splitSentences(text) {
  return String(text ?? '')
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Extract chronologically ordered timeline events with chunk citations.
 * @param {Array<{ chunkId: string, sourceId: string, sourceTitle: string, sourceKind: string, heading: string, text: string, startOffset: number, endOffset: number }>} chunks
 * @returns {Array<{ dateLabel: string, sortKey: number, summary: string, chunkId: string, sourceId: string, sourceTitle: string, heading: string, startOffset: number, endOffset: number }>}
 */
export function extractTimelineEvents(chunks) {
  const events = [];
  const seenSentenceDate = new Set();

  for (const chunk of chunks) {
    const sentences = splitSentences(chunk.text);
    for (const sentence of sentences) {
      let bestMatch = null;
      for (const pattern of DATE_PATTERNS) {
        pattern.re.lastIndex = 0;
        const m = pattern.re.exec(sentence);
        if (m) {
          bestMatch = pattern.parse(m);
          break; // Specific patterns come first, avoiding duplicate bare-year match.
        }
      }
      if (!bestMatch) continue;

      const key = `${bestMatch.sortKey}:${sentence.toLowerCase().slice(0, 60)}`;
      if (seenSentenceDate.has(key)) continue;
      seenSentenceDate.add(key);

      events.push({
        dateLabel: bestMatch.label,
        sortKey: bestMatch.sortKey,
        summary: sentence,
        chunkId: chunk.chunkId,
        sourceId: chunk.sourceId,
        sourceTitle: chunk.sourceTitle,
        sourceKind: chunk.sourceKind,
        heading: chunk.heading,
        text: chunk.text,
        startOffset: chunk.startOffset,
        endOffset: chunk.endOffset,
      });
    }
  }

  events.sort((a, b) => a.sortKey - b.sortKey || a.dateLabel.localeCompare(b.dateLabel));
  return events;
}

export default { extractTimelineEvents };
