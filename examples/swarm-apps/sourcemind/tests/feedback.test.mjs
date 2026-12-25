import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/database.mjs';
import { createAccounts } from '../src/auth/accounts.mjs';
import { createNotebookService } from '../src/notebooks/service.mjs';
import { createChatService } from '../src/chat/service.mjs';
import { createSourceService } from '../src/sources/service.mjs';
import { createFeedbackService } from '../src/feedback/service.mjs';

describe('training review feedback persistence and JSONL export', () => {
  it('stores chat and page reviews and exports SFT + DPO training lines', async () => {
    const db = openDatabase(':memory:');
    const user = createAccounts(db).signup('reviewer@example.com', 'pass1234');
    const nb = createNotebookService(db).create({ ownerId: user.id, title: 'Review NB' });
    const sources = createSourceService(db);
    await sources.add(nb.id, {
      kind: 'text',
      title: 'Modeler User Guide',
      content: 'Create Standard Hierarchy\n1. Select root member and click Properties > Hierarchy Definition.\n2. Click Yes to generate members.',
    });
    const chat = createChatService(db);
    const { assistantMessage } = await chat.ask(nb.id, 'How do I create a Standard Hierarchy?');

    const fbSvc = createFeedbackService(db, { exportDir: null });
    const rec1 = fbSvc.record(nb.id, {
      messageId: assistantMessage.id,
      rating: -1,
      expertSkill: 'modeler_hierarchies',
      pageRef: 'Modeler User Guide | Page 101',
      idealAnswer: '1. Right-click root member > Properties > Hierarchy Definition [1].\n2. Select Standard and map columns [1].',
      reviewNote: 'Include all setup steps cleanly',
    });
    assert.equal(rec1.feedback.expertSkill, 'modeler_hierarchies');
    assert.ok(rec1.feedback.question.includes('Standard Hierarchy'));

    const rec2 = fbSvc.record(nb.id, {
      rating: 1,
      expertSkill: 'dev_xql',
      pageRef: 'Developers User Guide | Page 29',
      question: 'Write an XQL query',
      modelAnswer: '<xql:XQL />',
    });
    assert.equal(rec2.exports.totalFeedback, 2);
    assert.equal(rec2.exports.sftCount, 2);
    assert.equal(rec2.exports.dpoCount, 1);

    const exported = fbSvc.exportJsonl(nb.id);
    assert.equal(exported.sftCount, 2);
    assert.equal(exported.dpoCount, 1);
    const lines = exported.sftJsonl.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines[0].confirmed, true);
    assert.ok(['dev_xql', 'modeler_hierarchies'].includes(lines[0].skill));
    db.close();
  });
});
