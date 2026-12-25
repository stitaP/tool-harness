// Studio note generator: Summary, Study Guide, FAQ, Briefing Doc, Timeline,
// Glossary, Mind Map, and Pinned Chat Notes — all grounded with citations.

import { randomBytes } from 'node:crypto';
import { tokenize } from '../rag/chunker.mjs';
import { extractTimelineEvents } from './dates.mjs';

export const NOTE_KINDS = [
  'pinned',
  'summary',
  'study_guide',
  'faq',
  'briefing',
  'timeline',
  'glossary',
  'mind_map',
];

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function splitSentences(text) {
  return String(text ?? '')
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
}

function makeCitationTracker() {
  const list = [];
  const byChunkId = new Map();

  function cite(chunk) {
    let entry = byChunkId.get(chunk.chunkId);
    if (!entry) {
      const bodyText = String(chunk.text ?? chunk.summary ?? '');
      entry = {
        number: list.length + 1,
        chunkId: chunk.chunkId,
        sourceId: chunk.sourceId,
        sourceTitle: chunk.sourceTitle,
        sourceKind: chunk.sourceKind,
        heading: chunk.heading,
        excerpt: bodyText.slice(0, 220) + (bodyText.length > 220 ? '…' : ''),
        text: bodyText,
        startOffset: chunk.startOffset ?? 0,
        endOffset: chunk.endOffset ?? bodyText.length,
      };
      list.push(entry);
      byChunkId.set(chunk.chunkId, entry);
    }
    return `[${entry.number}]`;
  }

  return { cite, list };
}

function selectKeySentences(chunks, maxPerSource = 3) {
  const bySource = new Map();
  for (const ch of chunks) {
    if (!bySource.has(ch.sourceId)) bySource.set(ch.sourceId, []);
    bySource.get(ch.sourceId).push(ch);
  }

  const picked = [];
  for (const [, srcChunks] of bySource.entries()) {
    let count = 0;
    for (const ch of srcChunks) {
      const sents = splitSentences(ch.text);
      const first = sents[0] || ch.text.trim();
      if (!first) continue;
      picked.push({ chunk: ch, sentence: first });
      count += 1;
      if (count >= maxPerSource) break;
    }
  }
  return picked;
}

function extractGlossaryTerms(chunks) {
  const terms = new Map();

  // Pattern 1: "Term (ACRONYM)" or "Term: definition" or "Term is/refers to ..."
  for (const ch of chunks) {
    for (const sentence of splitSentences(ch.text)) {
      const defMatch = sentence.match(/^([A-Z][A-Za-z0-9\s-]{2,36}?)\s+(?:is|are|refers to|means|measures|balances|reached)\s+(.+)$/);
      if (defMatch) {
        const term = defMatch[1].trim();
        if (term.split(/\s+/).length <= 4 && !terms.has(term.toLowerCase())) {
          terms.set(term.toLowerCase(), { term, definition: sentence, chunk: ch });
        }
      }
      const acroMatch = sentence.match(/\b([A-Z]{2,6})\b/);
      if (acroMatch) {
        const acr = acroMatch[1];
        if (!terms.has(acr.toLowerCase())) {
          terms.set(acr.toLowerCase(), { term: acr, definition: sentence, chunk: ch });
        }
      }
    }
  }

  // Fallback: top recurring informative tokens if fewer than 4 terms matched.
  if (terms.size < 4) {
    const freq = new Map();
    const firstChunk = new Map();
    for (const ch of chunks) {
      for (const tok of tokenize(ch.text)) {
        if (tok.length < 4) continue;
        freq.set(tok, (freq.get(tok) || 0) + 1);
        if (!firstChunk.has(tok)) firstChunk.set(tok, ch);
      }
    }
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    for (const [tok] of top) {
      if (terms.has(tok)) continue;
      const ch = firstChunk.get(tok);
      const sents = splitSentences(ch.text);
      const matching = sents.find((s) => s.toLowerCase().includes(tok)) || sents[0] || ch.text;
      const label = tok.charAt(0).toUpperCase() + tok.slice(1);
      terms.set(tok, { term: label, definition: matching, chunk: ch });
    }
  }

  return [...terms.values()]
    .sort((a, b) => a.term.localeCompare(b.term))
    .slice(0, 14);
}

function buildMindMapTree(notebookTitle, sources, chunks, tracker) {
  const root = {
    id: 'root',
    label: notebookTitle || 'Research Notebook',
    kind: 'root',
    summary: `${sources.length} included source${sources.length === 1 ? '' : 's'}`,
    children: [],
  };

  for (const src of sources) {
    const srcChunks = chunks.filter((c) => c.sourceId === src.id);
    const byHeading = new Map();
    for (const ch of srcChunks) {
      const h = ch.heading && ch.heading !== src.title ? ch.heading : 'Key Points';
      if (!byHeading.has(h)) byHeading.set(h, []);
      byHeading.get(h).push(ch);
    }

    const topicNodes = [];
    for (const [heading, hChunks] of byHeading.entries()) {
      const leaves = [];
      for (const ch of hChunks.slice(0, 3)) {
        const sents = splitSentences(ch.text);
        const snippet = sents[0] || ch.text.slice(0, 140);
        const ref = tracker.cite(ch);
        leaves.push({
          id: `leaf-${ch.chunkId}`,
          label: snippet.length > 72 ? `${snippet.slice(0, 69)}…` : snippet,
          kind: 'fact',
          summary: `${snippet} ${ref}`,
          chunkId: ch.chunkId,
          sourceId: src.id,
          citationNumber: Number(ref.replace(/\D/g, '')),
          children: [],
        });
      }
      topicNodes.push({
        id: `topic-${src.id}-${topicNodes.length}`,
        label: heading,
        kind: 'topic',
        summary: `${hChunks.length} passage${hChunks.length === 1 ? '' : 's'}`,
        children: leaves,
      });
    }

    root.children.push({
      id: `src-${src.id}`,
      label: src.title,
      kind: 'source',
      summary: `${src.kind.toUpperCase()} • ${src.wordCount} words`,
      sourceId: src.id,
      children: topicNodes,
    });
  }

  return root;
}

function mapNote(row) {
  if (!row) return null;
  return {
    id: row.id,
    notebookId: row.notebook_id,
    kind: row.kind,
    title: row.title,
    contentMarkdown: row.content_markdown,
    data: JSON.parse(row.data_json || '{}'),
    citations: JSON.parse(row.citations_json || '[]'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Create studio notes generator & persistence service.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createNotesService(db) {
  const selectNotes = db.prepare(
    'SELECT * FROM notes WHERE notebook_id = ? ORDER BY updated_at DESC, created_at DESC',
  );
  const selectNote = db.prepare('SELECT * FROM notes WHERE id = ? AND notebook_id = ?');
  const insertNote = db.prepare(`
    INSERT INTO notes (id, notebook_id, kind, title, content_markdown, data_json, citations_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const deleteNoteStmt = db.prepare('DELETE FROM notes WHERE id = ? AND notebook_id = ?');

  function loadIncludedContext(notebookId) {
    const nb = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(notebookId);
    if (!nb) throw httpError(404, 'notebook not found');

    const sources = db
      .prepare('SELECT * FROM sources WHERE notebook_id = ? AND included = 1 ORDER BY created_at ASC')
      .all(notebookId)
      .map((s) => ({
        id: s.id,
        title: s.title,
        kind: s.kind,
        wordCount: s.word_count,
      }));

    if (sources.length === 0) {
      throw httpError(400, 'Include at least one source before generating notes');
    }

    const chunks = db
      .prepare(`
        SELECT c.id AS chunkId, c.source_id AS sourceId, c.chunk_index AS chunkIndex,
               c.heading, c.text, c.start_offset AS startOffset, c.end_offset AS endOffset,
               s.title AS sourceTitle, s.kind AS sourceKind
        FROM chunks c
        JOIN sources s ON s.id = c.source_id
        WHERE c.notebook_id = ? AND s.included = 1
        ORDER BY s.created_at ASC, c.chunk_index ASC
      `)
      .all(notebookId);

    return { notebook: nb, sources, chunks };
  }

  return {
    list(notebookId) {
      return selectNotes.all(notebookId).map(mapNote);
    },

    get(notebookId, noteId) {
      const row = selectNote.get(noteId, notebookId);
      if (!row) throw httpError(404, 'note not found');
      return mapNote(row);
    },

    remove(notebookId, noteId) {
      this.get(notebookId, noteId);
      deleteNoteStmt.run(noteId, notebookId);
      return { ok: true };
    },

    pin(notebookId, { title = 'Pinned Answer', contentMarkdown, citations = [] }) {
      const clean = String(contentMarkdown ?? '').trim();
      if (!clean) throw httpError(400, 'Note content is required');
      const id = randomBytes(10).toString('hex');
      insertNote.run(
        id,
        notebookId,
        'pinned',
        String(title).trim() || 'Pinned Answer',
        clean,
        JSON.stringify({}),
        JSON.stringify(citations),
      );
      return this.get(notebookId, id);
    },

    generate(notebookId, kind) {
      const cleanKind = String(kind ?? '').trim();
      if (!NOTE_KINDS.includes(cleanKind) || cleanKind === 'pinned') {
        throw httpError(400, `Unsupported note kind: ${kind}`);
      }

      const { notebook, sources, chunks } = loadIncludedContext(notebookId);
      const tracker = makeCitationTracker();
      const keyPoints = selectKeySentences(chunks, 3);
      let title = '';
      let markdown = '';
      let data = {};

      switch (cleanKind) {
        case 'summary': {
          title = `Summary — ${notebook.title}`;
          const lines = [`# ${title}`, '', `Grounded synthesis across ${sources.length} source(s):`, ''];
          for (const src of sources) {
            const srcItems = keyPoints.filter((k) => k.chunk.sourceId === src.id);
            lines.push(`## ${src.title}`);
            for (const item of srcItems) {
              const ref = tracker.cite(item.chunk);
              lines.push(`- ${item.sentence} ${ref}`);
            }
            lines.push('');
          }
          markdown = lines.join('\n').trim();
          break;
        }

        case 'study_guide': {
          title = `Study Guide — ${notebook.title}`;
          const glossary = extractGlossaryTerms(chunks).slice(0, 6);
          const quizQuestions = keyPoints.slice(0, 5).map((item, i) => {
            const ref = tracker.cite(item.chunk);
            const topic = item.chunk.heading || item.chunk.sourceTitle;
            return {
              question: `Q${i + 1}. What do the sources state regarding ${topic}?`,
              answer: `${item.sentence} ${ref}`,
            };
          });

          const lines = [
            `# ${title}`,
            '',
            '## Core Takeaways',
            ...keyPoints.slice(0, 6).map((item) => `- ${item.sentence} ${tracker.cite(item.chunk)}`),
            '',
            '## Review Questions & Grounded Answers',
            ...quizQuestions.flatMap((q) => [`**${q.question}**`, `${q.answer}`, '']),
            '## Key Terms',
            ...glossary.map((g) => `- **${g.term}**: ${g.definition} ${tracker.cite(g.chunk)}`),
          ];
          markdown = lines.join('\n').trim();
          data = { quizQuestions, keyTermCount: glossary.length };
          break;
        }

        case 'faq': {
          title = `FAQ — ${notebook.title}`;
          const pairs = [];
          const seenHeadings = new Set();
          for (const ch of chunks) {
            const topic = ch.heading || ch.sourceTitle;
            if (seenHeadings.has(topic) && pairs.length >= 4) continue;
            seenHeadings.add(topic);
            const sents = splitSentences(ch.text);
            if (sents.length === 0) continue;
            const ref = tracker.cite(ch);
            pairs.push({
              question: `What does ${ch.sourceTitle} explain about ${topic}?`,
              answer: `${sents.slice(0, 2).join(' ')} ${ref}`,
            });
            if (pairs.length >= 7) break;
          }
          const lines = [
            `# ${title}`,
            '',
            ...pairs.flatMap((p) => [`### ${p.question}`, p.answer, '']),
          ];
          markdown = lines.join('\n').trim();
          data = { items: pairs };
          break;
        }

        case 'briefing': {
          title = `Briefing Doc — ${notebook.title}`;
          const events = extractTimelineEvents(chunks).slice(0, 5);
          const lines = [
            `# ${title}`,
            '',
            '## Executive Overview',
            `This briefing synthesizes ${sources.length} active source(s) (${sources.map((s) => s.title).join(', ')}).`,
            '',
            '## Key Findings',
            ...keyPoints.map((k) => `- **${k.chunk.heading || k.chunk.sourceTitle}**: ${k.sentence} ${tracker.cite(k.chunk)}`),
          ];
          if (events.length > 0) {
            lines.push('', '## Notable Dates & Milestones');
            for (const ev of events) {
              lines.push(`- **${ev.dateLabel}**: ${ev.summary} ${tracker.cite(ev)}`);
            }
          }
          markdown = lines.join('\n').trim();
          break;
        }

        case 'timeline': {
          title = `Timeline — ${notebook.title}`;
          const events = extractTimelineEvents(chunks);
          const citedEvents = events.map((ev) => ({
            dateLabel: ev.dateLabel,
            sortKey: ev.sortKey,
            summary: ev.summary,
            sourceId: ev.sourceId,
            sourceTitle: ev.sourceTitle,
            chunkId: ev.chunkId,
            citation: tracker.cite(ev),
          }));
          const lines = [`# ${title}`, ''];
          if (citedEvents.length === 0) {
            lines.push('No explicit dates or years were found in the included sources.');
          } else {
            for (const ev of citedEvents) {
              lines.push(`- **${ev.dateLabel}** (${ev.sourceTitle}): ${ev.summary} ${ev.citation}`);
            }
          }
          markdown = lines.join('\n').trim();
          data = { events: citedEvents };
          break;
        }

        case 'glossary': {
          title = `Glossary — ${notebook.title}`;
          const entries = extractGlossaryTerms(chunks).map((g) => ({
            term: g.term,
            definition: g.definition,
            citation: tracker.cite(g.chunk),
          }));
          const lines = [
            `# ${title}`,
            '',
            ...entries.map((e) => `- **${e.term}** — ${e.definition} ${e.citation}`),
          ];
          markdown = lines.join('\n').trim();
          data = { entries };
          break;
        }

        case 'mind_map': {
          title = `Mind Map — ${notebook.title}`;
          const root = buildMindMapTree(notebook.title, sources, chunks, tracker);
          const lines = [`# ${title}`, ''];
          for (const srcNode of root.children) {
            lines.push(`- **${srcNode.label}** (${srcNode.summary})`);
            for (const topic of srcNode.children) {
              lines.push(`  - ${topic.label}`);
              for (const leaf of topic.children) {
                lines.push(`    - ${leaf.summary}`);
              }
            }
          }
          markdown = lines.join('\n').trim();
          data = { root };
          break;
        }
      }

      const id = randomBytes(10).toString('hex');
      insertNote.run(
        id,
        notebookId,
        cleanKind,
        title,
        markdown,
        JSON.stringify(data),
        JSON.stringify(tracker.list),
      );
      return this.get(notebookId, id);
    },
  };
}

export default createNotesService;
