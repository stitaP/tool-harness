import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { engineBinary, seal, unseal } from "../scripts/engine.mjs";

test("sealed file: opens with its key only, and any change is noticed", () => {
  const key = randomBytes(32), text = Buffer.from("fn main() {}"), blob = seal(text, key);
  assert.deepEqual(unseal(blob, key), text); assert.ok(!blob.includes("fn main"));
  assert.throws(() => unseal(blob, randomBytes(32)), /wrong key/);
  const bad = Buffer.from(blob); bad[bad.length - 1] ^= 1; assert.throws(() => unseal(bad, key), /wrong key/);
});
test("the committed trainer file is sealed", () => {
  const f = readFileSync(new URL("../../engines/trainer.sealed", import.meta.url));
  assert.equal(f.subarray(0, 12).toString(), "STITAP-SEAL1"); assert.throws(() => unseal(f, Buffer.alloc(32)), /wrong key/);
});
test("engine binary: a wrong RIE_SERVER is reported as missing, not run", () => {
  process.env.RIE_SERVER = "/nowhere/rie-server"; assert.equal(engineBinary("rie-server"), undefined); delete process.env.RIE_SERVER;
});
