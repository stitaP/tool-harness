import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/database.mjs';
import { createAccounts } from '../src/auth/accounts.mjs';
import { createNotebookService } from '../src/notebooks/service.mjs';
import { createSourceService } from '../src/sources/service.mjs';
import { createChatService } from '../src/chat/service.mjs';
import { createNotesService } from '../src/notes/generator.mjs';
import { extractTimelineEvents } from '../src/notes/dates.mjs';
import { createLlmAdapter } from '../src/llm/adapter.mjs';

describe('grounded chat, dates, and studio notes', () => {
  it('answers from sources with accurate citations, declines off-topic questions, and supports follow-ups', async () => {
    const db = openDatabase(':memory:');
    const user = createAccounts(db).signup('user@example.com', 'pass1234');
    const nb = createNotebookService(db).create({ ownerId: user.id, title: 'Batteries' });
    const sources = createSourceService(db);
    const chat = createChatService(db);

    const s1 = await sources.add(nb.id, {
      kind: 'text',
      title: 'Sodium-Ion Paper',
      content: '# Cathode Chemistry\n\nSodium-ion batteries use Prussian white cathodes and avoid lithium and cobalt completely.\n\nIn November 2023, pilot lines reached 160 Wh/kg energy density.',
    });
    const s2 = await sources.add(nb.id, {
      kind: 'text',
      title: 'Grid Storage Brief',
      content: '# Cycle Life\n\nStationary sodium-ion packs achieved 4000 charge cycles at 25 degrees Celsius in 2024.',
    });

    const res1 = await chat.ask(nb.id, 'What cathode material do sodium-ion batteries use?');
    assert.equal(res1.assistantMessage.grounded, true);
    assert.match(res1.assistantMessage.content, /Prussian white/i);
    assert.match(res1.assistantMessage.content, /\[1\]/);
    assert.equal(res1.assistantMessage.citations[0].sourceId, s1.id);
    assert.ok(res1.assistantMessage.followups.length >= 1);

    const resOffTopic = await chat.ask(nb.id, 'Who won the 1994 FIFA World Cup final?');
    assert.equal(resOffTopic.assistantMessage.grounded, false);
    assert.match(resOffTopic.assistantMessage.content, /do not/i);
    assert.equal(resOffTopic.assistantMessage.citations.length, 0);

    const notes = createNotesService(db);
    const guide = notes.generate(nb.id, 'study_guide');
    assert.equal(guide.kind, 'study_guide');
    assert.match(guide.contentMarkdown, /Core Takeaways/);
    assert.ok(guide.citations.length >= 1);

    const timeline = notes.generate(nb.id, 'timeline');
    assert.equal(timeline.kind, 'timeline');
    assert.ok(timeline.data.events.length >= 2);
    assert.ok(timeline.data.events[0].sortKey <= timeline.data.events[1].sortKey);

    const mindMap = notes.generate(nb.id, 'mind_map');
    assert.equal(mindMap.data.root.children.length, 2);
    assert.ok(mindMap.data.root.children.some((c) => c.sourceId === s2.id));

    const pinned = notes.pin(nb.id, {
      title: 'Cathode Note',
      contentMarkdown: res1.assistantMessage.content,
      citations: res1.assistantMessage.citations,
    });
    assert.equal(pinned.kind, 'pinned');
    assert.equal(notes.list(nb.id).length, 4);

    db.close();
  });

  it('extracts and orders dates chronologically', () => {
    const events = extractTimelineEvents([
      { chunkId: 'c1', sourceId: 's1', sourceTitle: 'Doc', sourceKind: 'text', heading: 'History', text: 'By 2025 capacity doubled. On March 4, 2021 the lab opened. In 2019 research began.', startOffset: 0, endOffset: 80 },
    ]);
    assert.equal(events.length, 3);
    assert.equal(events[0].dateLabel, '2019');
    assert.equal(events[1].dateLabel, 'March 4, 2021');
    assert.equal(events[2].dateLabel, '2025');
  });

  it('parses remote LLM answers with thinking stripped and XQL/API citations mapped', async () => {
    const llm = createLlmAdapter({
      mode: 'remote',
      endpoint: 'http://127.0.0.1:8081/v1/chat/completions',
      model: 'sourcemind-qwen3.5-4b',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    '<think>checking passage 2</think>Use the `create-dimension` endpoint [2]:\n```xml\n<Query type="XQL"><Slices/></Query>\n```',
                },
              },
            ],
          }),
          { status: 200 },
        ),
    });

    const out = await llm.answerGrounded({
      question: 'Write an XQL query',
      passages: [
        { sourceTitle: 'Other', heading: 'Intro', text: 'Unrelated text.', score: 0.2 },
        { sourceTitle: 'Developers User Guide', heading: 'XQL', text: '<Query type="XQL">...</Query>', score: 0.9 },
      ],
    });
    assert.equal(out.grounded, true);
    assert.doesNotMatch(out.answer, /<think>/);
    assert.match(out.answer, /\[1\]/);
    assert.deepEqual(out.usedPassageIndices, [1]);
  });
});
