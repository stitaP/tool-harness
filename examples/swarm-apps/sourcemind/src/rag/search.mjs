// Hybrid retrieval combining SQLite vector similarity and FTS5 BM25 keyword search.

import { tokenize } from './chunker.mjs';
import { cosineSimilarity, createEmbedder, decodeEmbedding } from './embedder.mjs';

const QUERY_FILLER = new Set([
  'about', 'can', 'could', 'describe', 'do', 'does', 'explain', 'give', 'list',
  'make', 'may', 'me', 'more', 'please', 'show', 'tell', 'would',
]);

function tokenizeQuery(query) {
  const filtered = tokenize(query).filter((t) => !QUERY_FILLER.has(t));
  return filtered.length > 0 ? filtered : tokenize(query);
}

function buildFtsQueries(query) {
  const terms = [...new Set(tokenizeQuery(query))];
  if (terms.length === 0) {
    const raw = String(query ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (raw.length === 0) return { orExpr: '', rareExpr: '' };
    return { orExpr: raw.map((t) => `"${t}"`).join(' OR '), rareExpr: '' };
  }
  // Rare/specific terms: long identifiers or tokens extracted from CamelCase/snake_case
  const sortedBySpecificity = [...terms].sort((a, b) => b.length - a.length);
  const rareTerms = sortedBySpecificity.slice(0, Math.min(3, sortedBySpecificity.length));
  return {
    orExpr: terms.map((t) => `"${t}"`).join(' OR '),
    rareExpr: rareTerms.map((t) => `"${t}"`).join(' OR '),
  };
}

/**
 * Run hybrid vector + BM25 search across included sources in a notebook.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ notebookId: string, query: string, embedder?: object, topK?: number }} params
 */
export async function hybridSearch(db, { notebookId, query, embedder = createEmbedder(), topK = 6 }) {
  const cleanQuery = String(query ?? '').trim();
  if (!cleanQuery) return [];

  const rows = db.prepare(`
    SELECT
      c.id AS chunk_id,
      c.source_id,
      c.chunk_index,
      c.heading,
      c.text,
      c.start_offset,
      c.end_offset,
      c.embedding_blob,
      s.title AS source_title,
      s.kind AS source_kind
    FROM chunks c
    JOIN sources s ON s.id = c.source_id
    WHERE c.notebook_id = ? AND s.included = 1
    ORDER BY s.created_at ASC, c.chunk_index ASC
  `).all(notebookId);

  if (rows.length === 0) return [];

  const queryVec = await embedder.embed(cleanQuery);
  const vectorRanked = rows.map((row) => {
    const vec = decodeEmbedding(row.embedding_blob);
    const sim = Math.max(0, cosineSimilarity(queryVec, vec));
    return { row, vectorScore: sim };
  });
  vectorRanked.sort((a, b) => b.vectorScore - a.vectorScore);

  const vectorRankMap = new Map();
  const vectorScoreMap = new Map();
  vectorRanked.forEach((item, idx) => {
    vectorRankMap.set(item.row.chunk_id, idx + 1);
    vectorScoreMap.set(item.row.chunk_id, item.vectorScore);
  });

  // BM25 via SQLite FTS5 (run both full-query OR and rare-term query so rare identifiers aren't drowned out).
  const bm25ScoreMap = new Map();
  const bm25RankMap = new Map();
  const { orExpr, rareExpr } = buildFtsQueries(cleanQuery);
  for (const expr of [rareExpr, orExpr].filter(Boolean)) {
    try {
      const ftsRows = db.prepare(`
        SELECT f.chunk_id, -bm25(chunks_fts) AS relevance
        FROM chunks_fts f
        JOIN sources s ON s.id = f.source_id
        WHERE chunks_fts MATCH ? AND f.notebook_id = ? AND s.included = 1
        ORDER BY bm25(chunks_fts) ASC
        LIMIT 80
      `).all(expr, notebookId);

      const maxRel = ftsRows.reduce((m, r) => Math.max(m, Number(r.relevance) || 0), 0) || 1;
      ftsRows.forEach((r, idx) => {
        const norm = Math.max(0, (Number(r.relevance) || 0) / maxRel);
        const prev = bm25ScoreMap.get(r.chunk_id) ?? 0;
        if (norm > prev) bm25ScoreMap.set(r.chunk_id, norm);
        if (!bm25RankMap.has(r.chunk_id) || idx + 1 < bm25RankMap.get(r.chunk_id)) {
          bm25RankMap.set(r.chunk_id, idx + 1);
        }
      });
    } catch {
      // Safe fallback if query has unsupported FTS syntax.
    }
  }

  const queryTerms = tokenizeQuery(cleanQuery);
  // Compute IDF-like term weights across the notebook chunks so rare terms count far more than generic words.
  const termDocFreq = new Map();
  for (const t of queryTerms) {
    let df = 0;
    for (const row of rows) {
      if (row.text.toLowerCase().includes(t) || row.heading.toLowerCase().includes(t)) df += 1;
    }
    termDocFreq.set(t, Math.log((rows.length + 1) / (df + 1)) + 0.5);
  }
  const totalIdf = queryTerms.reduce((acc, t) => acc + (termDocFreq.get(t) || 1), 0) || 1;

  const lowerQuery = cleanQuery.toLowerCase();
  const queryBigrams = [];
  for (let i = 0; i + 1 < queryTerms.length; i += 1) {
    queryBigrams.push(`${queryTerms[i]} ${queryTerms[i + 1]}`);
  }
  const identifiers = cleanQuery.match(/[A-Za-z][A-Za-z0-9_/-]{3,}/g) || [];
  const specialIds = identifiers.filter((id) => /[A-Z0-9_/-]/.test(id.slice(1)));

  const fused = rows.map((row) => {
    const vecScore = vectorScoreMap.get(row.chunk_id) ?? 0;
    const bm25Score = bm25ScoreMap.get(row.chunk_id) ?? 0;
    const vecRank = vectorRankMap.get(row.chunk_id) ?? rows.length + 1;
    const bm25Rank = bm25RankMap.get(row.chunk_id) ?? rows.length + 1;

    // Reciprocal Rank Fusion + IDF-weighted overlap + bigram/heading/identifier boosts.
    const rrf = (1 / (40 + vecRank)) + (bm25Score > 0 ? 1 / (40 + bm25Rank) : 0);
    const headingLower = row.heading.toLowerCase();
    const hay = `${headingLower}\n${row.text}`.toLowerCase();
    const rawHay = `${row.heading}\n${row.text}`;

    let matchedWeight = 0;
    let headingHits = 0;
    for (const t of queryTerms) {
      if (hay.includes(t)) matchedWeight += termDocFreq.get(t) || 1;
      if (headingLower.includes(t)) headingHits += 1;
    }
    const termCoverage = matchedWeight / totalIdf;
    const headingBoost = queryTerms.length > 0 ? Math.min(0.35, (headingHits / queryTerms.length) * 0.35) : 0;
    const bigramHits = queryBigrams.filter((bg) => hay.includes(bg)).length;
    const bigramBoost = queryBigrams.length > 0 ? Math.min(0.45, bigramHits * 0.22) : 0;
    const phraseBoost = lowerQuery.length >= 6 && hay.includes(lowerQuery) ? 0.18 : 0;

    const exactIdHits = specialIds.filter((id) => rawHay.includes(id)).length;
    const idBoost = specialIds.length > 0 ? Math.min(0.95, exactIdHits * 0.55) : 0;
    const lenScale = row.text.trim().length < 60 ? 0.65 : 1.0;
    const isTocOrLicense = (rawHay.match(/\.{4,}|\.\s+\./g) || []).length >= 3
      || /Apache Software Foundation|PCRE LICENCE|Philip Hazel/i.test(rawHay);
    const boilerplateScale = isTocOrLicense ? 0.35 : 1.0;

    const score = (0.35 * vecScore + 0.30 * bm25Score + 0.35 * termCoverage + rrf * 8 + headingBoost + bigramBoost + phraseBoost + idBoost) * lenScale * boilerplateScale;

    return {
      chunkId: row.chunk_id,
      sourceId: row.source_id,
      sourceTitle: row.source_title,
      sourceKind: row.source_kind,
      chunkIndex: row.chunk_index,
      heading: row.heading,
      text: row.text,
      startOffset: row.start_offset,
      endOffset: row.end_offset,
      score,
      vectorScore: vecScore,
      bm25Score,
      termCoverage,
    };
  });

  fused.sort((a, b) => b.score - a.score);

  // Deduplicate near-identical text passages across duplicate guides (e.g. Glossary_v18.1 vs PlasmaStudio_V18.1).
  const selected = [];
  const seenFingerprints = new Set();
  for (const item of fused) {
    const fp = item.text.replace(/\s+/g, ' ').trim().slice(0, 140).toLowerCase();
    if (seenFingerprints.has(fp)) continue;
    seenFingerprints.add(fp);
    selected.push(item);
    if (selected.length >= topK) break;
  }
  return selected;
}

export default { hybridSearch };
