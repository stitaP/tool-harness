/**
 * Varied-question test: every evaluation question is rewritten into slightly different wordings (same fact, same reference answer)
 * so a score cannot come from remembering the exact training sentence.
 *   varied-gen   : <data>/sft_valid.jsonl + sft_train.jsonl + <run>/evalset.json  →  <run>/varied_evalset.json
 *   varied-score : ask the served model every variant, grade with the swarm judges, write <run>/varied_eval.json
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ConfigStore } from "../config.js";
import { buildAgents, runTasks, type Task } from "../dataset/qa.js";
import { reword } from "../dataset/questions.js";
import { keyFacts, recallOf, looping, summarize, PASS_SCORE, type EvalItem } from "./analyze.js";
import { judge, httpJson, stripThink } from "./loop.js";

export interface VariedQ { id: string; base: string; kind: "valid" | "probe"; variant: number; unit: string; page: number; topic: string; question: string; original: string; reference: string }

const rows = (p: string): any[] => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

export async function genVaried(cfg: ConfigStore, o: { dataDir: string; runDir: string; perQuestion: number; agents?: string[]; log: (s: string) => void }): Promise<number> {
  const evalset: { id: string; kind: "valid" | "probe"; topic: string; page: number }[] = JSON.parse(readFileSync(join(o.runDir, "evalset.json"), "utf8"));
  const byId = new Map([...rows(join(o.dataDir, "sft_valid.jsonl")), ...rows(join(o.dataDir, "sft_train.jsonl"))].map((r) => [r.id, r]));
  const verified = rows(join(o.dataDir, "qa_verified.jsonl")); const unitOfQ = new Map(verified.map((v) => [v.question, v.unit ?? ""]));
  const base = evalset.map((e) => {
    const r = byId.get(e.id); if (!r) return null;
    const q = r.messages.find((m: any) => m.role === "user").content as string;
    return { e, q, ref: r.messages.find((m: any) => m.role === "assistant").content as string, unit: r.unit ?? unitOfQ.get(q) ?? "" };
  }).filter(Boolean) as { e: (typeof evalset)[0]; q: string; ref: string; unit: string }[];
  const agents = buildAgents(cfg, o.agents, o.log); if (!agents.length) throw new Error("no usable swarm agents");
  const out = new Map<string, string[]>();
  const tasks: Task[] = [];
  for (let i = 0; i < base.length; i += 5) {
    const batch = base.slice(i, i + 5);
    tasks.push({ key: `var_${i}`, kind: "verify", allowed: agents.map((_, j) => agents[(i / 5 + j) % agents.length].name), run: async (a) => {
      const res = await reword(async (system, u) => (await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: u }], temperature: 0.7, maxTokens: a.maxOut })).content ?? "", batch.map((b) => b.q), o.perQuestion, o.log);
      if (!res.length) throw new Error("no variations parsed");
      for (const g of res) { const b = batch[Number(g.i)]; if (b && Array.isArray(g.variants)) out.set(b.e.id, g.variants.map(String).filter((v: string) => v.trim().length > 8 && v.trim() !== b.q.trim())); }
    } });
  }
  await runTasks(agents, tasks, 2, o.log);
  const all: VariedQ[] = [];
  for (const b of base) {
    const vs = [...new Set(out.get(b.e.id) ?? [])].slice(0, o.perQuestion);
    vs.forEach((v, k) => all.push({ id: `${b.e.id}_v${k + 1}`, base: b.e.id, kind: b.e.kind, variant: k + 1, unit: b.unit, page: b.e.page, topic: b.e.topic, question: v.trim(), original: b.q, reference: b.ref }));
  }
  writeFileSync(join(o.runDir, "varied_evalset.json"), JSON.stringify(all, null, 1));
  return all.length;
}

export async function scoreVaried(cfg: ConfigStore, o: { runDir: string; endpoint: string; model: string; maxTokens: number; judges?: string[]; label?: string; log: (s: string) => void }): Promise<any> {
  const set: VariedQ[] = JSON.parse(readFileSync(join(o.runDir, "varied_evalset.json"), "utf8"));
  const judges = buildAgents(cfg, o.judges, o.log); if (!judges.length) throw new Error("no usable swarm judges");
  const items: EvalItem[] = [];
  for (const [n, q] of set.entries()) {
    let text = "", truncated = false;
    try {
      const j = await httpJson(o.endpoint, { model: o.model, messages: [{ role: "user", content: q.question }], temperature: 0, max_tokens: o.maxTokens, chat_template_kwargs: { enable_thinking: false } });
      text = stripThink(j.choices?.[0]?.message?.content ?? ""); truncated = j.choices?.[0]?.finish_reason === "length";
    } catch (e: any) { o.log(`  ask failed: ${String(e.message).slice(0, 100)}`); }
    const recall = recallOf(text, q.reference);
    items.push({ id: q.id, kind: q.kind, question: q.question, reference: q.reference, answer: text, score: recall ?? 0, judged: false, recall, loop: looping(text), truncated, type: "fact", page: q.page, topic: q.topic, unit: q.unit, refChars: q.reference.length, keyFacts: keyFacts(q.reference).length, paraphrases: 0, changed: false });
    if ((n + 1) % 20 === 0) o.log(`  asked ${n + 1}/${set.length}`);
  }
  await judge(judges, items, o.log);
  for (const it of items) if (it.loop) it.score = Math.min(it.score, 30);
  const stats = summarize(items);
  const byUnit = new Map<string, EvalItem[]>();
  for (const it of items) (byUnit.get(it.unit || "?") ?? byUnit.set(it.unit || "?", []).get(it.unit || "?")!).push(it);
  const chapters = [...byUnit].map(([unit, xs]) => ({ unit, n: xs.length, passRate: xs.filter((i) => i.score >= PASS_SCORE).length / xs.length, meanScore: Math.round(xs.reduce((s, i) => s + i.score, 0) / xs.length) })).sort((a, b) => a.passRate - b.passRate);
  const res = { label: o.label ?? "", taken: new Date().toISOString(), endpoint: o.endpoint, stats, chapters, items };
  writeFileSync(join(o.runDir, `varied_eval${o.label ? "_" + o.label : ""}.json`), JSON.stringify(res));
  return res;
}
