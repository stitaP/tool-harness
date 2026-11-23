/**
 * Hybrid mode: split a board between the local model and an external (frontier) worker, so the expensive model only
 * spends tokens on the cards a small model cannot finish.
 *
 * A card with no assignee, or assignee "local", is worked by this board's dispatcher (`kanban run`, the workers).
 * Any other assignee ("claude", a person's name) is external: the dispatcher skips it, and that worker does the card
 * and closes it with `kanban done KEY` (the same checks run).
 *
 * `planHybrid` suggests the split from what each card says. A small model does well on a card that is one self-contained
 * module with its own test command and few files; it does badly on integration, security, UI, infrastructure and
 * end-to-end work, on cards with no test to aim at, and on cards that already failed the same way twice.
 */
import type { Card } from "./board.js";

export const LOCAL = "local";
export const isLocal = (c: Pick<Card, "assignee">): boolean => !c.assignee || c.assignee === LOCAL;

/** Words that mark work a small local model usually cannot finish alone. */
const HARD: [RegExp, string][] = [
  [/\b(auth|login|log in|password|session|token|registration|register|permission|security|encrypt)/i, "security / accounts"],
  [/\b(ui|screen|page|dashboard|frontend|front end|mobile|app shell|pwa|layout|css)\b/i, "user interface"],
  [/\b(integrat|wire|bridge|end[- ]to[- ]end|e2e|webhook|api client)/i, "integration across systems"],
  [/\b(docker|compose|deploy|kubernetes|infra|server set ?up|migration)/i, "infrastructure"],
  [/\b(payment|upi|refund|money|gateway)/i, "money"],
  [/\b(refactor|architecture|design the|redesign)/i, "design"],
];

export interface HybridPick { key: string; title: string; assignee: string; reasons: string[] }

/** Suggest who should work each open card. `external` is the name of the frontier worker (default "claude"). */
export function planHybrid(cards: readonly Card[], external = "claude"): HybridPick[] {
  const out: HybridPick[] = [];
  for (const c of cards) {
    if (c.type === "epic" || c.status === "done" || c.status === "running") continue;
    const text = `${c.title}\n${c.body ?? ""}\n${(c.acceptance ?? []).join("\n")}`;
    const reasons: string[] = [];
    for (const [re, why] of HARD) if (re.test(text)) reasons.push(why);
    if (!c.test_cmd) reasons.push("no test command to aim at");
    if ((c.files?.length ?? 0) > 4) reasons.push(`${c.files!.length} files`);
    if ((c.same_failures ?? 0) >= 2) reasons.push("failed the same way twice");
    if ((c.attempts ?? 0) >= 3) reasons.push(`${c.attempts} attempts already`);
    out.push({ key: c.key ?? c.id, title: c.title, assignee: reasons.length ? external : LOCAL, reasons });
  }
  return out;
}

/** One line per worker: how many cards each has, so the split is easy to read. */
export function hybridSummary(picks: readonly HybridPick[]): string {
  const by = new Map<string, HybridPick[]>();
  for (const p of picks) by.set(p.assignee, [...(by.get(p.assignee) ?? []), p]);
  return [...by.entries()].map(([who, ps]) => `${who === LOCAL ? "local model" : who}: ${ps.length} card(s)\n${ps.map((p) => `  ${p.key} ${p.title}${p.reasons.length ? `  — ${p.reasons.join(", ")}` : ""}`).join("\n")}`).join("\n");
}
