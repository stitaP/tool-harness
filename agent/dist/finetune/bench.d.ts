export interface SpeedCase {
    name: string;
    what: string;
    runs: number;
    promptTokens: number;
    completionTokens: number;
    prefillTps: number | null;
    decodeTps: number | null;
    wallS: number;
    totalTps: number;
}
export interface SpeedResult {
    when: string;
    endpoint: string;
    model: string;
    adapter?: string;
    note?: string;
    cases: SpeedCase[];
    summary: {
        prefillTps: number;
        decodeTps: number;
        prefillLongTps: number;
        totalClosedBookTps: number;
        totalGroundedTps: number;
    };
}
export declare function runBench(o: {
    endpoint: string;
    model: string;
    dataDir: string;
    runs?: number;
    only?: string[];
    log?: (s: string) => void;
    note?: string;
}): Promise<SpeedResult>;
export declare function speedMarkdown(r: SpeedResult): string;
export declare function saveSpeed(dir: string, r: SpeedResult): void;
