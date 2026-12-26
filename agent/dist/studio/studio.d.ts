import type { Runtime } from "../runtime/runtime.js";
export declare const KINDS: readonly ["page", "dashboard", "video", "game"];
export type Kind = (typeof KINDS)[number];
export interface Item {
    id: string;
    kind: Kind;
    title: string;
    version: number;
    made: number;
    changed: number;
    session?: string;
}
export declare const BASES: string[];
export declare function folder(rt: Runtime, id: string): string;
export declare const item: (rt: Runtime, id: string) => Item;
export declare const spec: (rt: Runtime, id: string, version?: number) => any;
export declare function items(rt: Runtime): Item[];
export declare function parseCsv(src: string): string[][];
export declare function readData(rt: Runtime, src: unknown): {
    columns: string[];
    rows: any[];
    read: number;
};
export declare function save(rt: Runtime, kind: Kind, s: any, o?: {
    id?: string;
    session?: string;
}): Item;
/** Going back is a new version too, so nothing is ever lost. */
export declare const restore: (rt: Runtime, id: string, version: number) => Item;
/** A dashboard's Refresh button asks for data.js: read the source again. A source that is gone keeps the last good numbers. */
export declare function refresh(rt: Runtime, dir: string): void;
/** Open it as a person would, and say what is wrong. An empty list means it passed. */
export declare function check(rt: Runtime, id: string): Promise<string[]>;
/** The sound samples of a 16-bit mono WAV file. */
export declare function samples(wav: Buffer): Buffer;
/** The saved video of the version shown now; one from before a change does not count. */
export declare const movie: (rt: Runtime, id: string) => string | undefined;
/** Save a video as a file: every frame drawn in the browser and joined by ffmpeg. Without ffmpeg the browser records it as it plays, without a voice. */
export declare function film(rt: Runtime, id: string, progress?: (t: string) => void): Promise<{
    file: string;
    seconds: number;
    note: string;
}>;
