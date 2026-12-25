// Memo-style pipeline proxy: small tuned model drafts -> RAG validator checks the draft against registry rows -> main model answers.
// Chat endpoint compatible with `harness finetune varied-score`. Records tokens + timing per stage in trace.jsonl.
// usage: node memo_pipeline.mjs <registry.json> <smol chat url> <main chat url> <port> <trace.jsonl> [k=4]
import http from "node:http"; import fs from "node:fs";
const [reg, SMOL, MAIN, port, tracef, kArg] = process.argv.slice(2); const K = Number(kArg || 4);
const params = JSON.parse(fs.readFileSync(reg, "utf8")).params;
const tok = s => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) || [];
const docs = params.map(p => tok([p.name, p.name, p.feature, p.category, p.description].join(" ")));
const df = new Map(); docs.forEach(d => new Set(d).forEach(t => df.set(t, (df.get(t) || 0) + 1)));
const N = docs.length, avg = docs.reduce((a, d) => a + d.length, 0) / N;
const byName = new Map(params.map(p => [p.name.toLowerCase(), p]));
const row = p => `- ${p.name} (category: ${p.category}; feature: ${p.feature}): ${p.description} Default: ${p.default}. Needs restart: ${p.needsRestart ? "yes" : "no"}. Values: ${JSON.stringify(p.valueSpec)}.` + (p.dependsOn?.length ? ` Depends on: ${p.dependsOn.join(", ")}.` : "") + (p.activates?.length ? ` Activates: ${p.activates.join(", ")}.` : "");
const named = t => [...new Set((t.match(/[A-Za-z][A-Za-z0-9_]{5,}/g) || []).filter(w => byName.has(w.toLowerCase())).map(w => byName.get(w.toLowerCase()).name))];
function bm25(q, k) {
  const qt = [...new Set(tok(q))];
  return params.map((p, i) => { let s = 0; const d = docs[i], tf = new Map(); d.forEach(t => tf.set(t, (tf.get(t) || 0) + 1));
    for (const t of qt) { const f = tf.get(t); if (!f) continue; const idf = Math.log(1 + (N - df.get(t) + .5) / (df.get(t) + .5)); s += idf * f * 2.2 / (f + 1.2 * (.25 + .75 * d.length / avg)); } return [s, p]; })
    .sort((a, b) => b[0] - a[0]).slice(0, k).map(x => x[1]);
}
async function llm(url, body) {
  const t0 = performance.now(); const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json(); const sec = (performance.now() - t0) / 1000; const u = j.usage || {};
  const text = j.choices?.[0]?.message?.content ?? ""; const comp = u.completion_tokens ?? Math.round(text.length / 4), prompt = u.prompt_tokens ?? null;
  return { text, stage: { prompt_tokens: prompt, completion_tokens: comp, total_tokens: (prompt ?? 0) + comp, sec: +sec.toFixed(2), completion_tok_per_s: +(comp / sec).toFixed(2), usage_reported: !!u.completion_tokens }, raw: j };
}
http.createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  if (req.method !== "POST") { res.writeHead(200); return res.end("ok"); }
  const j = JSON.parse(b); const q = j.messages.at(-1).content;
  try {
    // stage 1: tuned small model drafts closed-book
    const s1 = await llm(SMOL, { model: "smol", messages: [{ role: "user", content: q }], temperature: 0, max_tokens: 150 });
    // stage 2: RAG validator (no LLM): retrieve with question + draft, check parameters named in the draft against the registry
    const t2 = performance.now(); const draftNames = named(s1.text); const qNames = named(q);
    const hits = [...new Map([...qNames, ...draftNames].map(n => byName.get(n.toLowerCase())).concat(bm25(q + " " + s1.text, K)).map(p => [p.name, p])).values()].slice(0, K + 2);
    const unknown = (s1.text.match(/\b[A-Z][A-Za-z0-9]{8,}\b/g) || []).filter(w => /[a-z][A-Z]/.test(w) && !byName.has(w.toLowerCase()));
    const notes = [`Parameters named in the draft: ${draftNames.join(", ") || "none"}.`, unknown.length ? `Names in the draft that are NOT in the registry (likely invented): ${[...new Set(unknown)].join(", ")}.` : "", ...draftNames.map(n => { const p = byName.get(n.toLowerCase()); const d = String(p.default); return `Registry for ${n}: default=${d} (draft ${s1.text.includes(d) ? "mentions" : "does not mention"} it), restart=${p.needsRestart ? "yes" : "no"}.`; })].filter(Boolean);
    const valSec = (performance.now() - t2) / 1000;
    // stage 3: main model answers from the validated registry rows
    const prompt = `You answer questions about configuration parameters of the product. The registry rows are the authority for names, defaults, restart and values. A small draft model produced a draft that may be wrong; use it only as a hint and correct it where the registry differs.\n\nRegistry rows:\n${hits.map(row).join("\n")}\n\nValidator notes:\n${notes.join("\n")}\n\nDraft from small model:\n${s1.text}\n\nQuestion: ${q}\nGive a concise, exact answer. /no_think`;
    const s3 = await llm(MAIN, { ...j, messages: [{ role: "user", content: prompt }] });
    const raw_final = s3.text; const clean = raw_final.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^[\s\S]*<\/think>/, "").replace(/<think>[\s\S]*$/, "").trim();
    s3.text = clean; if (s3.raw.choices?.[0]?.message) s3.raw.choices[0].message.content = clean || raw_final;
    s3.stage.think_chars_stripped = raw_final.length - clean.length;
    fs.appendFileSync(tracef, JSON.stringify({ question: q, draft: s1.text, draftNames, retrieved: hits.map(h => h.name), notes, final: s3.text,
      stages: { smol_draft: s1.stage, validator: { sec: +valSec.toFixed(4), rows: hits.length, approx_context_tokens: Math.round(hits.map(row).join("\n").length / 4) }, main_answer: s3.stage } }) + "\n");
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(s3.raw));
  } catch (e) { res.writeHead(502); res.end(JSON.stringify({ error: String(e) })); }
}).listen(Number(port), "127.0.0.1");
