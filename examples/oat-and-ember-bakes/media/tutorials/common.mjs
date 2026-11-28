// Shared helpers for the Oat & Ember console tutorials: they run on the demo copy, signed in as the demo owner.
import { MB, demoSignIn } from "./mcommon.mjs";
export const BASE = MB;
/** Sign in as the owner, put the sample data back, run optional API calls, and open the given page. */
export async function fresh(page, hash = "dashboard", calls = []) {
  await demoSignIn(page, "owner", calls);
  await page.goto(`${BASE}/#/${hash}`); await page.waitForTimeout(1500);
}
export const nav = (h, id) => h.click(`#nav-${id}`, { after: 1100 });
