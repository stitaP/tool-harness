// Word each v3 eval item as one natural question using the swarm. usage: node gen_eval_v3_questions.mjs
import fs from "node:fs";
const H = "/Users/prasu/Documents/GitHub/tool-harness/agent/dist/";
const { ConfigStore, resolveHome } = await import(H + "config.js");
const { buildAgents, runTasks, parseJson } = await import(H + "dataset/qa.js");
const items = JSON.parse(fs.readFileSync("data/training/admin_guide/config_qa_v3/items.json", "utf8"));
const out = "data/training/admin_guide/config_qa_v3/questions.jsonl";
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l).id) : []);
const todo = items.filter(i => !done.has(i.id));
const cfg = new ConfigStore(resolveHome("swarm"));
const agents = buildAgents(cfg, ["nemotron", "kimi", "step", "glm", "minimax"], s => console.log(s));
const tasks = [];
for (let i = 0; i < todo.length; i += 8) {
  const batch = todo.slice(i, i + 8);
  tasks.push({ key: `q_${i}`, kind: "q", allowed: agents.map((_, j) => agents[(i / 8 + j) % agents.length].name), run: async a => {
    const system = `You are an administrator of the AS analytics server writing ONE natural question per item. Vary the style (casual, formal, short, long, with context). If the item says to ask about a named parameter, include its exact name. For symptom items NEVER write the parameter name or any CamelCase identifier: describe the problem, goal or scenario that the parameter DESCRIPTION would solve. Do not answer the question. Reply with JSON only: {"results":[{"i":0,"question":"..."}]}`;
    const user = batch.map((p, k) => `#${k}\nPARAMETER: ${p.kind === "symptom" ? "(hidden)" : p.unit}\nASK: ${p.ask}\nDESCRIPTION: ${p.desc}\nFEATURE: ${p.feature}`).join("\n\n");
    const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.9, maxTokens: a.maxOut });
    const res = parseJson(r.content ?? "")?.results ?? []; if (!res.length) throw new Error("no questions parsed");
    for (const g of res) { const p = batch[Number(g.i)]; const q = String(g.question ?? "").trim(); if (!p || q.length < 15) continue;
      if (p.kind === "symptom" ? (q.toLowerCase().includes(p.unit.toLowerCase()) || /[a-z][A-Z][a-z]+[A-Z]/.test(q)) : !q.toLowerCase().includes(p.unit.toLowerCase())) continue;
      fs.appendFileSync(out, JSON.stringify({ id: p.id, question: q }) + "\n"); }
  } });
}
console.log(`${todo.length} items`);
await runTasks(agents, tasks, 2, s => console.log(s));
