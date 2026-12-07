/**
 * Card notebook: one notes file per card (.stitap/notes/<KEY>.md) that the worker writes during a short discovery step
 * and keeps up to date. The harness shows it in the prompt of every attempt and puts it back after a context summary,
 * so what the model learned from reading files survives restarts and compression.
 * Why: small models on 32k windows lost every file they had read at each compression and read the same files again
 * (DineFlow US0462: lib.mjs read 201 times in one card).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const notesRel = (key: string): string => join(".stitap", "notes", `${key}.md`);

/** The notebook's text, cut to `max` characters (the end is kept: DONE lines grow at the bottom), or "" when none. */
export function readNotes(cwd: string, key: string, max = 4000): string {
  const p = join(cwd, notesRel(key));
  if (!existsSync(p)) return "";
  const t = readFileSync(p, "utf8").trim();
  return t.length > max ? `${t.slice(0, Math.floor(max * 0.6))}\n…\n${t.slice(-Math.floor(max * 0.4))}` : t;
}

/** The prompt block for a card: its notes when they exist, else the discovery instructions. */
export function notebookBlock(cwd: string, key: string): string {
  const rel = notesRel(key);
  const notes = readNotes(cwd, key);
  if (notes) return [`YOUR CARD NOTEBOOK (${rel}) — what you found on earlier work on this card. Trust it instead of re-reading those files; keep DONE up to date after each step:`, notes].join("\n");
  return [
    `YOUR CARD NOTEBOOK: start with a short DISCOVERY step before writing code. Read each file this card names once (only the parts you need) and write ${rel} with:`,
    "- FACTS: the exact names you will use, copied, not paraphrased: element ids, function and method signatures, routes, commands, file paths, test command.",
    "- MISMATCHES: anything in the card that the code does not match. Trust the code, and comment on the card.",
    "- PLAN: small steps, one file each, each with how you will check it.",
    "- DONE: one line per finished step (add it as you go).",
    `Keep it under 80 lines. After a context summary, read ${rel} instead of the source files again.`,
  ].join("\n");
}
