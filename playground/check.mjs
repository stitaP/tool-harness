// Every prepared answer passes its own test, and every first try with a mistake fails it. Run: node playground/check.mjs
import { spawnSync } from "node:child_process"; import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { dirname, join } from "node:path";
let bad = 0;
for (const j of ["tip", "habits"]) {
  const job = (await import(`./jobs/${j}/job.mjs`)).default, dir = mkdtempSync(join(tmpdir(), "play-")), put = (f, s) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), s); };
  const run = (c) => spawnSync(process.execPath, ["--test", `tests/${c.id}.test.mjs`], { cwd: dir, encoding: "utf8" });
  for (const c of job.cards) {
    put(`tests/${c.id}.test.mjs`, c.test);
    if (c.stumble) { put(c.file, c.stumble); if (run(c).status === 0) { bad++; console.log(`✖ ${j}/${c.id}: the wrong first try passes`); } }
    for (const [f, s] of Object.entries({ [c.file]: c.answer, ...(c.answers ?? {}) })) put(f, s);
    const r = run(c); if (r.status) { bad++; console.log(`✖ ${j}/${c.id}\n${r.stdout.slice(0, 1500)}`); } else console.log(`✔ ${j}/${c.id}`);
  }
}
process.exit(bad ? 1 : 0);
