// RAG proxy: OpenAI-style chat endpoint that retrieves config-parameter rows from registry.json (BM25 + exact-name match),
// puts them in the prompt, and forwards to an LLM server. usage: node rag_proxy.mjs <registry.json> <upstream chat url> <port> <log.jsonl> [k=5]
import http from "node:http"; import fs from "node:fs";
const [reg, upstream, port, logf, kArg] = process.argv.slice(2); const K = Number(kArg || 5);
const params = JSON.parse(fs.readFileSync(reg, "utf8")).params;
const tok = s => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) || [];
const docs = params.map(p => tok([p.name, p.name, p.feature, p.category, p.description].join(" ")));
const df = new Map(); docs.forEach(d => new Set(d).forEach(t => df.set(t, (df.get(t) || 0) + 1)));
const N = docs.length, avg = docs.reduce((a, d) => a + d.length, 0) / N;
const row = p => `- ${p.name} (category: ${p.category}; feature: ${p.feature}): ${p.description} Default: ${p.default}. Needs restart: ${p.needsRestart ? "yes" : "no"}. Values: ${JSON.stringify(p.valueSpec)}.` + (p.dependsOn?.length ? ` Depends on: ${p.dependsOn.join(", ")}.` : "") + (p.activates?.length ? ` Activates: ${p.activates.join(", ")}.` : "");
function retrieve(q) {
  const qt = [...new Set(tok(q))], lq = q.toLowerCase(); const sc = params.map((p, i) => {
    let s = 0; const d = docs[i], tf = new Map(); d.forEach(t => tf.set(t, (tf.get(t) || 0) + 1));
    for (const t of qt) { const f = tf.get(t); if (!f) continue; const idf = Math.log(1 + (N - df.get(t) + .5) / (df.get(t) + .5)); s += idf * f * 2.2 / (f + 1.2 * (.25 + .75 * d.length / avg)); }
    if (lq.includes(p.name.toLowerCase())) s += 1000 + p.name.length; return s; });
  return sc.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]).slice(0, K).map(x => params[x[1]]);
}
http.createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  if (req.method !== "POST") { res.writeHead(200); return res.end("ok"); }
  const j = JSON.parse(b); const q = j.messages.at(-1).content; const hits = retrieve(q);
  const prompt = `You answer questions about configuration parameters of the product. Use only the reference rows below; be concise and exact about values, defaults and restart.\n\nReference rows:\n${hits.map(row).join("\n")}\n\nQuestion: ${q}`;
  j.messages = [{ role: "user", content: prompt }];
  fs.appendFileSync(logf, JSON.stringify({ question: q, retrieved: hits.map(h => h.name) }) + "\n");
  try { const r = await fetch(upstream, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(j) }); res.writeHead(r.status, { "content-type": "application/json" }); res.end(await r.text()); }
  catch (e) { res.writeHead(502); res.end(JSON.stringify({ error: String(e) })); }
}).listen(Number(port), "127.0.0.1");
