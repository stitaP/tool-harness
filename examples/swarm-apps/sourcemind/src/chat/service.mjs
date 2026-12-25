// Grounded Q&A chat service with persistent history, follow-up awareness, and verifiable citations.

import { randomBytes } from 'node:crypto';
import { hybridSearch } from '../rag/search.mjs';
import { createEmbedder } from '../rag/embedder.mjs';
import { createLlmAdapter } from '../llm/adapter.mjs';

function mapMessage(row) {
  return {
    id: row.id,
    notebookId: row.notebook_id,
    role: row.role,
    content: row.content,
    citations: JSON.parse(row.citations_json || '[]'),
    followups: JSON.parse(row.followups_json || '[]'),
    grounded: Boolean(row.grounded),
    createdAt: row.created_at,
  };
}

function buildRetrievalQuery(question, history) {
  const clean = String(question ?? '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const looksLikeFollowup =
    words.length <= 7 && /\b(it|they|them|those|these|that|this|more|why|how)\b/i.test(clean);
  if (!looksLikeFollowup) return clean;

  const prevUser = [...history].reverse().find((m) => m.role === 'user');
  if (!prevUser) return clean;
  return `${prevUser.content} ${clean}`;
}

/**
 * Create grounded chat service.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ embedder?: object, llm?: object }} [options]
 */
export function createChatService(db, { embedder = createEmbedder(), llm = createLlmAdapter() } = {}) {
  const selectHistory = db.prepare(
    'SELECT * FROM chat_messages WHERE notebook_id = ? ORDER BY created_at ASC, rowid ASC',
  );
  const insertMsg = db.prepare(`
    INSERT INTO chat_messages (id, notebook_id, role, content, citations_json, followups_json, grounded)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const deleteHistory = db.prepare('DELETE FROM chat_messages WHERE notebook_id = ?');

  return {
    listHistory(notebookId) {
      return selectHistory.all(notebookId).map(mapMessage);
    },

    clearHistory(notebookId) {
      deleteHistory.run(notebookId);
      return { ok: true };
    },

    async ask(notebookId, question, onProgress = null) {
      const cleanQuestion = String(question ?? '').trim();
      if (!cleanQuestion) {
        const err = new Error('Question is required');
        err.status = 400;
        throw err;
      }

      const history = this.listHistory(notebookId);
      const retrievalQuery = buildRetrievalQuery(cleanQuestion, history);

      onProgress?.({ stage: 'retrieving', message: 'Searching notebook sources...' });
      const passages = await hybridSearch(db, {
        notebookId,
        query: retrievalQuery,
        embedder,
        topK: 8,
      });

      onProgress?.({ stage: 'synthesizing', message: 'Synthesizing grounded answer...' });
      const result = await llm.answerGrounded({
        question: cleanQuestion,
        passages,
        history,
      });

      // Map used passage indices to sequential 1..N citation descriptors.
      const usedIndices = result.usedPassageIndices ?? [];
      const citations = usedIndices
        .map((idx, pos) => {
          const p = passages[idx];
          if (!p) return null;
          return {
            number: pos + 1,
            chunkId: p.chunkId,
            sourceId: p.sourceId,
            sourceTitle: p.sourceTitle,
            sourceKind: p.sourceKind,
            heading: p.heading,
            excerpt: p.text.slice(0, 240) + (p.text.length > 240 ? '…' : ''),
            text: p.text,
            startOffset: p.startOffset,
            endOffset: p.endOffset,
            score: Number(p.score.toFixed(4)),
          };
        })
        .filter(Boolean);

      const userMsgId = randomBytes(10).toString('hex');
      const assistantMsgId = randomBytes(10).toString('hex');

      db.exec('BEGIN IMMEDIATE');
      try {
        insertMsg.run(userMsgId, notebookId, 'user', cleanQuestion, '[]', '[]', 1);
        insertMsg.run(
          assistantMsgId,
          notebookId,
          'assistant',
          result.answer,
          JSON.stringify(citations),
          JSON.stringify(result.followups ?? []),
          result.grounded ? 1 : 0,
        );
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const all = this.listHistory(notebookId);
      const userMessage = all.find((m) => m.id === userMsgId);
      const assistantBase = all.find((m) => m.id === assistantMsgId);
      const assistantMessage = result.engagement ? { ...assistantBase, engagement: result.engagement } : assistantBase;
      onProgress?.({ stage: 'done', messageId: assistantMsgId });
      return { userMessage, assistantMessage };
    },
  };
}

export default createChatService;
