// Swarm writes troubleshooting scenarios per configuration parameter (name hidden). usage: SHARD=k/K node gen_scenarios.mjs <out.jsonl> [perParam=6]
import fs from "node:fs";
const H = "/Users/prasu/Documents/GitHub/tool-harness/agent/dist/";
const { ConfigStore, resolveHome } = await import(H + "config.js");
const { buildAgents, runTasks, parseJson } = await import(H + "dataset/qa.js");
const [out, perArg] = process.argv.slice(2); const PER = Number(perArg || 6);
const reg = JSON.parse(fs.readFileSync("data/training/admin_guide/config_params/registry.json", "utf8")).params;
const [SH, SK] = (process.env.SHARD || "0/1").split("/").map(Number);
const dir = "data/training/admin_guide/config_qa_v6";
fs.mkdirSync(dir, { recursive: true });
const done = new Set(fs.readdirSync(dir).filter(f => /^scenarios.*\.jsonl$/.test(f)).flatMap(f => fs.readFileSync(dir + "/" + f, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l).name)));
const todo = reg.filter((p, i) => !done.has(p.name) && i % SK === SH);
const cfg = new ConfigStore(resolveHome("swarm"));
const agents = buildAgents(cfg, ["nemotron", "kimi", "step", "glm", "minimax"], s => console.log(s));
const tasks = [];
for (let i = 0; i < todo.length; i += 4) {
  const batch = todo.slice(i, i + 4);
  tasks.push({ key: `scn_${i}`, kind: "scn", allowed: agents.map((_, j) => agents[(i / 4 + j) % agents.length].name), run: async a => {
    const system = `You write realistic troubleshooting scenarios for administrators of the AS analytics server. For each configuration parameter below write ${PER} DIFFERENT scenarios whose real cause or fix is that parameter. Each scenario is 2 to 4 complete, grammatical English sentences: first describe concrete symptoms the administrator observes (slow queries, errors or warnings in logs, memory growth, failed exports, login or connection failures, stale data, cluster problems and so on), then end with a question that asks which configuration parameter they should look at, what its default value is, and whether AS must be restarted after changing it. Vary the setting, the symptoms and the wording. NEVER write the parameter name or any CamelCase identifier. Reply with JSON only: {"results":[{"i":0,"scenarios":["...","..."]}]}`;
    const user = batch.map((p, k) => `#${k}\nDESCRIPTION: ${p.description}\nFEATURE: ${p.feature}\nCATEGORY: ${p.category}`).join("\n\n");
    const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.95, maxTokens: a.maxOut });
    const res = parseJson(r.content ?? "")?.results ?? []; if (!res.length) throw new Error("no scenarios parsed");
    for (const g of res) { const p = batch[Number(g.i)]; if (p && Array.isArray(g.scenarios)) {
      const qs = g.scenarios.map(s => String(s).replace(/\s+/g, " ").trim()).filter(q => q.split(" ").length >= 25 && /^[A-Z]/.test(q) && /[?.]$/.test(q) && /restart/i.test(q) && /default/i.test(q) && !q.toLowerCase().includes(p.name.toLowerCase()) && !/[a-z][A-Z][a-z]+[A-Z]/.test(q)).slice(0, PER);
      if (qs.length >= 4) fs.appendFileSync(out, JSON.stringify({ name: p.name, scenarios: qs }) + "\n"); } }
  } });
}
console.log(`${todo.length} parameters to do`);
await runTasks(agents, tasks, 2, s => console.log(s));
