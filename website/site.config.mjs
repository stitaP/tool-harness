/**
 * Site settings. The Firebase web key identifies the project; it is sent to every visitor by design and is not a
 * secret (access is decided by firestore.rules). It is read from the environment or website/firebase.json, which git
 * ignores, so it is not kept in this repository. NEVER put the service-account file here.
 */
import { existsSync, readFileSync } from "node:fs";
const file = new URL("./firebase.json", import.meta.url);
const fb = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
export const site = {
  url: (process.env.SITE_URL ?? "https://stitap.github.io/buildbanyan").replace(/\/$/, ""),
  repo: "https://github.com/stitaP/buildbanyan",
  // the small `playground` branch (node playground/build.mjs), which StackBlitz opens straight from GitHub
  playground: "https://stackblitz.com/github/stitaP/buildbanyan/tree/playground?file=README.md&view=preview&showSidebar=0&initialpath=%2Fswarm",
  name: "BuildBanyan",
  maker: { name: "stitaP", url: "https://github.com/stitaP" },
  googleVerification: process.env.GOOGLE_SITE_VERIFICATION ?? fb.googleVerification ?? "",
  // sign-in buttons beside email: list a provider only after it is switched on in Firebase (Authentication, Sign-in method)
  signIn: (process.env.SIGN_IN ?? fb.signIn ?? "").split(",").filter(Boolean),
  firebase: { apiKey: process.env.FIREBASE_API_KEY ?? fb.apiKey ?? "", projectId: process.env.FIREBASE_PROJECT_ID ?? fb.projectId ?? "" },
};
