// node media/tutorials/run.mjs t01 [t03 …]   → media/tutorials/out/<id>.mp4
import { record } from "./lib.mjs";
const out = new URL("./out/", import.meta.url).pathname;
const res = [];
for (const name of process.argv.slice(2)) {
  // a name may carry a sub-folder (harness/t01)
  const sub = name.includes("/") ? name.slice(0, name.lastIndexOf("/") + 1) : "", base = name.slice(sub.length);
  const files = (await import("node:fs")).readdirSync(new URL("./" + sub, import.meta.url)).filter((f) => f.startsWith(base) && f.endsWith(".mjs")).map((f) => sub + f);
  for (const f of files) {
    const tut = (await import(new URL(`./${f}`, import.meta.url))).default;
    console.log("recording", tut.id);
    try { res.push(await record(tut, out)); } catch (e) { console.log("FAILED", tut.id, e.message.split("\n").slice(0, 4).join(" | ")); res.push({ id: tut.id, error: e.message.split("\n")[0] }); }
  }
}
console.log(JSON.stringify(res, null, 1));
