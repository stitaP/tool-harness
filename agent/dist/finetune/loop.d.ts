import type { ConfigStore } from "../config.js";
import { type Agent } from "../dataset/qa.js";
import { type EvalItem, type Hyper, type RoundStats } from "./analyze.js";
export interface FtOpts {
    runDir: string;
    model: string;
    doc: string;
    guide: string;
    train: string;
    valid: string;
    verified: string;
    target: number;
    passScore?: number;
    maxRounds: number;
    hyper: Hyper;
    port: number;
    trainer: string;
    rieServer: string;
    threads?: number;
    agents?: string[];
    judges?: string[];
    fromPage?: number;
    evalValid: number;
    evalProbe: number;
    evalMaxTokens: number;
    maxTrain: number;
    augmentPerTopic: number;
    baselineEndpoint?: string;
    log?: (s: string) => void;
    /** sft_valid_grounded.jsonl: the held-out facts with guide excerpts in the prompt (open-book / reading skill) */
    validGrounded?: string;
    evalOpen?: number;
    /** changed_units.json from `dataset update`: sections whose held-out questions are scored separately */
    changedUnits?: string;
    /** which score the target applies to */
    targetOn?: "closed" | "open" | "both";
    /** lessons.json of an earlier run: copied in, so the first round already uses what was learned */
    lessonsFrom?: string;
}
export interface RoundState {
    n: number;
    hyper: Hyper;
    trainPairs: number;
    extraPairs: number;
    phase: string;
    startedAt: string;
    finishedAt?: string;
    train: {
        step: number;
        total: number;
        epoch: number;
        loss: number | null;
        curve: [number, number][];
        secPerStep: number;
        startedAt?: string;
        finishedAt?: string;
    };
    eval?: {
        done: number;
        total: number;
        stats?: RoundStats;
    };
    analysis?: {
        actions: string[];
        findings: string[];
        added: number;
    };
}
export interface FtState {
    status: "idle" | "running" | "done" | "stopped" | "error";
    phase: string;
    message: string;
    round: number;
    updated: string;
    startedAt: string;
    target: number;
    passScore: number;
    opts: Record<string, unknown>;
    dataset: {
        train: number;
        valid: number;
        extra: number;
    };
    baseline?: {
        endpoint: string;
        stats: RoundStats;
    };
    rounds: RoundState[];
    best?: {
        round: number;
        validPass: number;
    };
    error?: string;
    pids: Record<string, number>;
}
export declare function httpJson(url: string, body: unknown, ms?: number): Promise<any>;
export declare const stripThink: (t: string) => string;
export declare function judge(agents: Agent[], items: EvalItem[], log: (s: string) => void): Promise<void>;
export declare function runFinetune(cfg: ConfigStore, o: FtOpts): Promise<FtState>;
export declare function readState(dir: string): FtState | null;
export declare function listRounds(dir: string): number[];
