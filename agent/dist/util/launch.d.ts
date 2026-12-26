/** The Chrome or Edge on this computer, if there is one. */
export declare const installedBrowser: () => string | undefined;
export declare function hasChromium(chromium: any): boolean;
/** Start a browser for checks. Playwright's own Chromium is a separate download that many computers do not have; the Chrome or Edge already installed does the same job. */
export declare function launchChromium(chromium: any, opts?: Record<string, any>): Promise<any>;
