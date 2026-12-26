/** The Workshop page's requests: cloud sessions on GitHub, the agent's browser, and the things made in the studio. */
import type { Runtime } from "../runtime/runtime.js";
type Answer = [number, any];
export declare function workshopApi(rt: Runtime, what: string, method: string, q: URLSearchParams, body: () => Promise<any>, siteKey?: (dir: string) => string): Promise<Answer>;
export {};
