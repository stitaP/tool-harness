import type { ConfigStore } from "../config.js";
export declare function enrich(cfg: ConfigStore, o: {
    dataDir: string;
    outDir: string;
    wordings: number;
    atomicMinChars: number;
    atomicPer: number;
    agents?: string[];
    log: (s: string) => void;
}): Promise<{
    train: number;
    wordings: number;
    atomic: number;
}>;
