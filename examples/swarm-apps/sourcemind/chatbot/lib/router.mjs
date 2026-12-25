// Model router: three routes, all returning {answer, route, trace}.
//  direct    - question -> fine-tuned SmolLM2 only
//  validated - SmolLM2 names parameters (memo) + keyword search (RAG) -> registry rows -> bigger model answers from the rows
//  review    - validated (or direct) answer, then variations + grammar/technical review + fix; see review.mjs
import { rowText, checkAnswer, validateDraft } from './registry.mjs';

export const RETRIEVER_PROMPT = (q) => `Which configuration parameters are involved? Answer with parameter names only.\n${q}`;
const ANSWER_SYSTEM = 'You are an AnalyticServer (AS) administration assistant. Answer ONLY from the parameter records given. Use exact parameter names and values. If the records do not contain the answer, say so. Keep the answer short and in plain sentences. Never copy the record labels (such as NEEDS RESTART or DEFAULT) into the answer; write natural sentences.';

export function createRouter({ reg, chat, small, big }) {
  async function direct(question) {
    const t = Date.now();
    const answer = await chat(small, [{ role: 'user', content: question }], { temperature: 0 });
    return { route: 'direct', answer, rows: [], trace: { small: small.name, ms: Date.now() - t, programmaticIssues: answer.trim() ? checkAnswer(answer, reg, reg.namesIn(question)) : ['empty answer'] } };
  }

  // names suggested by SmolLM2 (memo), validated against the registry so invented names never reach the big model
  async function memoNames(question) {
    try {
      const out = await chat(small, [{ role: 'user', content: RETRIEVER_PROMPT(question) }], { temperature: 0, maxTokens: 80 });
      const raw = out.replace(/^Parameters:\s*/i, '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
      const valid = raw.map((n) => reg.byName.get(n)).filter(Boolean);
      return { raw, valid, invented: raw.filter((n) => !reg.byName.has(n)) };
    } catch (e) { return { raw: [], valid: [], invented: [], error: String(e.message) }; }
  }

  // Route 2. Step 1: SmolLM2 drafts an answer. Step 2: the validator checks the draft against registry facts.
  // Pass -> the draft is returned (fast). Fail -> the bigger model rewrites the answer from the registry rows.
  async function validated(question, { maxRows = 6 } = {}) {
    const t = Date.now();
    const exact = reg.namesIn(question);
    let draft = '', draftError;
    try { draft = await chat(small, [{ role: 'user', content: question }], { temperature: 0 }); } catch (e) { draftError = String(e.message); }
    const memo = await memoNames(question);
    const rag = reg.search(question, 5);
    // parameters the draft itself names also count as subjects to validate against
    const inDraft = reg.namesIn(draft);
    const rows = [];
    for (const p of [...exact, ...inDraft, ...memo.valid, ...rag]) if (!rows.includes(p) && rows.length < maxRows) rows.push(p);
    const subject = exact.length ? exact : inDraft.length === 1 ? inDraft : [];
    const verdict = validateDraft(question, draft, reg, subject.length === 1 ? subject : rows);
    const trace = { exact: exact.map((p) => p.name), draft, draftError, validatorIssues: verdict.issues, memoRaw: memo.raw, memoInvented: memo.invented, memoError: memo.error, rag: rag.map((p) => p.name), rowsUsed: rows.map((p) => p.name) };
    const unverifiable = !exact.length && !inDraft.length; // nothing to compare the draft with: do not trust it
    if (verdict.ok && !unverifiable) { trace.decision = 'draft passed the registry validator'; trace.ms = Date.now() - t; return { route: 'validated', answer: draft, rows: subject.length ? subject : rows, trace }; }
    trace.decision = unverifiable ? 'draft names no known parameter: rewritten from retrieved rows' : 'draft failed the validator: rewritten from registry rows';
    const context = rows.map(rowText).join('\n\n');
    let answer = '';
    try { answer = await chat(big, [{ role: 'system', content: ANSWER_SYSTEM }, { role: 'user', content: `RECORDS:\n${context}\n\nQUESTION: ${question}` }], { temperature: 0 }); }
    catch (e) { trace.bigError = String(e.message); }
    trace.rewrittenIssues = answer ? checkAnswer(answer, reg, rows) : ['no rewritten answer'];
    trace.ms = Date.now() - t;
    return { route: 'validated', answer, rows, trace, draft };
  }

  // auto: exact name + one of the structured facts -> direct then registry check; otherwise validated
  async function auto(question) {
    const named = reg.namesIn(question);
    const simple = named.length === 1 && /default|restart|category|what values|which values/i.test(question);
    if (simple) {
      const d = await direct(question);
      if (!d.trace.programmaticIssues.length && d.answer) { d.trace.autoReason = 'one parameter named, simple fact, direct answer passed the registry check'; return d; }
    }
    const v = await validated(question); v.trace.autoReason = simple ? 'direct answer failed the registry check' : 'question needs retrieval'; return v;
  }

  return { direct, validated, auto };
}
