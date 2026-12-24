import type { ConfigStore } from "../config.js";
import { type Settings } from "./workspace.js";
export declare const DRAFT_FILE = "guide-workspace.draft.json";
export interface Draft {
    status: "running" | "ready" | "failed";
    started: string;
    finished?: string;
    agent?: string;
    error?: string;
    log: string[];
    settings?: Settings;
    reasons?: {
        split?: string;
        kinds?: string;
        variables?: string;
        sizing?: string;
        model?: string;
        leaveOut?: string;
        sections: Record<string, string>;
    };
    checks?: string[];
    raw?: any;
}
export declare function readDraft(dir: string): Draft | null;
/** Minutes one agent may take before the draft moves on to the next agent. */
export declare const AGENT_MINUTES: number;
export declare function outline(s: Settings): {
    text: string;
    count: number;
};
export declare function startDraft(cfg: ConfigStore, dir: string, s: Settings, agents?: string[]): Draft;
/** Rerun the checks on a saved draft's raw answer against the current settings (after the guide or the checks change). */
export declare function recheck(dir: string, s: Settings): Draft;
/** Turn the agent's JSON into settings, and check everything a reviewer should not have to. */
export declare function apply(base: Settings, j: any, nChapters: number, text: string): {
    settings: Settings;
    reasons: NonNullable<Draft["reasons"]>;
    checks: string[];
};
