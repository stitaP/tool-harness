import type { ConfigStore } from "../config.js";
export interface VariedQ {
    id: string;
    base: string;
    kind: "valid" | "probe";
    variant: number;
    unit: string;
    page: number;
    topic: string;
    question: string;
    original: string;
    reference: string;
}
export declare function genVaried(cfg: ConfigStore, o: {
    dataDir: string;
    runDir: string;
    perQuestion: number;
    agents?: string[];
    log: (s: string) => void;
}): Promise<number>;
export declare function scoreVaried(cfg: ConfigStore, o: {
    runDir: string;
    endpoint: string;
    model: string;
    maxTokens: number;
    judges?: string[];
    label?: string;
    log: (s: string) => void;
}): Promise<any>;
