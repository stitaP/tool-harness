/**
 * Board memory, a lightweight take on MIRIX's typed memories for slow local models: everything is written by the harness
 * from board events (no model calls) and read back under fixed budgets into the shared start of every card's prompt.
 *
 *  - procedural: lessons — the kinds of failure earlier cards hit before they passed, with the fix that worked
 *  - episodic:   one line per finished card (attempts, files, commit)
 *  - vault:      sensitive values the owner marked as placeholders, with the rule that they must not be published,
 *                plus a guard that fails a card whose public-facing files print such a value
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export interface Lesson { id: string; text: string; cards: string[]; count: number; last: number }
export interface Episode { key: string; title: string; attempts: number; files: string[]; commit?: string; at: number }
export interface BoardMemory { lessons: Lesson[]; episodes: Episode[] }
export interface VaultEntry { name: string; value: string; note: string }

/** Fixed retrieval budgets: what goes into a prompt never grows with the board's history. */
export const BUDGET = { lessons: 6, episodes: 5, vault: 10, lineChars: 220 };

/** Failure patterns and the lesson each teaches (the fix that made later attempts pass). */
const LESSON_RULES: { id: string; rx: RegExp; text: (m: RegExpMatchArray) => string }[] = [
  { id: "commit", rx: /no commit message starts with|not committed \(new or modified\)/, text: () => "Commit as soon as the check passes: `git add <the card's files> && git commit -m \"<KEY>: …\"`. Cards were failed for uncommitted work although the check passed." },
  { id: "missing-command", rx: /command not found:? ?([\w.-]+)?|: ([\w.-]+): command not found/, text: (m) => {
    const cmd = m[1] || m[2] || "";
    return /^(python|pip)$/.test(cmd) ? "`python` and `pip` work (the harness maps them to python3 / pip3); a check that said \"command not found: python\" passes now."
      : `A check command was missing${cmd ? ` (${cmd})` : ""}: install it into the project with \`npm install --save-dev <package>\`; project tools then work in checks by name.`;
  } },
  { id: "test-path", rx: /file or directory not found: ?(\S+)?|no tests ran/, text: () => "Put tests exactly where the card's check runs them (e.g. `pytest legal` needs legal/test_*.py); tests in tests/ are not run by such a check." },
  { id: "files-missing", rx: /missing files?:/, text: () => "Write every file the card lists, even a short first version; the board fails a card while any listed file is missing." },
  { id: "placeholder-file", rx: /only a placeholder/, text: () => "Files need real content: empty or comment-only files count as not built." },
  { id: "hollow", rx: /HOLLOW CHECK/, text: () => "A check must be able to fail: read the file and test its content, or run the code. A function that just returns True is refused." },
  { id: "time", rx: /time budget for this attempt/, text: () => "Attempts stop after the time budget: write the files early, then improve them." },
  { id: "loop", rx: /repeating itself|over and over|refusals in a row/, text: () => "If a step gives the same result twice, stop looking and write: the next read will not show anything new." },
];

/** The lessons a finished card's failure comments teach (one per kind of failure). */
export function lessonsFrom(comments: { by?: string; text?: string }[]): { id: string; text: string }[] {
  const out = new Map<string, string>();
  for (const c of comments) {
    if (c.by !== "system" && c.by !== "worker") continue;
    for (const r of LESSON_RULES) {
      const m = (c.text ?? "").match(r.rx);
      if (m && !out.has(r.id)) out.set(r.id, r.text(m));
    }
  }
  return [...out].map(([id, text]) => ({ id, text }));
}

/** Add a finished card to the memory: its lessons (counted across cards) and its one-line episode. */
export function remember(mem: BoardMemory, card: { key?: string; title: string; attempts?: number; files?: string[]; commits?: { hash: string; message: string }[]; comments: { by?: string; text?: string }[] }, now = Date.now()): BoardMemory {
  const key = card.key ?? "?";
  const lessons = [...mem.lessons];
  for (const l of lessonsFrom(card.comments)) {
    const i = lessons.findIndex((x) => x.id === l.id);
    if (i < 0) lessons.push({ id: l.id, text: l.text, cards: [key], count: 1, last: now });
    else if (!lessons[i].cards.includes(key)) lessons[i] = { ...lessons[i], text: l.text, cards: [...lessons[i].cards, key].slice(-8), count: lessons[i].count + 1, last: now };
  }
  const episodes = [...mem.episodes.filter((e) => e.key !== key),
    { key, title: card.title, attempts: card.attempts ?? 1, files: (card.files ?? []).slice(0, 4), commit: card.commits?.[card.commits.length - 1]?.hash?.slice(0, 7), at: now }].slice(-50);
  return { lessons, episodes };
}

/**
 * Sensitive values the owner marked as placeholders ("GSTIN: 37AAB… — placeholder", "… not yet confirmed"): `Label: value`
 * lines whose text says placeholder, fictional, pending or not yet confirmed.
 */
export function vaultFromSpec(spec: string): VaultEntry[] {
  const out: VaultEntry[] = [];
  for (const line of spec.split("\n")) {
    const m = /^\s*[-*]?\s*([A-Za-z][\w /&().-]{1,60}?)\s*:\s*([A-Z0-9][A-Z0-9-]{5,30})\b(.*)$/.exec(line);
    if (!m || !/placeholder|fictional|pending|not yet confirmed|until confirmed/i.test(m[3] + line)) continue;
    if (!/\d/.test(m[2])) continue;   // a value with no digit is a word, not a registration number
    out.push({ name: m[1].trim(), value: m[2], note: (m[3].match(/\(([^)]*)\)/)?.[1] ?? "placeholder").slice(0, 120) });
  }
  return out.slice(0, BUDGET.vault);
}

/** Files that face customers or the public: pages, templates, labels, invoices, the site. */
// Markdown counts only inside those folders (docs and internal specs are not published); markup files count anywhere
const PUBLIC = /(^|\/)(templates?|public|site|pages?|labels?|invoices?|www|static|content)\/|\.(html?|tsx|jsx|vue|svelte|liquid|hbs|ejs)$/i;

/** Public-facing files among `files` that print a vault value (a placeholder that must show "Pending" instead). */
export function vaultLeaks(cwd: string, files: string[], vault: VaultEntry[]): { file: string; name: string }[] {
  const out: { file: string; name: string }[] = [];
  if (!vault.length) return out;
  for (const f of files) {
    if (!PUBLIC.test(f) || /(^|\/)(tests?|__tests__)\/|test_|\.test\./.test(f)) continue;
    const p = resolve(cwd, f);
    let src = ""; try { if (statSync(p).isFile()) src = readFileSync(p, "utf8"); } catch { continue; }
    for (const v of vault) if (src.includes(v.value)) out.push({ file: f, name: v.name });
  }
  return out;
}

const cut = (s: string) => (s.length > BUDGET.lineChars ? `${s.slice(0, BUDGET.lineChars)}…` : s);

/** The memory block for the shared start of the prompt, within the fixed budgets. "" when there is nothing yet. */
export function memoryBlock(mem: BoardMemory, vault: VaultEntry[]): string {
  const parts: string[] = [];
  if (vault.length) parts.push(`KNOWLEDGE VAULT (owner-marked placeholders — use them only in test data and drafts; on any public page, label or invoice show "Pending", never the value; a card whose public files print one is refused):\n${vault.slice(0, BUDGET.vault).map((v) => cut(`- ${v.name}: ${v.value} (${v.note})`)).join("\n")}`);
  const lessons = [...mem.lessons].sort((a, b) => b.count - a.count || b.last - a.last).slice(0, BUDGET.lessons);
  if (lessons.length) parts.push(`LESSONS FROM EARLIER CARDS (what made them fail before they passed):\n${lessons.map((l) => cut(`- ${l.text} [seen on ${l.cards.slice(-3).join(", ")}]`)).join("\n")}`);
  const eps = mem.episodes.slice(-BUDGET.episodes);
  if (eps.length) parts.push(`RECENTLY FINISHED CARDS:\n${eps.map((e) => cut(`- ${e.key} ${e.title}: ${e.attempts} attempt(s)${e.files.length ? `, ${e.files.join(", ")}` : ""}${e.commit ? `, commit ${e.commit}` : ""}`)).join("\n")}`);
  return parts.join("\n\n");
}

/** Read the spec once for the vault (empty when there is none). */
export function readVault(cwd: string, specRel?: string): VaultEntry[] {
  if (!specRel) return [];
  const p = join(cwd, specRel);
  try { return existsSync(p) ? vaultFromSpec(readFileSync(p, "utf8")) : []; } catch { return []; }
}
