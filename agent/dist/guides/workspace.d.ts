export declare const SETTINGS_FILE = "guide-workspace.json";
export interface KindRule {
    kind: string;
    label: string;
    keywords: string[];
}
export interface SectionDef {
    name: string;
    kind: string;
    chapters: string[];
    scope: {
        include: string[];
        exclude: string[];
    };
    registry?: string;
    train: string[];
    tests: string[];
    rounds: {
        name: string;
        scores: string;
    }[];
    datasetDir?: string;
}
export interface Settings {
    name: string;
    source: string;
    registry?: string;
    split: {
        byTask: boolean;
        oneHome: boolean;
        minFacts: number;
        maxFacts: number;
        leaveOut: string[];
    };
    kinds: KindRule[];
    variables: {
        name: string;
        pattern: string;
    }[];
    targetRowsPerFact: number;
    testSize: number;
    model: {
        name: string;
        where: "mac" | "kaggle" | "colab";
        maxLen: number;
        epochs: number;
    };
    generator: {
        command: "build-related" | "qa";
        agents: string;
    };
    sections: SectionDef[];
}
export declare const DEFAULT_KINDS: KindRule[];
export declare function defaults(source?: string, name?: string): Settings;
export declare function listWorkspaces(home: string): {
    dir: string;
    name: string;
    source: string;
    sections: number;
}[];
export declare function addWorkspace(home: string, dir: string, source?: string, name?: string): Settings;
export declare function load(dir: string): Settings;
export declare function save(dir: string, s: Settings): Settings;
export interface Chapter {
    title: string;
    from: number;
    to: number;
    words: number;
    kind: string;
    scores: Record<string, number>;
    facts: number;
    estFacts: number;
    factSource: "registry" | "estimate";
    registryGap: boolean;
    leftOut?: string;
}
export declare function readLines(file: string): string[];
/** Markdown headings if the guide has them, else the table of contents found again in the body. A title that repeats gets
 *  " (2)", " (3)" so every chapter has its own name in section lists. */
export declare function findChapters(lines: string[]): {
    title: string;
    from: number;
}[];
export declare function classify(text: string, kinds: KindRule[]): {
    kind: string;
    scores: Record<string, number>;
};
interface RegFact {
    id: string;
    text: string;
    line?: number;
    section?: string;
    quote?: string;
}
export declare function readRegistry(file?: string): RegFact[];
/** Line (0-based) of each registry fact in this guide: found by its quote, else its line number, else -1. Registries often number
 *  lines per page or per chunk, so a quote found in the text wins over a stored line number. */
export declare function placeFacts(reg: RegFact[], lines: string[]): Map<string, number>;
export declare function factLines(s: Settings, reg: RegFact[], lines: string[]): Map<string, number>;
export declare function chapters(s: Settings): Chapter[];
/** Line ranges of the chapters named, in guide order; a title listed twice takes its first two occurrences. */
export declare function chapterSpans(found: {
    title: string;
    from: number;
}[], total: number, titles: string[]): number[][];
export interface Proposal {
    sections: (SectionDef & {
        facts: number;
        estFacts: number;
        words: number;
        why: string;
        registryGaps: string[];
    })[];
    leftOut: {
        title: string;
        why: string;
        words: number;
    }[];
    chapters: Chapter[];
}
export declare function propose(s: Settings): Proposal;
export declare function reorganize(dir: string, s: Settings): {
    sections: {
        name: string;
        file: string;
        paragraphs: number;
        words: number;
        movedOut: number;
        movedIn: number;
        leftOut: number;
    }[];
    moves: {
        text: string;
        from: string;
        to: string;
    }[];
};
export interface Coverage {
    name: string;
    facts: number;
    factsWithRows: number;
    factsAtTarget: number;
    rowsPerFact: number;
    rows: number;
    rowsWithFactIds: number;
    tests: {
        file: string;
        n: number;
        factsTested: number;
        pointsNotTaught: number;
        examples: string[];
    }[];
    notes: string[];
}
export declare function coverage(s: Settings, sec: SectionDef): Promise<Coverage>;
export interface RoundScore {
    name: string;
    file: string;
    found: boolean;
    trained?: string;
    base?: string;
    parts: {
        name: string;
        trained?: string;
        base?: string;
    }[];
}
export declare function readScores(name: string, file: string): RoundScore;
/** Score files under a folder (up to 4 levels), to fill a section's rounds. */
export declare function discoverRounds(root: string): {
    name: string;
    scores: string;
}[];
export interface Job {
    id: string;
    section: string;
    command: string[];
    log: string;
    pid?: number;
    started: string;
    status: "running" | "done" | "failed" | "dry-run";
    code?: number | null;
}
export declare function listJobs(): Job[];
export declare function createDatasets(dir: string, s: Settings, opts: {
    sections?: string[];
    dryRun?: boolean;
    profile?: string;
}): Job[];
export declare function tailLog(file: string, n?: number): string[];
export {};
