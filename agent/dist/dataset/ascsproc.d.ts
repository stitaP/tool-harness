import type { ConfigStore } from "../config.js";
export declare function buildAscsProc(cfg: ConfigStore, o: {
    registry: string;
    docs: string[];
    outDir: string;
    agents?: string[];
    log: (s: string) => void;
}): Promise<any>;
