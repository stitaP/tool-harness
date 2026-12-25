// Parameter registry: BM25 search, exact-name detection and answer checks against registry facts.
import { readFileSync } from 'node:fs';

const STOP = new Set('the a an of to in is it and or for on be as at by this that with from are was can does do what which how when why if not no yes i my we you your'.split(' '));
export const tokens = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t && !STOP.has(t));

export function loadRegistry(path) {
  const { params } = JSON.parse(readFileSync(path, 'utf8'));
  return buildRegistry(params);
}

export function buildRegistry(params) {
  const byName = new Map(params.map((p) => [p.name, p]));
  const lower = new Map(params.map((p) => [p.name.toLowerCase(), p]));
  const docs = params.map((p) => {
    const nm = tokens(p.name);
    const body = tokens(`${p.description} ${p.feature ?? ''} ${p.category ?? ''} ${(p.snippets ?? []).slice(0, 2).join(' ')}`);
    return { p, tf: countTerms([...nm, ...nm, ...nm, ...body]), len: nm.length * 3 + body.length };
  });
  const df = new Map();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  // CamelCase words that occur anywhere in the guide text (product names such as ColdFusion) are not invented parameters
  const known = new Set();
  for (const p of params) for (const m of `${p.description} ${(p.snippets ?? []).join(' ')}`.matchAll(/\b[A-Z][a-z0-9]+(?:[A-Z][A-Za-z0-9]*)+\b/g)) known.add(m[0]);
  const avg = docs.reduce((s, d) => s + d.len, 0) / docs.length;
  const N = docs.length;
  function search(q, k = 5) {
    const qt = [...new Set(tokens(q))];
    const scored = docs.map((d) => {
      let s = 0;
      for (const t of qt) { const f = d.tf.get(t); if (!f) continue; const idf = Math.log(1 + (N - df.get(t) + 0.5) / (df.get(t) + 0.5)); s += idf * (f * 2.5) / (f + 1.5 * (0.25 + 0.75 * d.len / avg)); }
      return { p: d.p, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, k);
    return scored.map((x) => x.p);
  }
  function namesIn(text) { // exact parameter names appearing in text (case-insensitive, whole word)
    const found = [];
    for (const m of String(text).matchAll(/[A-Za-z][A-Za-z0-9_]{5,}/g)) { const p = lower.get(m[0].toLowerCase()); if (p && !found.includes(p)) found.push(p); }
    return found;
  }
  return { params, byName, known, search, namesIn, size: N };
}

function countTerms(ts) { const m = new Map(); for (const t of ts) m.set(t, (m.get(t) ?? 0) + 1); return m; }

export function rowText(p) {
  const rel = [...(p.dependsOn ?? []), ...(p.activates ?? [])];
  const vs = p.valueSpec ?? {};
  return [`PARAMETER ${p.name}`, `DESCRIPTION: ${p.description}`, `DEFAULT: ${p.default || '(none)'}`, `NEEDS RESTART: ${p.needsRestart === null ? 'unknown' : p.needsRestart ? 'yes' : 'no'}`,
    `CATEGORY: ${p.category ?? ''}${p.feature ? ` (${p.feature})` : ''}`,
    vs.values?.length ? `VALUES: ${vs.values.join(', ')}` : vs.range ? `RANGE: ${vs.range}${vs.unit ? ' ' + vs.unit : ''}` : vs.type === 'boolean' ? 'VALUES: True, False' : '',
    rel.length ? `RELATED: ${rel.join(', ')}` : '', ...(p.snippets ?? []).slice(0, 1).map((s) => `GUIDE TEXT: ${s.slice(0, 400)}`)].filter(Boolean).join('\n');
}

// Programmatic technical check of an answer against registry rows. Returns a list of issues (strings).
export function checkAnswer(answer, reg, rows) {
  const issues = [];
  const context = rows.map(rowText).join(' ');
  for (const m of String(answer).matchAll(/\b[A-Z][a-z0-9]+(?:[A-Z][A-Za-z0-9]*)+\b/g)) {
    const n = m[0];
    if (!reg.byName.has(n) && !reg.known?.has(n) && !context.includes(n)) issues.push(`unknown parameter name "${n}"`);
  }
  for (const sent of String(answer).split(/(?<=[.!?])\s+/)) {
    const named = reg.namesIn(sent).filter((p) => rows.includes(p));
    if (named.length !== 1) continue;
    const p = named[0];
    if (/default/i.test(sent) && p.default) {
      const m = sent.match(/\b(True|False|\d+(?:\.\d+)?)\b/i);
      if (m && m[1].toLowerCase() !== p.default.trim().toLowerCase().replace(/^"|"$/g, '')) issues.push(`${p.name}: default is ${p.default}, answer says ${m[1]}`);
    }
    if (/restart/i.test(sent) && p.needsRestart !== null) {
      const neg = /\b(no|not|n't|without|never)\b/i.test(sent);
      const says = !neg;
      if (says !== p.needsRestart) issues.push(`${p.name}: ${p.needsRestart ? 'needs' : 'does not need'} a restart, answer says the opposite`);
    }
  }
  return issues;
}

// Facts the question asks for, taken from the registry: the draft answer must contain them.
export function expectedFacts(question, rows) {
  const out = [];
  if (rows.length !== 1) return out;          // only unambiguous when exactly one parameter is the subject
  const p = rows[0];
  if (/default/i.test(question) && p.default && p.default.trim() !== '""') out.push({ what: 'default value', must: p.default.trim().replace(/^"|"$/g, '') });
  if (/restart/i.test(question) && p.needsRestart !== null) out.push({ what: 'restart answer', yesno: p.needsRestart });
  if (/categor|which group|what kind/i.test(question) && p.category) out.push({ what: 'category', must: p.category });
  if (/what values|which values|allowed|accept|range/i.test(question)) { const vs = p.valueSpec ?? {}; const vals = vs.values?.length ? vs.values : vs.type === 'boolean' ? ['True', 'False'] : []; for (const v of vals) out.push({ what: 'allowed value', must: v }); if (vs.range) out.push({ what: 'range', must: String(vs.range) }); }
  return out;
}

// Full validator: registry checks + expected facts. Returns {ok, issues}.
export function validateDraft(question, answer, reg, rows) {
  const issues = checkAnswer(answer, reg, rows);
  if (!String(answer).trim()) issues.push('empty answer');
  if (/^(.{1,40})\1{2,}/.test(String(answer).trim())) issues.push('repeated text (loop)');
  for (const f of expectedFacts(question, rows)) {
    if (f.yesno !== undefined) { const neg = /\b(no|not|n't|without|never)\b/i.test(answer), yes = /\byes\b|\bneeds?\b|\brequires?\b/i.test(answer); if ((f.yesno && (neg || !yes)) || (!f.yesno && !neg)) issues.push(`restart answer should be ${f.yesno ? 'yes' : 'no'}`); }
    else if (!String(answer).toLowerCase().includes(f.must.toLowerCase())) issues.push(`missing ${f.what} "${f.must}"`);
  }
  return { ok: issues.length === 0, issues };
}
