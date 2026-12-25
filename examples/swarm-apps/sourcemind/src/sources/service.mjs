// Source ingestion, chunk indexing, and include/exclude toggle service.

import { randomBytes } from 'node:crypto';
import { extractSource } from '../extractors/index.mjs';
import { chunkText } from '../rag/chunker.mjs';
import { createEmbedder, encodeEmbedding } from '../rag/embedder.mjs';

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function mapSource(row) {
  if (!row) return null;
  let metadata = {};
  try {
    metadata = JSON.parse(row.metadata_json || '{}');
  } catch {
    metadata = {};
  }
  return {
    id: row.id,
    notebookId: row.notebook_id,
    title: row.title,
    kind: row.kind,
    origin: row.origin,
    rawText: row.raw_text,
    metadata,
    included: Boolean(row.included),
    wordCount: Number(row.word_count),
    chunkCount: Number(row.chunk_count),
    createdAt: row.created_at,
  };
}

/**
 * Create source management & indexing service.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ embedder?: object, fetchImpl?: typeof fetch }} [options]
 */
export function createSourceService(db, { embedder = createEmbedder(), fetchImpl } = {}) {
  const selectByNotebook = db.prepare(
    'SELECT * FROM sources WHERE notebook_id = ? ORDER BY created_at ASC',
  );
  const selectById = db.prepare(
    'SELECT * FROM sources WHERE id = ? AND notebook_id = ?',
  );
  const selectChunks = db.prepare(
    'SELECT id, source_id, notebook_id, chunk_index, heading, text, start_offset, end_offset, token_count FROM chunks WHERE source_id = ? AND notebook_id = ? ORDER BY chunk_index ASC',
  );
  const insertSource = db.prepare(`
    INSERT INTO sources (id, notebook_id, title, kind, origin, raw_text, metadata_json, included, word_count, chunk_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);
  const insertChunk = db.prepare(`
    INSERT INTO chunks (id, source_id, notebook_id, chunk_index, heading, text, start_offset, end_offset, token_count, embedding_blob)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertFts = db.prepare(`
    INSERT INTO chunks_fts (chunk_id, source_id, notebook_id, heading, text)
    VALUES (?, ?, ?, ?, ?)
  `);
  const updateIncluded = db.prepare(
    'UPDATE sources SET included = ? WHERE id = ? AND notebook_id = ?',
  );
  const deleteFtsBySource = db.prepare('DELETE FROM chunks_fts WHERE source_id = ?');
  const deleteSourceStmt = db.prepare('DELETE FROM sources WHERE id = ? AND notebook_id = ?');
  const touchNotebook = db.prepare(
    "UPDATE notebooks SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
  );

  return {
    list(notebookId, { includeRawText = false } = {}) {
      return selectByNotebook.all(notebookId).map((row) => {
        const item = mapSource(row);
        if (!includeRawText) delete item.rawText;
        return item;
      });
    },

    get(notebookId, sourceId) {
      const row = selectById.get(sourceId, notebookId);
      if (!row) throw httpError(404, 'source not found');
      return mapSource(row);
    },

    getChunks(notebookId, sourceId) {
      this.get(notebookId, sourceId);
      return selectChunks.all(sourceId, notebookId).map((c) => ({
        id: c.id,
        sourceId: c.source_id,
        notebookId: c.notebook_id,
        chunkIndex: c.chunk_index,
        heading: c.heading,
        text: c.text,
        startOffset: c.start_offset,
        endOffset: c.end_offset,
        tokenCount: c.token_count,
      }));
    },

    async add(notebookId, input, onProgress = null) {
      onProgress?.({ stage: 'extracting', message: 'Extracting text from source...' });
      const extracted = await extractSource({
        ...input,
        fetchImpl: input.fetchImpl ?? fetchImpl,
      });

      onProgress?.({ stage: 'chunking', message: 'Splitting into passages...' });
      const chunks = chunkText(extracted.text, {
        defaultHeading: extracted.title,
      });

      onProgress?.({ stage: 'embedding', message: `Indexing ${chunks.length} passages...` });
      const vectors = await embedder.embedBatch(
        chunks.map((c) => (c.heading ? `${c.heading}\n${c.text}` : c.text)),
      );

      const sourceId = randomBytes(10).toString('hex');

      db.exec('BEGIN IMMEDIATE');
      try {
        insertSource.run(
          sourceId,
          notebookId,
          extracted.title,
          extracted.kind,
          extracted.origin,
          extracted.text,
          JSON.stringify(extracted.metadata),
          extracted.wordCount,
          chunks.length,
        );

        for (let i = 0; i < chunks.length; i += 1) {
          const ch = chunks[i];
          const chunkId = randomBytes(10).toString('hex');
          const blob = encodeEmbedding(vectors[i]);
          insertChunk.run(
            chunkId,
            sourceId,
            notebookId,
            ch.chunkIndex,
            ch.heading,
            ch.text,
            ch.startOffset,
            ch.endOffset,
            ch.tokenCount,
            blob,
          );
          insertFts.run(chunkId, sourceId, notebookId, ch.heading, ch.text);
        }

        touchNotebook.run(notebookId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      onProgress?.({ stage: 'done', sourceId, chunkCount: chunks.length });
      return this.get(notebookId, sourceId);
    },

    setIncluded(notebookId, sourceId, included) {
      this.get(notebookId, sourceId);
      updateIncluded.run(included ? 1 : 0, sourceId, notebookId);
      touchNotebook.run(notebookId);
      return this.get(notebookId, sourceId);
    },

    remove(notebookId, sourceId) {
      this.get(notebookId, sourceId);
      db.exec('BEGIN IMMEDIATE');
      try {
        deleteFtsBySource.run(sourceId);
        deleteSourceStmt.run(sourceId, notebookId);
        touchNotebook.run(notebookId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return { ok: true };
    },
  };
}

export default createSourceService;
