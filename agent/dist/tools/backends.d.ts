/**
 * Terminal execution backends: local (bash/zsh/sh or PowerShell/cmd), seatbelt (local inside the macOS sandbox), docker, ssh.
 * Every command runs non-interactively with a timeout; the working directory
 * persists across calls by reading it back after each command.
 */
import { type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
export interface ExecOptions {
    cwd: string;
    timeoutMs: number;
    signal?: AbortSignal;
    onOutput?: (chunk: string) => void;
    env?: Record<string, string>; /** stop the command when it prints nothing and uses no CPU for this long (0/undefined = never) */
    idleMs?: number;
}
export interface ExecResult {
    exitCode: number | null;
    output: string;
    cwd: string;
    timedOut: boolean;
    interrupted: boolean;
    truncatedBytes: number; /** stopped by the idle watchdog: no output and no CPU for idleMs */
    hung?: boolean;
}
/** CPU seconds used so far by every process in a process group (ps TIME column), or -1 when ps cannot tell. */
export declare function groupCpuSeconds(pgid: number): number;
/** The harness's environment for user commands, minus what belongs to the harness's own process:
 * NODE_TEST_CONTEXT (set when the harness runs under `node --test`) makes every `node --test` the user runs skip its files. */
export declare function childEnv(): NodeJS.ProcessEnv;
/** First directory on PATH holding an executable named `name`, or undefined. */
export declare function onPath(name: string, path: string): string | undefined;
/**
 * A folder of stand-ins for the common commands macOS lacks: `python` → python3 and `pip` → pip3. Models (and the
 * checks they write) say `python …`; without this every such check fails with "command not found". The folder goes at
 * the END of PATH, so a real python is still used when there is one. Undefined when nothing is missing.
 */
export declare function toolShims(path: string): string | undefined;
export declare const NONINTERACTIVE_ENV: Record<string, string>;
export type ShellKind = "posix" | "powershell" | "cmd";
export interface ShellSpec {
    kind: ShellKind;
    exe: string;
    args: (script: string) => string[];
}
export declare function detectShell(pref?: string): ShellSpec;
export declare function wrapForCwd(cmd: string, kind: ShellKind): string;
export declare function parseCwd(output: string, fallback: string): {
    output: string;
    cwd: string;
};
export declare function killTree(child: ChildProcess): void;
export declare function killRunningCommands(): number;
export interface BackgroundHandle {
    pid?: number;
    child: ChildProcess;
}
export interface TerminalBackend {
    readonly name: string;
    readonly shell: ShellSpec;
    exec(cmd: string, opts: ExecOptions): Promise<ExecResult>;
    spawnBackground(cmd: string, cwd: string): BackgroundHandle;
    describe(): string;
}
export declare class LocalBackend implements TerminalBackend {
    readonly name = "local";
    readonly shell: ShellSpec;
    constructor(shellPref?: string);
    exec(cmd: string, opts: ExecOptions): Promise<ExecResult>;
    spawnBackground(cmd: string, cwd: string): BackgroundHandle;
    describe(): string;
}
/** macOS Seatbelt profile for SeatbeltBackend: reads allowed except the blocked folders, writes only under `writable`,
 * network only to this machine unless `network` is true. Paths are resolved (symlinks too: /tmp is /private/tmp). */
export declare function seatbeltProfile(writable: string[], blocked: string[], network: boolean): string;
/** The local shell inside macOS's sandbox (`sandbox-exec`, Seatbelt): no Docker needed. Commands may write only in the
 * working folder (the harness's start folder plus `terminal.sandbox_write`) and temp folders, cannot read the blocked paths,
 * and reach only this machine unless `terminal.sandbox_network` is true. Web search and the browser tools run in the
 * harness itself, not in the terminal, so research still works. */
export declare class SeatbeltBackend implements TerminalBackend {
    private writable;
    private network;
    readonly name = "seatbelt";
    readonly shell: ShellSpec;
    private profile;
    constructor(shellPref: string, writable: string[], blocked: string[], network: boolean);
    exec(cmd: string, opts: ExecOptions): Promise<ExecResult>;
    spawnBackground(cmd: string, cwd: string): BackgroundHandle;
    describe(): string;
}
export declare class DockerBackend implements TerminalBackend {
    private image;
    private mountDir;
    readonly name = "docker";
    readonly shell: ShellSpec;
    private container;
    private started;
    constructor(image: string, mountDir: string);
    private ensure;
    private mapCwd;
    exec(cmd: string, opts: ExecOptions): Promise<ExecResult>;
    spawnBackground(cmd: string, cwd: string): BackgroundHandle;
    describe(): string;
}
export declare class SshBackend implements TerminalBackend {
    private host;
    readonly name = "ssh";
    readonly shell: ShellSpec;
    constructor(host: string);
    exec(cmd: string, opts: ExecOptions): Promise<ExecResult>;
    spawnBackground(cmd: string, cwd: string): BackgroundHandle;
    describe(): string;
}
export interface BgProcess {
    id: string;
    command: string;
    cwd: string;
    sessionId: string;
    pid?: number;
    startedAt: number;
    status: "running" | "exited" | "killed";
    exitCode: number | null;
    endedAt?: number;
    notifyOnExit: boolean;
    logFile: string;
}
export declare class ProcessRegistry extends EventEmitter {
    private logDir;
    private procs;
    constructor(logDir: string);
    start(backend: TerminalBackend, command: string, cwd: string, sessionId: string, notifyOnExit?: boolean): BgProcess;
    private public;
    list(sessionId?: string): BgProcess[];
    get(id: string): BgProcess | null;
    poll(id: string): {
        proc: BgProcess;
        newOutput: string;
    } | null;
    tail(id: string, chars?: number): string | null;
    write(id: string, data: string): boolean;
    wait(id: string, timeoutMs: number, signal?: AbortSignal): Promise<BgProcess | null>;
    /** Stop gracefully: SIGINT to the process group (lets recorders/servers flush), SIGKILL after graceMs if still alive. */
    kill(id: string, graceMs?: number): boolean;
    killAll(): void;
    /** Stop the background processes one session started (a card attempt that ended); returns how many. */
    killSession(sessionId: string): number;
}
/**
 * Stop orphaned processes (parent gone, owned by init/launchd) whose working folder is inside one of `dirs`: test runs and
 * servers a worker left behind ran for hours in a GridSight worktree (2026-11-29), holding ports and memory. Only orphans
 * inside the given folders are touched; returns the pids stopped.
 */
export declare function reapOrphans(dirs: string[], opts?: {
    startedAfter?: number;
}): number[];
/** ps etime ([[dd-]hh:]mm:ss) in ms. */
export declare function etimeMs(t: string): number;
