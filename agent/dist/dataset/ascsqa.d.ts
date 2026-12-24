import type { ConfigStore } from "../config.js";
export interface PParam {
    name: string;
    mandatory: boolean;
    type: string;
    node: string;
    default: string;
    description: string;
}
export interface Api {
    name: string;
    group: string;
    description: string;
    params: PParam[];
    examples: {
        title: string;
        request: string;
        response: string | null;
    }[];
    text: string;
}
export declare const hashN: (s: string) => number;
export declare const list: (xs: string[]) => string;
export declare const envelope: (body: string) => string;
export declare function makeChecker(A: Api[], byName: Map<string, Api>): {
    vocab: Map<string, Set<string>>;
    allWords: Set<string>;
    camel: (s: string) => [] | RegExpMatchArray;
    checkRequest: (api: string, xml: string, requireRoot?: boolean) => string | null;
    bad: (s: string) => boolean;
};
export declare function buildAscsQA(cfg: ConfigStore, o: {
    registry: string;
    outDir: string;
    agents?: string[];
    sequences: number;
    pairs: number;
    log: (s: string) => void;
}): Promise<any>;
