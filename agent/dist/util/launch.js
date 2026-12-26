import { existsSync } from "node:fs";
const INSTALLED = process.platform === "darwin" ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]
    : process.platform === "win32" ? [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].flatMap((d) => d ? [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Microsoft\\Edge\\Application\\msedge.exe`] : [])
        : ["/opt/google/chrome/chrome", "/opt/microsoft/msedge/msedge"];
/** The Chrome or Edge on this computer, if there is one. */
export const installedBrowser = () => INSTALLED.find((p) => existsSync(p));
export function hasChromium(chromium) { try {
    return existsSync(chromium.executablePath()) || !!installedBrowser();
}
catch {
    return !!installedBrowser();
} }
/** Start a browser for checks. Playwright's own Chromium is a separate download that many computers do not have; the Chrome or Edge already installed does the same job. */
export async function launchChromium(chromium, opts = {}) {
    try {
        return await chromium.launch(opts);
    }
    catch (e) {
        if (opts.executablePath || opts.channel || !/Executable doesn't exist/i.test(String(e?.message)))
            throw e;
        for (const channel of ["chrome", "msedge"])
            try {
                return await chromium.launch({ ...opts, channel });
            }
            catch { /* not installed */ }
        throw e;
    }
}
