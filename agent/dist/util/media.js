/**
 * Files a card lists that are MADE by running a command (a recorder's mp4, a rendered PNG or PDF), not written by hand.
 * A small model told to "write" one writes a text file with that name instead (DineFlow US0462: a 382-byte text "mp4").
 */
import { closeSync, openSync, readSync, statSync } from "node:fs";
export const GENERATED_MEDIA = /\.(mp4|m4v|mov|webm|mkv|avi|mp3|m4a|wav|ogg|flac|png|jpe?g|gif|webp|avif|pdf|zip|gz)$/i;
/** True when the file's first bytes are plain text (no NUL byte, almost all printable): a fake media file. */
export function isTextFile(path) {
    let fd = -1;
    try {
        if (statSync(path).size === 0)
            return true;
        fd = openSync(path, "r");
        const buf = Buffer.alloc(512);
        const n = readSync(fd, buf, 0, 512, 0);
        if (!n)
            return true;
        let printable = 0;
        for (let i = 0; i < n; i++) {
            const b = buf[i];
            if (b === 0)
                return false;
            if (b === 9 || b === 10 || b === 13 || (b >= 32 && b < 127) || b >= 192)
                printable++;
        }
        return printable / n > 0.95;
    }
    catch {
        return false;
    }
    finally {
        if (fd >= 0)
            closeSync(fd);
    }
}
/** Why a listed media file is not real yet, or "" when it looks like real media (or is not a media file). */
export function fakeMediaReason(rel, path) {
    if (!GENERATED_MEDIA.test(rel) || !isTextFile(path))
        return "";
    let size = 0;
    try {
        size = statSync(path).size;
    }
    catch { /* missing */ }
    return `${rel} is a text file (${size} bytes), not a real ${rel.split(".").pop()}: delete it and make it by running the command that produces it (a recorder, renderer or converter), never with write_file`;
}
