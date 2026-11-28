import type { Capability } from "./capabilities.js";
export type WikiChat = (system: string, user: string, maxTokens: number) => Promise<string>;
/** The file a module capability stands for (shared-index entries carry their project; examples carry the path in `how`). */
export declare function capFile(cap: Capability, cwd?: string): string | null;
export declare const wikiDir: (indexPath: string) => string;
export declare const pagePath: (indexPath: string, cap: Capability) => string;
/** Names a module really exports (functions, consts, classes, types, `export { … }`). */
export declare function exportedNames(src: string): Set<string>;
/** Function-like names a page claims, from its USE section's code (`name(`). */
export declare function claimedNames(page: string): string[];
/** Write (or rewrite) the page for one module. Returns the page path, or null when the model could not write a correct page. */
export declare function buildPage(chat: WikiChat, indexPath: string, cap: Capability, o?: {
    cwd?: string;
    card?: string;
    test?: string;
}): Promise<string | null>;
/** The page for a capability if it exists and its source has not changed since it was written. */
export declare function readPage(indexPath: string, cap: Capability, cwd?: string): string | null;
/** Wiki pages for the strongest matched modules, within a character budget, for a card's prompt. */
export declare function wikiBlock(indexPath: string, caps: readonly Capability[], o?: {
    cwd?: string;
    budget?: number;
    max?: number;
}): string;
