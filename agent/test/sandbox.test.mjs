import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir, homedir, platform } from "node:os";
import { join } from "node:path";
import { dist } from "./helpers.mjs";

const { SeatbeltBackend, seatbeltProfile } = await import(dist("tools/backends.js"));
const mac = platform() === "darwin" && existsSync("/usr/bin/sandbox-exec");

test("seatbelt profile: writes only under the given folders, blocked paths denied, network local", () => {
  const p = seatbeltProfile(["/work/site"], ["~/.ssh"], false);
  assert.match(p, /\(deny file-write\*\)/);
  assert.match(p, /\(subpath "\/work\/site"\)/);
  assert.match(p, /\.ssh/);
  assert.match(p, /\(deny network-outbound\)/);
  assert.doesNotMatch(p, /local ip/);   // it would let outbound connections through
  assert.doesNotMatch(seatbeltProfile(["/w"], [], true), /deny network/);
});

test("seatbelt backend: writes in the work folder, refuses writes outside and network", { skip: !mac }, async () => {
  const work = mkdtempSync(join(tmpdir(), "sb-work-"));
  const outside = join(homedir(), `.stitap-sandbox-probe-${process.pid}`);
  const b = new SeatbeltBackend("auto", [work], ["~/.ssh"], false);
  const ok = await b.exec("echo hi > a.txt && cat a.txt", { cwd: work, timeoutMs: 20000 });
  assert.equal(ok.exitCode, 0); assert.match(ok.output, /hi/);
  const bad = await b.exec(`echo x > ${JSON.stringify(outside)}`, { cwd: work, timeoutMs: 20000 });
  assert.notEqual(bad.exitCode, 0); assert.equal(existsSync(outside), false);
  const net = await b.exec("curl -sS -m 5 -o /dev/null https://example.com", { cwd: work, timeoutMs: 20000 });
  assert.notEqual(net.exitCode, 0);
  const cd = await b.exec("mkdir -p sub && cd sub", { cwd: work, timeoutMs: 20000 });
  assert.match(cd.cwd, /sub$/);
});

test("sandboxed browser: Bing redirect links decode to the target URL", async () => {
  const { unBing } = await import(dist("tools/sandbrowser.js"));
  const target = "https://en.wikipedia.org/wiki/Channapatna_toys";
  const enc = "a1" + Buffer.from(target).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assert.equal(unBing(`https://www.bing.com/ck/a?!&&p=abc&u=${enc}&ntb=1`), target);
  assert.equal(unBing("https://example.org/x"), "https://example.org/x");
});

test("sandboxed browser: private addresses are refused before the browser starts", async () => {
  const { browserExtract } = await import(dist("tools/sandbrowser.js"));
  const rt = { cfg: { data: { web: { allow_private: false, egress_allowlist: [] } } } };
  await assert.rejects(browserExtract(rt, "http://127.0.0.1:1/", 100), /private/);
});
