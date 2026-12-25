import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatbot } from '../server.mjs';

const cfgBase = () => ({ __dir: new URL('..', import.meta.url).pathname, registry: '../data/training/admin_guide/config_params/registry.json', outDir: mkdtempSync(join(tmpdir(), 'cb-')),
  small: { name: 'small' }, big: { name: 'big' }, reviewers: [{ name: 'r1' }, { name: 'r2' }], autoAccept: true });

// scripted model endpoints
function fakeChat(script) {
  const calls = [];
  const chat = async (ep, messages) => { const sys = messages.find((m) => m.role === 'system')?.content ?? '', user = messages.at(-1).content; calls.push({ ep: ep.name, user }); return script(ep.name, sys, user); };
  chat.calls = calls; return chat;
}

test('validator catches a wrong default from the small model and the big model rewrites from the registry', async () => {
  const chat = fakeChat((ep, sys, user) => ep === 'small' ? (user.startsWith('Which configuration') ? 'Parameters: AddImplicitDummyCA' : 'The default value of AddImplicitDummyCA is True.') : 'The default value of AddImplicitDummyCA is False.');
  const bot = createChatbot(cfgBase(), { chat });
  const r = await bot.ask('What is the default value of AddImplicitDummyCA?', 'validated');
  assert.match(r.trace.decision, /failed the validator/); assert.ok(r.trace.validatorIssues.some((x) => /default is False/.test(x)));
  assert.match(r.answer, /False/); assert.ok(chat.calls.some((c) => c.ep === 'big'));
});

test('a correct draft passes the validator and the big model is not called', async () => {
  const chat = fakeChat((ep, sys, user) => ep === 'small' ? (user.startsWith('Which configuration') ? 'Parameters: AddImplicitDummyCA' : 'The default value of AddImplicitDummyCA is False.') : 'SHOULD NOT BE USED');
  const bot = createChatbot(cfgBase(), { chat });
  const r = await bot.ask('What is the default value of AddImplicitDummyCA?', 'validated');
  assert.match(r.trace.decision, /passed/); assert.equal(chat.calls.filter((c) => c.ep === 'big').length, 0);
});

test('invented parameter names from the small model never reach the big model', async () => {
  const chat = fakeChat((ep, sys, user) => ep === 'small' ? (user.startsWith('Which configuration') ? 'Parameters: TotallyMadeUpParameter, AddImplicitDummyCA' : 'It controls caching.') : 'rewritten');
  const bot = createChatbot(cfgBase(), { chat });
  const r = await bot.ask('Why do dummy cells show up in my hierarchy?', 'validated');
  assert.deepEqual(r.trace.memoInvented, ['TotallyMadeUpParameter']);
  assert.ok(!chat.calls.find((c) => c.ep === 'big').user.includes('TotallyMadeUpParameter'));
});

test('invalid draft restart claim is flagged', async () => {
  const chat = fakeChat((ep, sys, user) => ep === 'small' ? 'Changing AllowAsyncFileLogging does not need a restart.' : 'ok');
  const bot = createChatbot(cfgBase(), { chat });
  const p = bot.reg.byName.get('AllowAsyncFileLogging'); const want = p.needsRestart;
  const r = await bot.ask('Does changing AllowAsyncFileLogging require restarting AS?', 'validated');
  assert.equal(r.trace.validatorIssues.length > 0, want === true);
});

test('review route fixes, verifies by another reviewer, and writes training rows (fixed answer + variations)', async () => {
  const cfg = cfgBase();
  const chat = fakeChat((ep, sys, user) => {
    if (ep === 'small') return user.startsWith('Which configuration') ? 'Parameters: AddImplicitDummyCA' : 'default is True for AddImplicitDummyCA.';
    if (ep === 'big') return 'AddImplicitDummyCA defaults to False';
    if (/review chatbot answers/.test(sys)) return JSON.stringify({ grammarIssues: ['missing period'], technicalIssues: [], fixedAnswer: 'The default value of AddImplicitDummyCA is False.', variations: ['AddImplicitDummyCA is False by default.', 'By default AddImplicitDummyCA is set to False.', 'Unless changed, AddImplicitDummyCA stays False.'] });
    return JSON.stringify({ results: [0, 1, 2, 3].map((i) => ({ i, ok: true })) });
  });
  const bot = createChatbot(cfg, { chat });
  const r = await bot.ask('What is the default value of AddImplicitDummyCA?', 'review');
  assert.equal(r.review.status, 'verified'); assert.equal(r.review.accepted.length, 4);
  const rows = readFileSync(bot.reviewer.files.trainFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(rows.length, 4); assert.ok(rows.every((x) => x.messages[0].content.includes('AddImplicitDummyCA') && x.confirmed));
  assert.notEqual(r.review.reviewer, r.review.verifier);
  await bot.ask('What is the default value of AddImplicitDummyCA?', 'review'); // same answers are not duplicated
  assert.equal(readFileSync(bot.reviewer.files.trainFile, 'utf8').trim().split('\n').length, 4);
});

test('a review whose fix still contradicts the registry is not saved', async () => {
  const chat = fakeChat((ep, sys) => ep === 'small' ? 'The default value of AddImplicitDummyCA is True.' : /review chatbot answers/.test(sys) ? JSON.stringify({ grammarIssues: [], technicalIssues: [], fixedAnswer: 'The default value of AddImplicitDummyCA is True.', variations: [] }) : JSON.stringify({ results: [{ i: 0, ok: true }] }));
  const bot = createChatbot(cfgBase(), { chat });
  const r = await bot.ask('What is the default value of AddImplicitDummyCA?', 'review');
  assert.equal(r.review.status, 'needs-human'); assert.ok(!existsSync(bot.reviewer.files.trainFile));
});

test('product names from the guide are not flagged as invented parameters; invented ones are', async () => {
  const { loadRegistry, checkAnswer } = await import('../lib/registry.mjs');
  const reg = loadRegistry(new URL('../../data/training/admin_guide/config_params/registry.json', import.meta.url).pathname);
  assert.deepEqual(checkAnswer('Works with SplitByLevel.', reg, []), []);
  assert.ok(checkAnswer('Set MadeUpFlagName to True.', reg, []).length === 1);
});
