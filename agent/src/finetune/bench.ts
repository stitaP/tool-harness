/**
 * Speed of a served model: how fast it READS a prompt (prefill) and how fast it WRITES (generation), measured on real prompts
 * from the dataset, with the server's own timings. Each request starts with a random nonce so the server's prompt cache can
 * never make reading look faster than it is.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface SpeedCase { name: string; what: string; runs: number; promptTokens: number; completionTokens: number; prefillTps: number | null; decodeTps: number | null; wallS: number; totalTps: number }
export interface SpeedResult { when: string; endpoint: string; model: string; adapter?: string; note?: string; cases: SpeedCase[]; summary: { prefillTps: number; decodeTps: number; prefillLongTps: number; totalClosedBookTps: number; totalGroundedTps: number } }

type Msg = { role: string; content: string };
const readJsonl = (p: string): any[] => existsSync(p) ? readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
const median = (xs: number[]) => { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
const nonce = () => Math.random().toString(16).slice(2, 10);
const withNonce = (m: Msg[]): Msg[] => m.map((x, i) => (i === 0 ? { ...x, content: `[${nonce()}]\n${x.content}` } : x));

async function call(endpoint: string, model: string, messages: Msg[], maxTokens: number): Promise<{ wall: number; usage: any; timings: any; engagement?: any }> {
  const t0 = Date.now();
  const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(600_000),
    body: JSON.stringify({ model, messages: withNonce(messages), temperature: 0, max_tokens: maxTokens, chat_template_kwargs: { enable_thinking: false } }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const j: any = await r.json();
  return { wall: (Date.now() - t0) / 1000, usage: j.usage ?? {}, timings: j.timings ?? {}, engagement: j.rie_engagement };
}

export async function runBench(o: { endpoint: string; model: string; dataDir: string; runs?: number; only?: string[]; log?: (s: string) => void; note?: string }): Promise<SpeedResult> {
  const log = o.log ?? ((s: string) => console.log(s)), runs = o.runs ?? 3;
  const closed = readJsonl(join(o.dataDir, "sft_valid.jsonl")), grounded = readJsonl(join(o.dataDir, "sft_valid_grounded.jsonl"));
  if (!closed.length) throw new Error(`no sft_valid.jsonl in ${o.dataDir}`);
  const q = (r: any): Msg[] => r.messages.filter((m: Msg) => m.role !== "assistant");
  const closedP = closed.slice(0, 12).map(q);
  // grounded prompts: from the dataset when it has them, otherwise built from the closed-book rows' text
  const groundedP = grounded.length ? grounded.slice(0, 12).map(q) : closedP.map((m, i) => [m[0], { role: "user", content: closed.slice(i, i + 6).map((r) => r.messages.at(-1).content).join("\n\n") + "\n\n" + m.at(-1)!.content }]);
  const long = (i: number): Msg[] => { const g = [groundedP[i % groundedP.length], groundedP[(i + 1) % groundedP.length], groundedP[(i + 2) % groundedP.length]]; return [g[0][0], { role: "user", content: g.map((x) => x.at(-1)!.content).join("\n\n") }]; };
  const decodePrompt: Msg[] = [{ role: "user", content: "Explain in detail, step by step, how to design a schema, create dimensions and hierarchies, and build a model in AnalyticServer. Be thorough and write at least 400 words." }];

  const defs: { name: string; what: string; make: (i: number) => Msg[]; max: number }[] = [
    { name: "read-short", what: "reading a short question (closed-book prompt)", make: (i) => closedP[i % closedP.length], max: 1 },
    { name: "read-excerpt", what: "reading a question with guide excerpts (grounded prompt)", make: (i) => groundedP[i % groundedP.length], max: 1 },
    { name: "read-long", what: "reading three sets of excerpts in one prompt", make: long, max: 1 },
    { name: "write", what: "generating a long answer", make: () => decodePrompt, max: 220 },
    { name: "qa-closed-book", what: "a real question, end to end", make: (i) => closedP[i % closedP.length], max: 400 },
    { name: "qa-with-excerpt", what: "a real question with excerpts, end to end", make: (i) => groundedP[i % groundedP.length], max: 400 },
  ];
  const picked = o.only?.length ? defs.filter((d) => o.only!.includes(d.name)) : defs;
  await call(o.endpoint, o.model, closedP[0], 4); // warm-up (model pages in, kernels compile)
  const cases: SpeedCase[] = []; let adapter: string | undefined;
  for (const d of picked) {
    const pf: number[] = [], dc: number[] = [], wall: number[] = [], pt: number[] = [], ct: number[] = [], tot: number[] = [];
    for (let i = 0; i < runs; i++) {
      const r = await call(o.endpoint, o.model, d.make(i), d.max);
      adapter ??= r.engagement ? `${r.engagement.mode}, rank ${r.engagement.rank}, ${r.engagement.adapted_layer_count} layers (${r.engagement.layer_range})` : undefined;
      const p = Number(r.usage.prompt_tokens ?? 0), c = Number(r.usage.completion_tokens ?? 0);
      if (r.timings.prompt_per_second && r.timings.prompt_n > 8) pf.push(Number(r.timings.prompt_per_second));
      if (r.timings.predicted_per_second && r.timings.predicted_n > 8) dc.push(Number(r.timings.predicted_per_second));
      wall.push(r.wall); pt.push(p); ct.push(c); tot.push((p + c) / r.wall);
    }
    const c: SpeedCase = { name: d.name, what: d.what, runs, promptTokens: Math.round(median(pt)), completionTokens: Math.round(median(ct)), prefillTps: pf.length ? round(median(pf)) : null, decodeTps: dc.length ? round(median(dc)) : null, wallS: round(median(wall)), totalTps: round(median(tot)) };
    cases.push(c);
    log(`  ${d.name.padEnd(16)} prompt ${String(c.promptTokens).padStart(5)} tok  out ${String(c.completionTokens).padStart(4)} tok  read ${c.prefillTps ?? "-"} tok/s  write ${c.decodeTps ?? "-"} tok/s  total ${c.totalTps} tok/s  (${c.wallS} s)`);
  }
  const by = (n: string): SpeedCase => cases.find((c) => c.name === n) ?? { name: n, what: n, runs: 0, promptTokens: 0, completionTokens: 0, prefillTps: null, decodeTps: null, wallS: 0, totalTps: 0 };
  const res: SpeedResult = { when: new Date().toISOString(), endpoint: o.endpoint, model: o.model, adapter, note: o.note, cases,
    summary: { prefillTps: by("read-excerpt").prefillTps ?? 0, prefillLongTps: by("read-long").prefillTps ?? 0, decodeTps: by("write").decodeTps ?? 0, totalClosedBookTps: by("qa-closed-book").totalTps, totalGroundedTps: by("qa-with-excerpt").totalTps } };
  return res;
}
const round = (x: number) => Math.round(x * 10) / 10;

export function speedMarkdown(r: SpeedResult): string {
  return [`# Speed: ${r.model}`, ``, `${r.when} · ${r.endpoint}${r.adapter ? ` · adapter: ${r.adapter}` : ""}${r.note ? `\n\n${r.note}` : ""}`, ``,
    `| test | prompt tokens | answer tokens | reading tok/s | writing tok/s | total tok/s | seconds |`, `|---|---|---|---|---|---|---|`,
    ...r.cases.map((c) => `| ${c.what} | ${c.promptTokens} | ${c.completionTokens} | ${c.prefillTps ?? "-"} | ${c.decodeTps ?? "-"} | ${c.totalTps} | ${c.wallS} |`), ``,
    `Median of ${r.cases[0]?.runs} runs. Reading and writing speed are the server's own timings; total = (prompt + answer tokens) / wall time.`].join("\n") + "\n";
}
export function saveSpeed(dir: string, r: SpeedResult) { writeFileSync(join(dir, "speed.json"), JSON.stringify(r, null, 1)); writeFileSync(join(dir, "SPEED.md"), speedMarkdown(r)); }
