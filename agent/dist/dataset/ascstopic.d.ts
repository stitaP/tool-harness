import type { ConfigStore } from "../config.js";
export declare function buildAscsTopic(cfg: ConfigStore, o: {
    registry: string;
    apis: string[];
    ranges: string[];
    docs: string[];
    keyword: string;
    outDir: string;
    agents?: string[];
    log: (s: string) => void;
}): Promise<any>;
