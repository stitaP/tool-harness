import { type Tool } from "./types.js";
export declare const terminalTool: Tool;
export declare const processTool: Tool;
/**
 * A process kill by name or pattern (pkill -f, killall, kill $(pgrep -f …)) that does not name the project's own folder
 * reaches every matching process on the machine: a DineFlow worker's `pkill -f "apps/console/server.mjs"` also stopped
 * another project's consoles (2026-11-28). Refused with the safe ways to do it; returns null when the command is fine.
 */
export declare function wideKill(command: string, cwd: string): string | null;
/** Commands that run a test suite (also inside `cd … && …` and pipes). */
export declare const TEST_RUN: RegExp;
