import type { ConfigStore } from "../config.js";
export declare function buildRelated(cfg: ConfigStore, o: {
    doc: string;
    outDir: string;
    guide: string;
    angles: number;
    evalPerUnit: number;
    qwenCap: number;
    smallCap: number;
    from: number;
    agents?: string[];
    log: (s: string) => void;
}): Promise<any>;
