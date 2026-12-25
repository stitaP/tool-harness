// LLM evaluation results, meta-review, and SFT/DPO dataset builder service.

import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_EXPORT_DIR = resolve(HERE, '../../data/training');

export const QUESTION_TYPES = [
  'overview',
  'easy_procedure',
  'complicated_procedure',
  'screenshot_diagnosis',
  'cross_topic',
];

export const VERDICTS = ['pass', 'partial', 'fail'];

const EXPERT_SYSTEM = {
  dev_xql: 'You are an AnalyticServer XQL and ASCS API engineering assistant. Generate accurate, complete, syntactically valid XQL XML queries (<xql:XQL> / <Query type="XQL">) matching Circana AnalyticServer v18.1 documentation.',
  dev_ascs: 'You are an AnalyticServer ASCS SOAP, XMLA, and ASXS Python engineering assistant. Provide accurate, complete API requests and behavior matching Circana AnalyticServer v18.1 documentation.',
  modeler_hierarchies: 'You are an AnalyticServer Modeling Studio expert. Explain schemas, table joins, dimensions, database member operations, hierarchy types, and member attributes with accurate step-by-step instructions.',
  modeler_measures_rules: 'You are an AnalyticServer Modeler, Function Reference, Analyst, and PlasmaStudio assistant. Provide exact measure data map rules, formula syntax/parameters, and accurate workflows.',
  admin_config: 'You are an AnalyticServer Configuration & Database Tuning expert. State exact parameter names, default values, permitted options, restart requirements, and repository/logging table schemas.',
  admin_ops: 'You are an AnalyticServer System Administrator expert. Provide clear procedures for installation, ODBC drivers, startup, caching, Log4Cxx logging, security, SSL/TLS, LDAP, backup/restore, and troubleshooting.',
  general: 'You are a Circana AnalyticServer v18.1 documentation and engineering assistant. Answer accurately with complete steps, parameters, and syntax.',
};

function mapEval(row) {
  return {
    id: row.id,
    notebookId: row.notebook_id,
    batchName: row.batch_name,
    guideName: row.guide_name,
    pageRef: row.page_ref,
    questionType: row.question_type,
    expertSkill: row.expert_skill,
    question: row.question,
    modelAnswer: row.model_answer,
    llmVerdict: row.llm_verdict,
    llmScore: Number(row.llm_score),
    llmRationale: row.llm_rationale,
    groundTruthAnswer: row.ground_truth_answer,
    humanRating: row.human_rating === null || row.human_rating === undefined ? null : Number(row.human_rating),
    humanFeedback: row.human_feedback,
    createdAt: row.created_at,
  };
}

function summarize(rows) {
  const byType = {};
  const bySkill = {};
  let pass = 0;
  let partial = 0;
  let fail = 0;
  let humanReviewed = 0;
  let scoreSum = 0;

  for (const r of rows) {
    if (r.llmVerdict === 'pass') pass += 1;
    else if (r.llmVerdict === 'partial') partial += 1;
    else fail += 1;
    if (r.humanRating !== null && r.humanRating !== undefined) humanReviewed += 1;
    scoreSum += r.llmScore || 0;

    if (!byType[r.questionType]) byType[r.questionType] = { total: 0, pass: 0, partial: 0, fail: 0 };
    byType[r.questionType].total += 1;
    byType[r.questionType][r.llmVerdict] += 1;

    if (!bySkill[r.expertSkill]) bySkill[r.expertSkill] = { total: 0, pass: 0, partial: 0, fail: 0 };
    bySkill[r.expertSkill].total += 1;
    bySkill[r.expertSkill][r.llmVerdict] += 1;
  }

  return {
    total: rows.length,
    pass,
    partial,
    fail,
    humanReviewed,
    avgScore: rows.length ? Number((scoreSum / rows.length).toFixed(1)) : 0,
    passRate: rows.length ? Number(((pass / rows.length) * 100).toFixed(1)) : 0,
    byType,
    bySkill,
  };
}

/**
 * Create evaluation & dataset-builder service backed by SQLite.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ exportDir?: string | null }} [options]
 */
export function createEvalService(db, { exportDir = DEFAULT_EXPORT_DIR } = {}) {
  const selectAll = db.prepare('SELECT * FROM eval_results ORDER BY created_at DESC, rowid DESC');
  const selectOne = db.prepare('SELECT * FROM eval_results WHERE id = ?');
  const insertStmt = db.prepare(`
    INSERT INTO eval_results
      (id, notebook_id, batch_name, guide_name, page_ref, question_type, expert_skill, question, model_answer, llm_verdict, llm_score, llm_rationale, ground_truth_answer)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateReviewStmt = db.prepare(`
    UPDATE eval_results
    SET human_rating = ?, human_feedback = ?, ground_truth_answer = ?, llm_verdict = ?
    WHERE id = ?
  `);
  const deleteStmt = db.prepare('DELETE FROM eval_results WHERE id = ?');

  return {
    list({ verdict = '', questionType = '', expertSkill = '', batchName = '', q = '' } = {}) {
      const all = selectAll.all().map(mapEval);
      const query = String(q ?? '').trim().toLowerCase();
      const filtered = all.filter((item) => {
        if (verdict && item.llmVerdict !== verdict) return false;
        if (questionType && item.questionType !== questionType) return false;
        if (expertSkill && item.expertSkill !== expertSkill) return false;
        if (batchName && item.batchName !== batchName) return false;
        if (query) {
          const hay = `${item.pageRef} ${item.question} ${item.modelAnswer} ${item.groundTruthAnswer} ${item.llmRationale}`.toLowerCase();
          if (!hay.includes(query)) return false;
        }
        return true;
      });
      return {
        evals: filtered,
        stats: summarize(all),
      };
    },

    recordBatch(items = []) {
      const list = Array.isArray(items) ? items : [items];
      const created = [];
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const raw of list) {
          const question = String(raw.question ?? '').trim();
          if (!question) {
            const err = new Error('question is required');
            err.status = 400;
            throw err;
          }
          const llmVerdict = VERDICTS.includes(raw.llmVerdict) ? raw.llmVerdict : 'fail';
          const questionType = QUESTION_TYPES.includes(raw.questionType) ? raw.questionType : 'overview';
          const id = String(raw.id || `eval_${randomBytes(8).toString('hex')}`);
          const llmScore = Math.max(0, Math.min(100, Number(raw.llmScore ?? (llmVerdict === 'pass' ? 100 : llmVerdict === 'partial' ? 50 : 0))));
          insertStmt.run(
            id,
            String(raw.notebookId ?? ''),
            String(raw.batchName ?? ''),
            String(raw.guideName ?? ''),
            String(raw.pageRef ?? ''),
            questionType,
            String(raw.expertSkill ?? 'general'),
            question,
            String(raw.modelAnswer ?? ''),
            llmVerdict,
            llmScore,
            String(raw.llmRationale ?? ''),
            String(raw.groundTruthAnswer ?? ''),
          );
          created.push(mapEval(selectOne.get(id)));
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      const all = selectAll.all().map(mapEval);
      return { created, count: created.length, stats: summarize(all) };
    },

    review(id, payload = {}) {
      const existing = selectOne.get(id);
      if (!existing) {
        const err = new Error('evaluation not found');
        err.status = 404;
        throw err;
      }
      const row = mapEval(existing);
      let humanRating = row.humanRating;
      if (payload.humanRating !== undefined) {
        humanRating = payload.humanRating === null ? null : Number(payload.humanRating);
        if (humanRating !== null && ![-1, 0, 1].includes(humanRating)) {
          const err = new Error('humanRating must be -1, 0, 1, or null');
          err.status = 400;
          throw err;
        }
      }
      const humanFeedback = payload.humanFeedback !== undefined ? String(payload.humanFeedback).trim() : row.humanFeedback;
      const groundTruthAnswer = payload.groundTruthAnswer !== undefined ? String(payload.groundTruthAnswer).trim() : row.groundTruthAnswer;
      const llmVerdict = payload.llmVerdict !== undefined && VERDICTS.includes(payload.llmVerdict)
        ? payload.llmVerdict
        : row.llmVerdict;

      updateReviewStmt.run(humanRating, humanFeedback, groundTruthAnswer, llmVerdict, id);
      const updated = mapEval(selectOne.get(id));
      const all = selectAll.all().map(mapEval);
      return { evaluation: updated, stats: summarize(all) };
    },

    remove(id) {
      const existing = selectOne.get(id);
      if (!existing) {
        const err = new Error('evaluation not found');
        err.status = 404;
        throw err;
      }
      deleteStmt.run(id);
      const all = selectAll.all().map(mapEval);
      return { ok: true, stats: summarize(all) };
    },

    exportDataset({ scope = 'needs_fix' } = {}) {
      const all = selectAll.all().map(mapEval);
      const sftLines = [];
      const dpoLines = [];

      for (const ev of all) {
        if (scope === 'needs_fix' && ev.llmVerdict === 'pass' && ev.humanRating !== -1) continue;
        const target = (ev.groundTruthAnswer || '').trim() || (ev.llmVerdict === 'pass' ? ev.modelAnswer.trim() : '');
        if (!target) continue;
        const sysPrompt = EXPERT_SYSTEM[ev.expertSkill] || EXPERT_SYSTEM.general;
        sftLines.push(JSON.stringify({
          id: `eval_sft_${ev.id}`,
          confirmed: true,
          skill: ev.expertSkill || 'general',
          question_type: ev.questionType,
          guide_name: ev.guideName,
          page_ref: ev.pageRef,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: ev.question },
            { role: 'assistant', content: target },
          ],
        }));

        if ((ev.llmVerdict === 'fail' || ev.llmVerdict === 'partial' || ev.humanRating === -1)
          && ev.modelAnswer.trim()
          && target !== ev.modelAnswer.trim()) {
          dpoLines.push(JSON.stringify({
            id: `eval_dpo_${ev.id}`,
            confirmed: true,
            skill: ev.expertSkill || 'general',
            question_type: ev.questionType,
            prompt: [
              { role: 'system', content: sysPrompt },
              { role: 'user', content: ev.question },
            ],
            chosen: target,
            rejected: ev.modelAnswer.trim(),
          }));
        }
      }

      const sftJsonl = sftLines.length ? `${sftLines.join('\n')}\n` : '';
      const dpoJsonl = dpoLines.length ? `${dpoLines.join('\n')}\n` : '';
      if (exportDir) {
        mkdirSync(exportDir, { recursive: true });
        writeFileSync(resolve(exportDir, 'eval_sft.jsonl'), sftJsonl, 'utf8');
        writeFileSync(resolve(exportDir, 'eval_dpo.jsonl'), dpoJsonl, 'utf8');
      }
      return {
        totalEvaluations: all.length,
        sftCount: sftLines.length,
        dpoCount: dpoLines.length,
        sftJsonl,
        dpoJsonl,
      };
    },
  };
}

export default { createEvalService, QUESTION_TYPES, VERDICTS };
