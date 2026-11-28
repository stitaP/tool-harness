import type { Runtime } from "../runtime/runtime.js";
import type { Card } from "./board.js";
export type Severity = "Blocker" | "Major" | "Nit";
export interface Finding {
    severity: Severity;
    persona: string;
    scope: string;
    finding: string;
    guidance: string;
    target: string;
}
export interface GoldfishOptions {
    board?: string;
    card?: string;
    epic?: string;
    scopes?: ("cards" | "epics" | "board")[];
    includeDone?: boolean;
    max?: number;
    resolve?: boolean;
    apply?: boolean;
    egmPath?: string;
    onProgress?: (msg: string) => void;
    signal?: AbortSignal;
}
export interface Resolution {
    key: string;
    decisions: {
        finding: string;
        action: string;
        reason: string;
    }[];
    patch?: Partial<Pick<Card, "acceptance" | "test_cases" | "files" | "test_cmd">>;
    applied: boolean;
}
export interface GoldfishResult {
    board: string;
    report: string;
    findings: Finding[];
    reviewed: number;
    resolutions: Resolution[];
    failed: string[];
}
type Chat = (system: string, user: string, maxTokens: number) => Promise<string>;
/** The vendored EGM checkout: config kanban.egm_path, else <harness repo>/vendor/elephant-goldfish-model. */
export declare function egmRoot(configured?: string): string;
export declare function loadEgm(root: string): {
    persona: (f: string) => string;
    standard: (f: string) => string;
};
/** A card as the document a goldfish reads: everything the builder gets, nothing from the design conversation. */
export declare function cardDocument(c: Card): string;
export declare function goldfishReview(rt: Runtime, o?: GoldfishOptions, chatIn?: Chat): Promise<GoldfishResult>;
export {};
