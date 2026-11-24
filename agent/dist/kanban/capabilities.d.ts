export type CapabilityKind = "store" | "pack" | "module" | "package";
export interface Capability {
    /** store:<id> · pack:<name> · module:<path> · package:<ecosystem>:<name> */
    id: string;
    kind: CapabilityKind;
    name: string;
    summary: string;
    keywords: string[];
    /** where it lives: a store id, a pack folder, a project path, a package name@version */
    source: string;
    exports?: string[];
    /** how to use it, as the worker should write it */
    how?: string;
    /** the check that proves it works (a finished card's test command) */
    test?: string;
    license?: string;
    /** the project folder a module capability belongs to (shared index entries from other projects) */
    project?: string;
    origin?: {
        card?: string;
        by?: string;
        at: string;
    };
    uses?: number;
    last_used?: string;
}
export interface CapIndex {
    version: 1;
    caps: Capability[];
}
export interface Match {
    cap: Capability;
    score: number;
    hits: string[]; /** a card word is in the capability's own name */
    named?: boolean; /** the rarity of the card words in its name */
    nameScore?: number;
}
/** Content words of a text: the board's keyword rules (stop words, plural/-ing/-ed folded) minus code noise. */
export declare function capWords(text: string, o?: {
    short?: boolean;
}): string[];
/**
 * How well a capability fits a card: each shared word counts by where it is (name 5, keywords 2, summary 1) times how rare
 * it is among all capabilities (`idf`; "geofence" in one tool says more than "alert" in twenty). A match needs a word in
 * the capability's name, or two different words (three for a Tool Store tool: their long descriptions overlap by chance).
 */
export declare function scoreCapability(cap: Capability, cardWords: string[], idf?: (w: string) => number, core?: ReadonlySet<string>): Match;
/** Rarity weights of words over a set of capabilities: ln(1 + N / (1 + df)), scaled so a typical word is about 1. */
export declare function rarity(caps: readonly Capability[]): (w: string) => number;
/**
 * The best capabilities for a card's text, at most `max`, at most `perKind` of each kind, above `min` points, best score
 * first. The card's title (`title`) counts double and decides one-word Tool Store matches, so the one tool the card is
 * about (maps.geofence for "Add Traccar geofences …") is not pushed out by tools that share passing words.
 */
export declare function matchCapabilities(text: string, caps: readonly Capability[], o?: {
    max?: number;
    perKind?: number;
    min?: number;
    exclude?: (c: Capability) => boolean;
    title?: string;
}): Match[];
interface StoreToolLike {
    id: string;
    name: string;
    category: string;
    description: string;
    tags?: string[];
    executable?: boolean;
    parameters?: {
        name: string;
        type: string;
        required?: boolean;
    }[];
}
/** Tool Store tools as capabilities, with the use_tool call the worker should write. */
export declare function storeCaps(tools: readonly StoreToolLike[]): Capability[];
/** The project's service packs: harness/packs/<name>/README.md (or packs/<name>/README.md). */
export declare function packCaps(cwd: string): Capability[];
/** The first sentence of a file's top comment (/** … *\/, //, # or a Python docstring). */
export declare function summaryOf(src: string): string;
/** A file's whole top comment as one line (what its author says it does). */
export declare function topComment(src: string): string;
/** One code file as a module capability (undefined for a file with nothing exported). */
export declare function moduleCap(cwd: string, rel: string, extra?: Partial<Capability>): Capability | undefined;
/** Code modules the project already has (git-tracked, not tests): reuse candidates for every card. */
export declare function projectModuleCaps(cwd: string, limit?: number): Capability[];
/** The harness's own examples folder (<repo>/examples, next to agent/), plus any configured extra folders. */
export declare function exampleRoots(extra?: readonly string[]): string[];
/**
 * Every example project's modules and service packs as copy-from capabilities: a new project finds the tool a finished
 * project already built and tested (Traccar positions, UPI QR, route plans, OCR …) and copies it instead of rebuilding.
 * The example's own index adds what only it knows: the card that built a module and that card's check.
 */
export declare function exampleCaps(roots: readonly string[], here?: string): Capability[];
export declare function loadIndex(path: string): CapIndex;
/** Add or update capabilities (same id: newer facts win, use counts add up), written atomically and sorted. */
export declare function saveIndex(path: string, add: readonly Capability[], o?: {
    touch?: string[];
}): CapIndex;
/**
 * What a finished card leaves behind as reusable capabilities: each code file it built that exports something, with the
 * card's check as its proof. Tests, configs and data files are not capabilities.
 */
export declare function harvestCard(cwd: string, card: {
    key?: string;
    files?: string[];
    test_cmd?: string;
}, by?: string): Capability[];
/**
 * Names a new file exports that an existing module (not one of the card's own files) already exports: the card is
 * rewriting something the project has. Generic names (run, main, config …) do not count.
 */
export declare function duplicateExports(newCap: Capability, existing: readonly Capability[]): {
    cap: Capability;
    names: string[];
}[];
/** The prompt section: ready tools first, with exactly how to use each. Empty when nothing matched. */
export declare function readyToolsBlock(matches: readonly Pick<Match, "cap" | "hits">[]): string;
/** The shared index path: `capabilities.global_path` (a git-synced folder works), else the profile's capabilities.json. */
export declare function globalIndexPath(home: string, configured?: string): string;
export declare function projectIndexPath(cwd: string): string;
export {};
