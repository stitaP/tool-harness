import type { ConfigStore } from "../config.js";
export declare function buildParamQA(cfg: ConfigStore, o: {
    registry: string;
    outDir: string;
    guide: string;
    scenarios: number;
    agents?: string[];
    log: (s: string) => void;
}): Promise<any>;
