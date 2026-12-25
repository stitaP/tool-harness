// Review feedback persistence & Rust_Trainer SFT / DPO JSONL export service.

import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_EXPORT_DIR = resolve(HERE, '../../data/training');

export const EXPERT_SKILLS = [
  'general',
  'dev_xql',
  'dev_ascs',
  'modeler_hierarchies',
  'modeler_measures_rules',
  'admin_config',
  'admin_ops',
];

const GROUNDED_SYSTEM = [
  'You are SourceMind, a highly accurate company knowledge & engineering assistant grounded strictly in the provided source passages.',
  'Rules:',
  '1. Answer ONLY using facts, parameters, schemas, XQL tags, and REST API endpoints present in the numbered passages [1]..[N].',
  '2. Cite every factual statement inline using [1], [2], etc. matching the passage number.',
  '3. When the user asks for an XQL query or API request, output a complete, runnable XQL XML (<Query type="XQL">...</Query>) or HTTP/JSON API request inside fenced code blocks using exact tag names, attributes, endpoints, and parameter names from the passages.',
  '4. If the passages do not contain enough information to answer, clearly state: "The included sources do not contain enough information to answer this question."',
].join('\n');

function mapFeedback(row) {
  return {
    id: row.id,
    notebookId: row.notebook_id,
    messageId: row.message_id,
    sourceId: row.source_id,
    rating: Number(row.rating),
    expertSkill: row.expert_skill,
    pageRef: row.page_ref,
    question: row.question,
    modelAnswer: row.model_answer,
    idealAnswer: row.ideal_answer,
    reviewNote: row.review_note,
    citations: JSON.parse(row.citations_json || '[]'),
    createdAt: row.created_at,
  };
}

/**
 * Create training feedback service backed by SQLite + JSONL exports for Rust_Trainer.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ exportDir?: string | null }} [options]
 */
export function createFeedbackService(db, { exportDir = DEFAULT_EXPORT_DIR } = {}) {
  const selectMsg = db.prepare('SELECT id, notebook_id, role, content, citations_json, created_at FROM chat_messages WHERE id = ? AND notebook_id = ?');
  const selectPrevUser = db.prepare(`
    SELECT content FROM chat_messages
    WHERE notebook_id = ? AND role = 'user' AND rowid < (SELECT rowid FROM chat_messages WHERE id = ?)
    ORDER BY rowid DESC LIMIT 1
  `);
  const insertStmt = db.prepare(`
    INSERT INTO training_feedback
      (id, notebook_id, message_id, source_id, rating, expert_skill, page_ref, question, model_answer, ideal_answer, review_note, citations_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const listByNotebook = db.prepare('SELECT * FROM training_feedback WHERE notebook_id = ? ORDER BY created_at DESC, rowid DESC');
  const listAllStmt = db.prepare('SELECT * FROM training_feedback ORDER BY created_at DESC, rowid DESC');
  const deleteStmt = db.prepare('DELETE FROM training_feedback WHERE id = ? AND notebook_id = ?');

  function formatPromptWithCitations(question, citations) {
    if (!Array.isArray(citations) || citations.length === 0) return question;
    const ctx = citations
      .map((c, i) => `[${c.number ?? i + 1}] Source: ${c.sourceTitle || 'Document'}${c.heading ? ` | Section: ${c.heading}` : ''}\n${c.text || c.excerpt || ''}`)
      .join('\n\n---\n\n');
    return `Source Passages:\n\n${ctx}\n\nQuestion: ${question}`;
  }

  function exportToFiles(notebookId = null) {
    const rows = (notebookId ? listByNotebook.all(notebookId) : listAllStmt.all()).map(mapFeedback);
    const sftLines = [];
    const dpoLines = [];

    for (const fb of rows) {
      const target = (fb.idealAnswer || '').trim() || (fb.rating === 1 ? fb.modelAnswer.trim() : '');
      const hasGrounded = fb.citations.length > 0;
      const sysPrompt = hasGrounded
        ? GROUNDED_SYSTEM
        : 'You are a helpful documentation and engineering assistant for AnalyticServer. Answer accurately using detailed steps and valid syntax.';
      const userPrompt = formatPromptWithCitations(
        fb.question || (fb.pageRef ? `Explain ${fb.pageRef} based on the documentation.` : 'Provide documentation details.'),
        fb.citations,
      );

      if (target) {
        sftLines.push(JSON.stringify({
          id: `fb_${fb.id}`,
          confirmed: true,
          skill: fb.expertSkill || 'general',
          page_ref: fb.pageRef,
          review_note: fb.reviewNote,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt },
            { role: 'assistant', content: target },
          ],
        }));
      }
      if (fb.rating === -1 && fb.idealAnswer.trim() && fb.modelAnswer.trim() && fb.idealAnswer.trim() !== fb.modelAnswer.trim()) {
        dpoLines.push(JSON.stringify({
          id: `dpo_${fb.id}`,
          confirmed: true,
          skill: fb.expertSkill || 'general',
          prompt: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt },
          ],
          chosen: fb.idealAnswer.trim(),
          rejected: fb.modelAnswer.trim(),
        }));
      }
    }

    if (exportDir) {
      mkdirSync(exportDir, { recursive: true });
      writeFileSync(resolve(exportDir, 'feedback_sft.jsonl'), sftLines.length ? `${sftLines.join('\n')}\n` : '', 'utf8');
      writeFileSync(resolve(exportDir, 'feedback_dpo.jsonl'), dpoLines.length ? `${dpoLines.join('\n')}\n` : '', 'utf8');
    }

    return {
      totalFeedback: rows.length,
      sftCount: sftLines.length,
      dpoCount: dpoLines.length,
      sftJsonl: sftLines.length ? `${sftLines.join('\n')}\n` : '',
      dpoJsonl: dpoLines.length ? `${dpoLines.join('\n')}\n` : '',
    };
  }

  return {
    record(notebookId, payload = {}) {
      const rating = Number(payload.rating ?? 0);
      if (![-1, 0, 1].includes(rating)) {
        const err = new Error('rating must be -1, 0, or 1');
        err.status = 400;
        throw err;
      }
      const expertSkill = EXPERT_SKILLS.includes(payload.expertSkill) ? payload.expertSkill : 'general';
      const messageId = String(payload.messageId ?? '').trim();
      const sourceId = String(payload.sourceId ?? '').trim();
      let question = String(payload.question ?? '').trim();
      let modelAnswer = String(payload.modelAnswer ?? '').trim();
      let citations = Array.isArray(payload.citations) ? payload.citations : [];

      if (messageId) {
        const msg = selectMsg.get(messageId, notebookId);
        if (msg) {
          if (!modelAnswer && msg.role === 'assistant') modelAnswer = msg.content;
          if (citations.length === 0) citations = JSON.parse(msg.citations_json || '[]');
          if (!question) {
            const prev = selectPrevUser.get(notebookId, messageId);
            if (prev?.content) question = prev.content;
          }
        }
      }

      const id = randomBytes(10).toString('hex');
      const pageRef = String(payload.pageRef ?? '').trim();
      const idealAnswer = String(payload.idealAnswer ?? '').trim();
      const reviewNote = String(payload.reviewNote ?? '').trim();

      insertStmt.run(
        id,
        notebookId,
        messageId,
        sourceId,
        rating,
        expertSkill,
        pageRef,
        question,
        modelAnswer,
        idealAnswer,
        reviewNote,
        JSON.stringify(citations),
      );

      if (exportDir) {
        mkdirSync(exportDir, { recursive: true });
        appendFileSync(
          resolve(exportDir, 'feedback_log.jsonl'),
          `${JSON.stringify({ id, notebookId, messageId, sourceId, rating, expertSkill, pageRef, question, modelAnswer, idealAnswer, reviewNote, createdAt: new Date().toISOString() })}\n`,
          'utf8',
        );
      }

      const exportsInfo = exportToFiles(null);
      return {
        feedback: {
          id,
          notebookId,
          messageId,
          sourceId,
          rating,
          expertSkill,
          pageRef,
          question,
          modelAnswer,
          idealAnswer,
          reviewNote,
          citations,
        },
        exports: { totalFeedback: exportsInfo.totalFeedback, sftCount: exportsInfo.sftCount, dpoCount: exportsInfo.dpoCount },
      };
    },

    list(notebookId) {
      return listByNotebook.all(notebookId).map(mapFeedback);
    },

    remove(notebookId, id) {
      deleteStmt.run(id, notebookId);
      exportToFiles(null);
      return { ok: true };
    },

    exportJsonl(notebookId = null) {
      return exportToFiles(notebookId);
    },
  };
}

export default { createFeedbackService, EXPERT_SKILLS };
