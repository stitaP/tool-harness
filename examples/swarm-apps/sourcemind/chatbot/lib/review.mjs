// Review route: variations of the answer, grammar + technical review by swarm agents, fix, and feed fixed answers back as training data.
import { appendFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseJsonLoose } from './llm.mjs';
import { rowText, checkAnswer } from './registry.mjs';

const REVIEW_SYSTEM = `You review chatbot answers about AnalyticServer configuration parameters against the parameter records.
1. Find grammar mistakes, broken sentences and unclear wording.
2. Find technical mistakes: any name, default value, allowed value, restart statement or relationship that disagrees with the records, and any claim not supported by them.
3. Write "fixedAnswer": the corrected answer, short (under 400 characters), plain sentences, only facts from the records.
4. Write "variations": exactly 3 differently worded versions of fixedAnswer that keep every fact identical.
Reply with ONLY JSON: {"grammarIssues":["..."],"technicalIssues":["..."],"fixedAnswer":"...","variations":["...","...","..."]}`;
const VERIFY_SYSTEM = `You verify answers about AnalyticServer configuration parameters. Given the records, a question and several candidate answers, decide for EACH whether it is grammatical and technically correct and fully supported by the records. Reply with ONLY JSON: {"results":[{"i":0,"ok":true,"problem":""}]}`;

export function createReviewer({ reg, chat, reviewers, outDir, autoAccept = true, guide = 'Administrators User Guide' }) {
  mkdirSync(outDir, { recursive: true });
  const queueFile = join(outDir, 'review_queue.jsonl'), trainFile = join(outDir, 'sft_train_next.jsonl'), retrFile = join(outDir, 'sft_train_retriever_next.jsonl');
  const seen = new Set(existsSync(trainFile) ? readFileSync(trainFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id) : []);
  const id = (...xs) => createHash('sha1').update(xs.join('\u0001')).digest('hex').slice(0, 12);

  async function firstWorking(task, messages, opts, pool = reviewers) {
    const errors = [];
    for (const ep of pool) { try { const out = await chat(ep, messages, opts); const j = parseJsonLoose(out); if (j) return { reviewer: ep.name, json: j }; errors.push(`${ep.name}: unreadable`); } catch (e) { errors.push(String(e.message).slice(0, 100)); } }
    throw new Error(`${task} failed on every reviewer: ${errors.join('; ')}`);
  }

  async function review(question, first) {
    const rows = first.rows?.length ? first.rows : reg.namesIn(question);
    const context = rows.map(rowText).join('\n\n');
    const progIssues = checkAnswer(first.answer, reg, rows);
    const r1 = await firstWorking('review', [{ role: 'system', content: REVIEW_SYSTEM }, { role: 'user', content: `RECORDS:\n${context || '(none found)'}\n\nQUESTION: ${question}\n\nANSWER TO REVIEW: ${first.answer || '(empty)'}\n\nCHECKER NOTES: ${progIssues.join('; ') || 'none'}` }], { temperature: 0.2, maxTokens: 1500 });
    const fixed = String(r1.json.fixedAnswer ?? '').trim();
    const variations = (Array.isArray(r1.json.variations) ? r1.json.variations : []).map((s) => String(s).trim()).filter((s) => s && s !== fixed);
    const cands = [fixed, ...variations].filter(Boolean);
    // programmatic check on every candidate, then a different reviewer verifies all of them
    const prog = cands.map((c) => checkAnswer(c, reg, rows));
    let verdicts = [], verifier = null;
    if (cands.length) {
      const msgs = [{ role: 'system', content: VERIFY_SYSTEM }, { role: 'user', content: `RECORDS:\n${context}\n\nQUESTION: ${question}\n\n${cands.map((c, i) => `CANDIDATE ${i}: ${c}`).join('\n')}` }];
      const others = reviewers.filter((r) => r.name !== r1.reviewer);   // a different agent checks the fix
      const r2 = await firstWorking('verify', msgs, { temperature: 0, maxTokens: 1000 }, others.length ? others : reviewers);
      verifier = r2.reviewer; verdicts = Array.isArray(r2.json.results) ? r2.json.results : [];
    }
    const good = cands.filter((c, i) => !prog[i].length && verdicts.find((v) => Number(v.i) === i)?.ok === true);
    const fixedOk = good.includes(fixed);
    const entry = {
      at: new Date().toISOString(), question, original: first.answer, route: first.route, rows: rows.map((p) => p.name),
      grammarIssues: r1.json.grammarIssues ?? [], technicalIssues: [...progIssues, ...(r1.json.technicalIssues ?? [])],
      fixedAnswer: fixed, variations, programmaticOnCandidates: prog, reviewer: r1.reviewer, verifier,
      accepted: [], status: fixedOk ? 'verified' : 'needs-human',
    };
    if (autoAccept && fixedOk) entry.accepted = accept(question, good, rows, first);
    appendFileSync(queueFile, JSON.stringify(entry) + '\n');
    return entry;
  }

  // write verified answers (fixed + variations of the SAME answer) as training rows for the next round
  function accept(question, answers, rows, first) {
    const written = [];
    for (const a of answers) {
      const rid = `next_${id(question, a)}`; if (seen.has(rid)) continue; seen.add(rid);
      appendFileSync(trainFile, JSON.stringify({ id: rid, confirmed: true, skill: 'config_param', question_type: 'reviewed', guide_name: guide, page_ref: 'Appendix', source: 'chatbot-review', topic: rows[0]?.name ?? '', messages: [{ role: 'user', content: question }, { role: 'assistant', content: a }] }) + '\n');
      written.push(a);
    }
    // teach the small model the right parameter names when its memo missed them
    const truth = rows.map((p) => p.name);
    const missed = first.trace?.memoRaw && truth.slice(0, 3).some((n) => !first.trace.memoRaw.includes(n));
    if (missed && truth.length) { const rid = `next_r_${id(question)}`; if (!seen.has(rid)) { seen.add(rid); appendFileSync(retrFile, JSON.stringify({ id: rid, source: 'chatbot-review-retriever', messages: [{ role: 'user', content: `Which configuration parameters are involved? Answer with parameter names only.\n${question}` }, { role: 'assistant', content: `Parameters: ${truth.slice(0, 3).join(', ')}` }] }) + '\n'); } }
    return written;
  }

  return { review, accept, files: { queueFile, trainFile, retrFile } };
}
