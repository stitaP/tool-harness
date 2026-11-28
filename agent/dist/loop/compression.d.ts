/**
 * Context compression: when the conversation approaches the model's context
 * window, summarize the middle with the auxiliary model and keep the tail
 * verbatim. Originals are archived (still searchable), never deleted.
 */
import type { Msg } from "../state/db.js";
import type { Runtime } from "../runtime/runtime.js";
export declare function estimateMessages(msgs: Msg[]): number;
/**
 * Facts re-attached after every compaction, straight from state (like Claude Code re-attaching todos and recent files):
 * the plan, the standing goal, files touched and the working directory survive however lossy the summary is.
 */
export declare function stateBlock(rt: Runtime, sessionId: string, middle: Msg[]): string;
export declare function pinnedTask(middle: Msg[], window: number): string | undefined;
/**
 * A work log of the compressed middle, built by the harness itself (no model call): each tool call on one line with how it
 * went, plus the model's last notes. On a slow local model a model-written summary costs a full read of the old
 * conversation and minutes of writing every time; for a task that is pinned verbatim (a kanban card, with its facts and
 * checks) the files on disk and this log carry what matters, and the model can re-read a file it needs.
 */
export declare function workLog(middle: Msg[], maxLines?: number): string;
export declare function compressSession(rt: Runtime, sessionId: string, opts?: {
    signal?: AbortSignal;
    reason?: string;
    focus?: string;
}): Promise<{
    ok: boolean;
    before: number;
    after: number;
    note: string;
}>;
