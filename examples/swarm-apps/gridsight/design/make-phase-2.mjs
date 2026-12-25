// Writes design/phase-2.md from design/phase-2-stories.mjs and, with --board, puts the stories on a draft board
// "gridsight-phase2" (status backlog: nothing runs until the owner approves the board).
//   node design/make-phase-2.mjs            → only the markdown
//   node design/make-phase-2.mjs --board    → markdown + board cards (once; refuses if the board exists)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { STORIES, BOARD, cardBody } from './phase-2-stories.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const project = dirname(here);
const LANES = { A: 'Sign-in and the look', B: 'Excel-like ribbon', C: 'Analysis, ML and 3D', D: 'Agents, models and tool harnesses', E: 'Docs, end-to-end tests and videos' };
const testCmd = (s) => `node --test --test-timeout=180000 ${s.test}`;

const md = [
  '# GridSight Phase 2',
  '',
  'Phase 1 built the engine: grid, formulas, dashboards, 3D tiles, analysis and ML in `src/ml`. Most of it is hard to find in the UI, and agents cannot use it at all. Phase 2 makes GridSight usable by two kinds of customer:',
  '',
  '- **UI users**: an Excel-like ribbon that lists every command, working sign-up, ML wizards, Quick check for pasted data, an Analyze view that always shows results, a polished look on a modern component kit, a user guide and videos.',
  '- **Agents and tool harnesses**: access tokens, a REST Agent API with OpenAPI, an MCP server, a harness skill, a setup guide for any model/CLI/harness, and a harness tutorial whose every step is replayed by a test.',
  '',
  'Both journeys are proven end to end (P2-18 for the UI on desktop and phone, P2-19 for an agent through MCP and REST).',
  '',
  '## What the audit found (2026-12-08)',
  '',
  '- Sign-up is broken: "Create one" calls `remove()`, which deletes the dialog container, so the sign-up form never renders and the screen goes blank. Sign-in silently creates an account when the password is wrong (it registers on any 401).',
  '- There is no menu or ribbon: formatting, charts, Analyze and ML exist but are not listed anywhere a user would look. The ML functions (forecast, regression, k-means, trees, forest, logistic, k-NN, naive Bayes) have no UI except typing `=ML.…`.',
  '- Nothing reacts to pasted data; there is no "quick check" and no chart or ML suggestion.',
  '- No way for an agent to authenticate except a browser cookie; no agent API, no MCP server, no docs for UI users or agent users.',
  '- Three suite tests already fail at HEAD (precache manifest, test report, E8-G1 structure).',
  '',
  '## UI kit',
  '',
  'Web Awesome / Shoelace web components with Lucide icons, vendored into `public/vendor/` (no CDN, no build step, works offline). The owner approves and places the files before the swarm starts; agents never download anything.',
  '',
  '## Lanes and dependencies',
  '',
  'Lanes run in parallel; arrows are real dependencies, not a chain.',
  '',
  '```mermaid',
  'flowchart LR',
  ...STORIES.map((s) => `  ${s.id.replace('-', '')}["${s.id} ${s.title.replace(/"/g, "'").slice(0, 48)}"]`),
  ...STORIES.flatMap((s) => s.deps.map((d) => `  ${d.replace('-', '')} --> ${s.id.replace('-', '')}`)),
  '```',
  '',
  ...Object.entries(LANES).flatMap(([lane, name]) => [
    `## Lane ${lane}: ${name}`,
    '',
    ...STORIES.filter((s) => s.lane === lane).flatMap((s) => [
      `### ${s.id} ${s.title}`,
      '',
      `Depends on: ${s.deps.length ? s.deps.join(', ') : 'nothing'} · Test: \`${testCmd(s)}\``,
      '',
      '```text',
      cardBody(s),
      '```',
      '',
    ]),
  ]),
].join('\n');
writeFileSync(join(here, 'phase-2.md'), md);
console.log(`wrote design/phase-2.md (${STORIES.length} stories)`);

if (process.argv.includes('--board')) {
  const { Runtime } = await import('/Users/prasu/Documents/GitHub/tool-harness/agent/dist/runtime/runtime.js');
  const rt = await Runtime.create({ profile: 'swarm', cwd: project });
  const K = rt.kanban;
  if (K.boards.get(BOARD.name)) throw new Error(`board ${BOARD.name} already exists`);
  const b = K.boards.create(BOARD.name, BOARD.description, project);
  K.boards.setDraft(b.id, { draft: true, design: 'design/phase-2.md', project });
  const epic = K.create({ title: 'GridSight Phase 2: usable by people and by agents', type: 'epic', board: b.id, cwd: project, status: 'backlog', body: 'See design/phase-2.md.' });
  const ids = {};
  STORIES.forEach((s, i) => {
    const c = K.create({
      title: `${s.id} ${s.title}`, type: 'story', board: b.id, parent: epic.id, cwd: project, status: 'backlog',
      body: cardBody(s), priority: 3000 - i * 10, depends_on: s.deps.map((d) => ids[d]), section: `Lane ${s.lane}: ${LANES[s.lane]}`,
      test_cmd: testCmd(s), files: s.files.filter((f) => !f.includes('*')), kind: 'story', writes_tests: true,
      test_timeout_s: s.browser ? 600 : 300, test_cases: s.cases, acceptance: s.cases,
    });
    ids[s.id] = c.id;
    console.log(`${c.key}  ${s.id}  deps ${s.deps.join(',') || '-'}`);
  });
  console.log(`board ${b.id} "${b.name}" (draft, ${STORIES.length} stories in backlog)`);
  process.exit(0);
}
