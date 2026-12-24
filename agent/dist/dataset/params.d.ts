import type { ConfigStore } from "../config.js";
export interface Param {
    name: string;
    description: string;
    needsRestart: boolean | null;
    default: string;
    category?: string;
    valueSpec?: {
        type: string;
        values?: string[];
        range?: string;
        unit?: string;
    };
    dependsOn?: string[];
    activates?: string[];
    feature?: string;
    snippets: string[];
}
export declare function buildRegistry(cfg: ConfigStore, o: {
    doc: string;
    extraDocs: string[];
    outDir: string;
    startPattern: string;
    chunk: number;
    agents?: string[];
    log: (s: string) => void;
}): Promise<any>;
