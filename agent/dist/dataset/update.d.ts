import type { ConfigStore } from "../config.js";
import { type Unit } from "./qa.js";
export declare function overlap(a: string, b: string): number;
export interface UnitDiff {
    same: {
        old: Unit;
        now: Unit;
    }[];
    revised: {
        old: Unit;
        now: Unit;
        similarity: number;
    }[];
    added: Unit[];
    removed: Unit[];
}
/** Match new sections to old ones: first by identical text (page-shift proof), then by best similarity. */
export declare function diffUnits(oldUnits: Unit[], newUnits: Unit[], minSimilarity?: number): UnitDiff;
export interface UpdateOpts {
    newDoc: string;
    baseDir: string;
    outDir: string;
    oldDoc?: string;
    guideName: string;
    docName: string;
    agents?: string[];
    parallelPerAgent?: number;
    from?: number;
    passesNew?: number;
    vocab?: boolean;
    minScore?: number;
    noSystemRatio?: number;
    grounded?: number;
    abstain?: number;
    groundChars?: number;
    lessons?: string;
    dryRun?: boolean;
    log?: (s: string) => void;
}
export declare function runQaUpdate(cfg: ConfigStore, o: UpdateOpts): Promise<Record<string, unknown>>;
/** Records the sections and hashes of a manual next to a dataset that was made before updates existed. No model calls. */
export declare function snapshotDataset(doc: string, dir: string, guide: string, from?: number): {
    units: number;
};
