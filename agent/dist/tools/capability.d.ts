import { type Tool } from "./types.js";
/** The shell command that calls `fn` of a module with JSON `args` and prints the JSON result. */
export declare function callCommand(absPath: string, fn: string, args: unknown[]): string;
export declare const capabilityTool: Tool;
export declare const ALLOWED_LICENSES: string[];
type Fetch = (url: string, init?: any) => Promise<{
    ok: boolean;
    status: number;
    json(): Promise<any>;
}>;
export interface PackageInfo {
    ecosystem: "npm" | "pypi" | "github";
    name: string;
    version?: string;
    license?: string;
    summary: string;
    url?: string;
    stars?: number;
}
/** Normalise a licence string (npm "(MIT OR Apache-2.0)", PyPI "MIT License", classifiers) to SPDX ids. */
export declare function licenseIds(raw: string | undefined): string[];
export declare function licenseAllowed(raw: string | undefined, allowed?: string[]): boolean;
export declare function searchPackages(ecosystem: string, query: string, f?: Fetch, n?: number): Promise<PackageInfo[]>;
export declare function packageInfo(ecosystem: string, name: string, f?: Fetch): Promise<PackageInfo>;
/** The exact, pinned install command for an allowed package (the agent runs it with the terminal tool). */
export declare function installCommand(p: PackageInfo): string;
export declare const adoptTool: Tool;
export {};
