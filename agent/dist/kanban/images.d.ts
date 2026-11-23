export interface ImageRef {
    ref: string;
    registry: string;
    repo: string;
    tag: string;
}
export type ImageStatus = "found" | "missing" | "unknown";
type Fetch = (url: string, init?: any) => Promise<{
    ok: boolean;
    status: number;
    json(): Promise<any>;
}>;
/** Parse `name[:tag]` / `registry/ns/name[:tag]`; digests and variables (${X}) are skipped (undefined). */
export declare function parseImage(ref: string): ImageRef | undefined;
/** Image references in a compose file (`image:`) or a Dockerfile (`FROM`). */
export declare function imagesIn(text: string, file: string): string[];
export declare function imageStatus(img: ImageRef, f?: Fetch): Promise<ImageStatus>;
/** Images pinned in the given files that the registry says do not exist. */
export declare function missingImages(cwd: string, files: readonly string[], f?: Fetch): Promise<{
    file: string;
    ref: string;
    registry: string;
}[]>;
export declare function clearImageCache(): void;
export {};
