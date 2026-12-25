import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/database.mjs';
import { createEvalService } from '../src/eval/service.mjs';

test('evaluation persistence, meta-review, delete, and SFT/DPO dataset export', () => {
  const db = openDatabase(':memory:');
  const evals = createEvalService(db, { exportDir: null });

  const batch = evals.recordBatch([
    {
      batchName: 'Modeler Batch 1',
      guideName: 'Modeler User Guide.md',
      pageRef: 'Page 101 | Standard Hierarchy',
      questionType: 'easy_procedure',
      expertSkill: 'modeler_hierarchies',
      question: 'How do you create a Standard Hierarchy in AS Modeling Studio?',
      modelAnswer: 'Open Database Rules -> New Rule.',
      llmVerdict: 'fail',
      llmScore: 15,
      llmRationale: 'Hallucinated Database Rules instead of Hierarchy Definition.',
      groundTruthAnswer: 'Right-click dimension root -> Properties > Hierarchy Definition -> Standard -> Level Groups -> Yes to rebuild.',
    },
    {
      batchName: 'Modeler Batch 1',
      guideName: 'Modeler User Guide.md',
      pageRef: 'Page 16 | Setup Schema',
      questionType: 'overview',
      expertSkill: 'modeler_hierarchies',
      question: 'What is the maximum number of connections allowed in Schema Explorer?',
      modelAnswer: '256 connections.',
      llmVerdict: 'pass',
      llmScore: 100,
      llmRationale: 'Matches documentation.',
      groundTruthAnswer: '256 connections.',
    },
  ]);

  assert.equal(batch.count, 2);
  assert.equal(batch.stats.fail, 1);
  assert.equal(batch.stats.pass, 1);

  const failId = batch.created[0].id;
  const rev = evals.review(failId, {
    humanRating: 1,
    humanFeedback: 'Accurate catch; keep for DPO training.',
  });
  assert.equal(rev.evaluation.humanRating, 1);
  assert.equal(rev.stats.humanReviewed, 1);

  const exp = evals.exportDataset({ scope: 'needs_fix' });
  assert.equal(exp.sftCount, 1);
  assert.equal(exp.dpoCount, 1);
  const dpo = JSON.parse(exp.dpoJsonl.trim());
  assert.equal(dpo.chosen, 'Right-click dimension root -> Properties > Hierarchy Definition -> Standard -> Level Groups -> Yes to rebuild.');
  assert.equal(dpo.rejected, 'Open Database Rules -> New Rule.');

  const del = evals.remove(batch.created[1].id);
  assert.equal(del.stats.total, 1);
  db.close();
});
