// Two-host conversational audio overview script generator with chapter marks.

function splitSentences(text) {
  return String(text ?? '')
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);
}

/**
 * Generate a grounded two-host dialogue script (Alex & Sam) with chapter marks.
 * @param {{ notebookTitle: string, sources: Array<{id:string, title:string, kind:string}>, chunks: Array<object> }} params
 * @returns {{ title: string, turns: Array<{index:number, speaker:'Alex'|'Sam', text:string, chapterIndex:number, citation:object|null}>, chapters: Array<{index:number, title:string, startTurn:number}> }}
 */
export function buildAudioScript({ notebookTitle, sources, chunks }) {
  const title = `Audio Overview — ${notebookTitle || 'Notebook'}`;
  const turns = [];
  const chapters = [];

  function addTurn(speaker, text, chapterIndex, citation = null) {
    turns.push({
      index: turns.length,
      speaker,
      text: String(text).replace(/\s+/g, ' ').trim(),
      chapterIndex,
      citation,
    });
  }

  // Chapter 0: Introduction
  chapters.push({ index: 0, title: 'Introduction', startTurn: 0 });
  const sourceNames = sources.map((s) => s.title).slice(0, 4).join(', ');
  addTurn(
    'Alex',
    `Welcome to SourceMind Audio Overview. Today we are exploring ${notebookTitle || 'your research notebook'}, drawing from ${sources.length} source${sources.length === 1 ? '' : 's'}: ${sourceNames}.`,
    0,
  );
  addTurn(
    'Sam',
    `Let's walk through the main findings section by section, keeping everything anchored in the source passages.`,
    0,
  );

  // Per-source chapters
  for (const src of sources) {
    const chIdx = chapters.length;
    chapters.push({ index: chIdx, title: src.title, startTurn: turns.length });

    const srcChunks = chunks.filter((c) => c.sourceId === src.id);
    const highlights = [];
    for (const ch of srcChunks) {
      const sents = splitSentences(ch.text);
      if (sents.length > 0) {
        highlights.push({ sentence: sents[0], chunk: ch });
      }
      if (highlights.length >= 2) break;
    }

    if (highlights.length === 0) {
      addTurn('Alex', `Turning to ${src.title}, this ${src.kind} source sets context for the notebook.`, chIdx);
      continue;
    }

    const first = highlights[0];
    const citeFirst = {
      chunkId: first.chunk.chunkId,
      sourceId: src.id,
      sourceTitle: src.title,
      heading: first.chunk.heading,
    };
    addTurn(
      'Alex',
      `First up in ${src.title}${first.chunk.heading && first.chunk.heading !== src.title ? `, under ${first.chunk.heading}` : ''}: ${first.sentence}`,
      chIdx,
      citeFirst,
    );

    if (highlights[1]) {
      const second = highlights[1];
      const citeSecond = {
        chunkId: second.chunk.chunkId,
        sourceId: src.id,
        sourceTitle: src.title,
        heading: second.chunk.heading,
      };
      addTurn(
        'Sam',
        `That connects right to the next point in ${src.title}: ${second.sentence}`,
        chIdx,
        citeSecond,
      );
    } else {
      addTurn(
        'Sam',
        `That gives us a clear foundation from ${src.title} before we connect the remaining sources.`,
        chIdx,
        citeFirst,
      );
    }
  }

  // Final wrap-up chapter
  const endIdx = chapters.length;
  chapters.push({ index: endIdx, title: 'Key Takeaways', startTurn: turns.length });
  addTurn(
    'Alex',
    `To wrap up, across ${sources.length} source${sources.length === 1 ? '' : 's'}, we traced the core claims and milestones directly back to the original passages.`,
    endIdx,
  );
  addTurn(
    'Sam',
    `You can jump to any chapter or ask follow-up questions in the grounded chat to inspect the exact citations. Thanks for listening.`,
    endIdx,
  );

  return { title, turns, chapters };
}

export default { buildAudioScript };
