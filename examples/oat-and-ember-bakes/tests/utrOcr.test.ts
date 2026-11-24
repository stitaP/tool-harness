import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const PY = "services/utr-ocr/.venv/bin/python", MODEL = "services/utr-ocr/models/small_rec/inference.onnx";
const ready = existsSync(PY) && existsSync(MODEL);

test("PP-OCRv6 small reads the UTR, amount and status from four payment screenshots", { skip: !ready && "OCR models not installed (services/utr-ocr/README.md)" }, () => {
  const answers = JSON.parse(readFileSync("services/utr-ocr/fixtures/answers.json", "utf8"));
  for (const [name, want] of Object.entries(answers) as [string, { utr: string; amount: number; status: string }][]) {
    const got = JSON.parse(execFileSync(PY, ["services/utr-ocr/ocr.py", `services/utr-ocr/fixtures/${name}.png`]).toString());
    assert.equal(got.utr, want.utr, `${name}: UTR`); assert.equal(got.amount, want.amount, `${name}: amount`); assert.equal(got.status, want.status, `${name}: status`);
  }
});
