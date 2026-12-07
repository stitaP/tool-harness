export declare const notesRel: (key: string) => string;
/** The notebook's text, cut to `max` characters (the end is kept: DONE lines grow at the bottom), or "" when none. */
export declare function readNotes(cwd: string, key: string, max?: number): string;
/** The prompt block for a card: its notes when they exist, else the discovery instructions. */
export declare function notebookBlock(cwd: string, key: string): string;
