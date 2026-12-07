export declare const GENERATED_MEDIA: RegExp;
/** True when the file's first bytes are plain text (no NUL byte, almost all printable): a fake media file. */
export declare function isTextFile(path: string): boolean;
/** Why a listed media file is not real yet, or "" when it looks like real media (or is not a media file). */
export declare function fakeMediaReason(rel: string, path: string): string;
