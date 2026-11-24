#!/usr/bin/env python3
"""Read a UPI payment screenshot and pull out the UTR (UPI reference number), amount, status and payee.

Runs PaddleOCR's PP-OCRv6 *small* text detector (9.9 MB) and recognizer (21 MB) locally with onnxruntime - no cloud, no GPU.
usage: ocr.py IMAGE            -> one JSON object on stdout
       ocr.py --serve PORT     -> a tiny HTTP service: POST the image bytes to /utr, get the same JSON back (models load once)

The screenshot is only a customer's claim. The caller treats the UTR as "to verify" until Paytm's status check or the bank
statement confirms it.
"""
import io, json, math, os, re, sys, time
from collections import deque

import numpy as np
import onnxruntime as ort
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.environ.get("OCR_MODELS", os.path.join(HERE, "models"))


def load_dict(yml):
    """The recognizer's character list, read from its inference.yml without a YAML library."""
    out, on = [], False
    for line in open(yml, encoding="utf-8"):
        if line.startswith("  character_dict:"):
            on = True
            continue
        if on:
            if not line.startswith("  -"):
                break
            v = line[3:].rstrip("\n")
            v = v[1:] if v.startswith(" ") else v
            if len(v) >= 2 and v[0] == "'" and v[-1] == "'":
                v = v[1:-1].replace("''", "'")
            elif len(v) >= 2 and v[0] == '"' and v[-1] == '"':
                v = json.loads(v)
            out.append(v if v != "" else " ")
    return out


class OCR:
    def __init__(self):
        so = ort.SessionOptions()
        so.intra_op_num_threads = int(os.environ.get("OCR_THREADS", "4"))
        self.det = ort.InferenceSession(os.path.join(MODELS, "small_det", "inference.onnx"), so, providers=["CPUExecutionProvider"])
        self.rec = ort.InferenceSession(os.path.join(MODELS, "small_rec", "inference.onnx"), so, providers=["CPUExecutionProvider"])
        chars = load_dict(os.path.join(MODELS, "small_rec", "inference.yml"))
        n_out = self.rec.get_outputs()[0].shape[2]
        self.chars = ["<blank>"] + chars + ([" "] if n_out == len(chars) + 2 else [])

    # ── detection (DB) ──────────────────────────────────────────
    def boxes(self, img):
        w, h = img.size
        s = min(1.0, 960.0 / max(w, h))
        nw, nh = max(32, int(round(w * s / 32)) * 32), max(32, int(round(h * s / 32)) * 32)
        x = np.asarray(img.resize((nw, nh), Image.BILINEAR), dtype=np.float32)[:, :, ::-1] / 255.0   # BGR, as the model was trained
        x = (x - np.array([0.485, 0.456, 0.406], np.float32)) / np.array([0.229, 0.224, 0.225], np.float32)
        prob = self.det.run(None, {"x": x.transpose(2, 0, 1)[None].astype(np.float32)})[0][0, 0]
        mask = prob > 0.2
        seen = np.zeros_like(mask, dtype=bool)
        H, W = mask.shape
        found = []
        ys, xs = np.nonzero(mask)
        for y0, x0 in zip(ys, xs):
            if seen[y0, x0]:
                continue
            q = deque([(y0, x0)]); seen[y0, x0] = True
            y1 = y2 = y0; x1 = x2 = x0; n = 0; tot = 0.0
            while q:
                y, xx = q.popleft(); n += 1; tot += prob[y, xx]
                y1, y2, x1, x2 = min(y1, y), max(y2, y), min(x1, xx), max(x2, xx)
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    a, b = y + dy, xx + dx
                    if 0 <= a < H and 0 <= b < W and mask[a, b] and not seen[a, b]:
                        seen[a, b] = True; q.append((a, b))
            bw, bh = x2 - x1 + 1, y2 - y1 + 1
            if min(bw, bh) < 3 or tot / n < 0.45:
                continue
            d = (bw * bh) * 1.4 / (2 * (bw + bh))           # DB "unclip": grow the shrunk text kernel back to the full line
            fx, fy = w / nw, h / nh
            found.append((max(0, (x1 - d) * fx), max(0, (y1 - d) * fy), min(w, (x2 + 1 + d) * fx), min(h, (y2 + 1 + d) * fy)))
        found.sort(key=lambda b: (round(b[1] / max(8.0, (b[3] - b[1]) * 0.6)), b[0]))
        return found

    # ── recognition (CTC) ───────────────────────────────────────
    def read(self, crop):
        w, h = crop.size
        nw = max(16, min(3200, int(math.ceil(48.0 * w / max(1, h)))))
        x = np.asarray(crop.resize((nw, 48), Image.BILINEAR), dtype=np.float32)[:, :, ::-1] / 255.0
        x = ((x - 0.5) / 0.5).transpose(2, 0, 1)[None].astype(np.float32)
        p = self.rec.run(None, {"x": x})[0][0]
        idx, conf = p.argmax(1), p.max(1)
        out, cs, last = [], [], -1
        for i, c in zip(idx, conf):
            if i != last and i != 0 and i < len(self.chars):
                out.append(self.chars[i]); cs.append(float(c))
            last = i
        return "".join(out), (sum(cs) / len(cs) if cs else 0.0)

    def lines(self, img):
        res = []
        for b in self.boxes(img):
            t, c = self.read(img.crop(tuple(int(v) for v in b)))
            if t.strip():
                res.append({"text": t.strip(), "conf": round(c, 3), "box": [int(v) for v in b]})
        return res


UTR_LABEL = re.compile(r"(utr|upi\s*ref|ref(erence)?\.?\s*(no|number|id)|rrn|bank\s*ref|upi\s*transaction\s*id|transaction\s*ref)", re.I)


def parse(lines):
    """The fields a payment screenshot carries. UTR: the 12-digit UPI reference (RRN), preferring one next to its label."""
    texts = [l["text"] for l in lines]
    joined = "\n".join(texts)
    cands = []
    for i, t in enumerate(texts):
        for m in re.finditer(r"(?<!\d)(\d[\d ]{10,16}\d)(?!\d)", t):
            digits = m.group(1).replace(" ", "")
            if len(digits) != 12:
                continue
            near = " ".join(texts[max(0, i - 1): i + 1])
            score = (3 if UTR_LABEL.search(near) else 0) + (1 if lines[i]["conf"] > 0.9 else 0)
            cands.append({"utr": digits, "score": score, "line": t, "conf": lines[i]["conf"]})
    cands.sort(key=lambda c: -c["score"])
    amt = None
    for t in texts:
        m = re.search(r"(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)", t, re.I)
        if m:
            amt = float(m.group(1).replace(",", "")); break
    if amt is None:   # the big "₹" is often misread: the amount is then the tallest line that is only a number (with one stray sign)
        best = None
        for l in lines:
            m = re.fullmatch(r"\D?\s*([\d,]{1,9}(?:\.\d{1,2})?)", l["text"])
            if m and len(re.sub(r"\D", "", m.group(1))) < 9:
                hgt = l["box"][3] - l["box"][1]
                if best is None or hgt > best[0]:
                    best = (hgt, float(m.group(1).replace(",", "")))
        amt = best[1] if best else None
    low = joined.lower()
    status = ("failed" if re.search(r"\b(failed|declined|unsuccessful)\b", low) else
              "pending" if re.search(r"\b(pending|processing)\b", low) else
              "success" if re.search(r"\b(successful|success|paid|completed|sent)\b", low) else "unknown")
    vpa = next((m.group(0) for t in texts for m in [re.search(r"[\w.\-]{2,}@[a-z]{2,}", t, re.I)] if m), None)
    return {"utr": cands[0]["utr"] if cands else None, "utr_candidates": cands[:3], "amount": amt, "status": status, "payee_vpa": vpa}


def run(engine, data):
    t0 = time.time()
    img = Image.open(io.BytesIO(data)).convert("RGB")
    ls = engine.lines(img)
    out = parse(ls)
    out.update({"lines": [l["text"] for l in ls], "ms": int((time.time() - t0) * 1000), "model": "PP-OCRv6_small (det+rec, onnxruntime)"})
    return out


if __name__ == "__main__":
    eng = OCR()
    if sys.argv[1:2] == ["--serve"]:
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

        class H(BaseHTTPRequestHandler):
            def do_POST(self):
                if self.path != "/utr":
                    self.send_error(404); return
                n = int(self.headers.get("content-length", "0"))
                if n <= 0 or n > 10 * 1024 * 1024:
                    self.send_error(413); return
                try:
                    body = json.dumps(run(eng, self.rfile.read(n))).encode()
                    self.send_response(200)
                except Exception as e:   # a picture we cannot read
                    body = json.dumps({"error": str(e)}).encode(); self.send_response(400)
                self.send_header("content-type", "application/json"); self.end_headers(); self.wfile.write(body)

            def log_message(self, *a):
                pass

        port = int(sys.argv[2]) if len(sys.argv) > 2 else 4511
        print(f"utr-ocr listening on 127.0.0.1:{port}", flush=True)
        ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
    else:
        print(json.dumps(run(eng, open(sys.argv[1], "rb").read()), ensure_ascii=False, indent=1))
