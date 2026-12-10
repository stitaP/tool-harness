import { type Tool } from "./types.js";
export declare const terminalTool: Tool;
export declare const processTool: Tool;
/**
 * A process kill by name or pattern (pkill -f, killall, kill $(pgrep -f …)) that does not name the project's own folder
 * reaches every matching process on the machine: a DineFlow worker's `pkill -f "apps/console/server.mjs"` also stopped
 * another project's consoles (2026-11-28). Refused with the safe ways to do it; returns null when the command is fine.
 */
export declare function wideKill(command: string, cwd: string): string | null;
/**
 * `kill <pid>` of a process the agent does not own. A portalforge worker ran `pgrep -a node`, then `kill -9` on every pid it
 * listed, the swarm build that ran it among them (2026-12-09 02:15Z): five cards were left "running" with no worker for
 * hours, and another project's swarm died too. Refused: this harness process and its parents, any other harness process,
 * and the Claude app. Returns null when the command is fine (no literal pids, or only the agent's own servers).
 */
export declare function protectedKill(command: string, info?: (pids: number[]) => {
    pid: number;
    ppid: number;
    cmd: string;
}[]): string | null;
/** Commands that run a test suite (also inside `cd … && …` and pipes). */
export declare const TEST_RUN: RegExp;
