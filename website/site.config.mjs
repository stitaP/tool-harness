/**
 * Site settings. The Firebase web key identifies the project; it is sent to every visitor by design and is not a
 * secret (access is decided by firestore.rules). It is read from the environment or website/firebase.json, which git
 * ignores, so it is not kept in this repository. NEVER put the service-account file here.
 */
import { existsSync, readFileSync } from "node:fs";
const file = new URL("./firebase.json", import.meta.url);
const fb = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
export const site = {
  url: (process.env.SITE_URL ?? "https://stitap.github.io/tool-harness").replace(/\/$/, ""),
  repo: "https://github.com/stitaP/tool-harness",
  engine: "https://github.com/olapwriter-prog/Rust_Interference_engine",
  name: "stitaP Tool Harness",
  googleVerification: process.env.GOOGLE_SITE_VERIFICATION ?? fb.googleVerification ?? "",
  firebase: { apiKey: process.env.FIREBASE_API_KEY ?? fb.apiKey ?? "", projectId: process.env.FIREBASE_PROJECT_ID ?? fb.projectId ?? "" },
};
