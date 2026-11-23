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
export declare const LOCAL = "local";
export declare const isLocal: (c: Pick<Card, "assignee">) => boolean;
export interface HybridPick {
    key: string;
    title: string;
    assignee: string;
    reasons: string[];
}
/** Suggest who should work each open card. `external` is the name of the frontier worker (default "claude"). */
export declare function planHybrid(cards: readonly Card[], external?: string): HybridPick[];
/** One line per worker: how many cards each has, so the split is easy to read. */
export declare function hybridSummary(picks: readonly HybridPick[]): string;
