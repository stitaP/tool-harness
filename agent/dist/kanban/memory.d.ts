export interface Lesson {
    id: string;
    text: string;
    cards: string[];
    count: number;
    last: number;
}
export interface Episode {
    key: string;
    title: string;
    attempts: number;
    files: string[];
    commit?: string;
    at: number;
}
export interface BoardMemory {
    lessons: Lesson[];
    episodes: Episode[];
}
export interface VaultEntry {
    name: string;
    value: string;
    note: string;
}
/** Fixed retrieval budgets: what goes into a prompt never grows with the board's history. */
export declare const BUDGET: {
    lessons: number;
    episodes: number;
    vault: number;
    lineChars: number;
};
/** The lessons a finished card's failure comments teach (one per kind of failure). */
export declare function lessonsFrom(comments: {
    by?: string;
    text?: string;
}[]): {
    id: string;
    text: string;
}[];
/** Add a finished card to the memory: its lessons (counted across cards) and its one-line episode. */
export declare function remember(mem: BoardMemory, card: {
    key?: string;
    title: string;
    attempts?: number;
    files?: string[];
    commits?: {
        hash: string;
        message: string;
    }[];
    comments: {
        by?: string;
        text?: string;
    }[];
}, now?: number): BoardMemory;
/**
 * Sensitive values the owner marked as placeholders ("GSTIN: 37AAB… — placeholder", "… not yet confirmed"): `Label: value`
 * lines whose text says placeholder, fictional, pending or not yet confirmed.
 */
export declare function vaultFromSpec(spec: string): VaultEntry[];
/** Public-facing files among `files` that print a vault value (a placeholder that must show "Pending" instead). */
export declare function vaultLeaks(cwd: string, files: string[], vault: VaultEntry[]): {
    file: string;
    name: string;
}[];
/** The memory block for the shared start of the prompt, within the fixed budgets. "" when there is nothing yet. */
export declare function memoryBlock(mem: BoardMemory, vault: VaultEntry[]): string;
/** Read the spec once for the vault (empty when there is none). */
export declare function readVault(cwd: string, specRel?: string): VaultEntry[];
