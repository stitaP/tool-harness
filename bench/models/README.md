# Model bench: which local model runs the job board best (2026-11-26)

Every model is tuned on TokenWing first (as Flint was), then runs the same four tests through the Tool Harness, with one
agent session per test and a 45-minute limit. Hidden tests the model never sees score the work. Runner: `run4.mjs`;
checks: `checks/`; raw rows: `results.jsonl`; work folders: `~/Documents/AgenticAI/model-bench/<model>/`.

| test | what |
|---|---|
| T1 | US0403 live updates (SSE server + publish), the card Flint failed most (7 tries); from the commit before it, real tests from the finished commit |
| T2 | US0402 installable app shell server, which Flint finished once on the board; same method |
| R1 | research the UPI payment link (upi://pay) and write a code sample: notes with sources + `buildUpiUri` |
| R2 | research Traccar's positions API and write a code sample: notes with sources + `fetchPositions` / `toRiderLocations`, checked against a mock Traccar |

## Results

| model (tuned) | writing speed | T1 | T2 | R1 | R2 | total |
|---|---|---|---|---|---|---|
| Flint 40B UD-Q4_K_XL | 15.4 tok/s | 0/5 | 0/5 (wrote only a summary) | 0/3 (wrote nothing) | 1/3 | **1/16** |
| Qwen3-Coder-30B-A3B Q4_K_M | **23.6 tok/s** | 0/5 (one wrong import path, and the stream code timed out) | **5/5 in 20 min** | 2/3 in 11 min (notes cited no URLs) | **3/3** in 28 min | **10/16** |
| gpt-oss-20b MXFP4 | **29.3 tok/s** (exact) | 0/5 | 5/5 in 45 min (60 calls) | **3/3 in 10 min** | 1/3 (rider map as a Map, notes missed knots) | **9/16** |
| Qwen3-30B-A3B-Instruct-2507 Q4_K_M | **27.9 tok/s** | 0/5 | 4/5 in 24 min (missed the root public/ copies) | **3/3 in 13 min** | 1/3 in 15 min | **8/16** |

## Tuning per model

**Qwen3-Coder** (`run-qwen3coder.sh`)
- Writing speed by setting:

| setting | writing speed | locked memory |
|---|---|---|
| auto slots | only 24/layer (RAM measured right after Flint stopped) | |
| 72 slots, exact | 17.2 tok/s | 11.77 GiB |
| **72 slots, skip 0.1 (Flint's served mode)** | **23.6 tok/s** | 11.76 GiB |
| io 3 threads | 16.4 tok/s | |
| lookahead 3 | 17.1 tok/s | |
| 68 slots | 15.2 tok/s | |
| 76 slots | 18.3 tok/s | 12.21 GiB (too close to the 12.5 GiB guard) |

- Expert-cache hit rate: 95–97%, against Flint's 88–92%.
- Flint's router correction file is Flint-only and is not used.

**gpt-oss-20b** (`run-gptoss.sh`)
- 32 experts per layer, 13.2 MB each, so 30 slots keep almost all of it in RAM.

| setting | writing speed | hit rate | locked memory |
|---|---|---|---|
| 28 slots | 27.4 tok/s | 99.4% | 11.04 GiB |
| **30 slots, exact** | **29.3 tok/s** | 99.8% | 11.63 GiB |
| 28 slots + skip 0.1 | 27.1 tok/s | 99.4% | |

- Skip mode adds nothing with this little reading from the SSD, so it runs exact.

**Qwen3-30B-A3B-Instruct-2507** (`run-qwen3inst.sh`)

| setting | writing speed | hit rate | locked memory |
|---|---|---|---|
| 72 slots, exact | 23.4 tok/s | 98.3% | 12.21 GiB |
| 72 slots, skip 0.1 | 27.5 tok/s | 98.1% | 12.15 GiB (too close to the guard) |
| **68 slots, skip 0.1** | **27.9 tok/s** | 97.7% | 11.71 GiB |
| 64 slots, skip 0.1 | 26.6 tok/s | 97.2% | 11.18 GiB |

## Bench notes

- The first Flint T1/T2 runs did not count: the cards cite the design spec (`.stitap/design/.../source.md`, not in git), so it was missing from the test folders. The runner now copies it.
- Agent output is in each work folder: `_agent-output.txt` (what the model did) and `_hidden-output.txt` (the scoring run).

## Capability wiki A/B (Qwen3-Coder tuned, 2026-11-27)

- **Both arms** get the ready tools the harness matches for each task, with DineFlow's own modules left out.
- **Arm B** also gets the capability wiki pages: 24 pages for the cookie example's modules, written by local Qwen3-Coder.

| arm | T1 | T2 | R1 | R2 | total | minutes | model calls | prompt tokens | tokens written |
|---|---|---|---|---|---|---|---|---|---|
| A: ready tools (paths) | 0/5 | 4/5 | 3/3 | 3/3 | 10/16 | 137.0 | 92 | 1,094,471 | 17,332 |
| **B: ready tools + wiki** | 0/5 | **5/5** | 3/3 | 3/3 | **11/16** | **126.9** | **66** | **767,897** | 17,244 |

**Result:** with the wiki, the model passed one more test, made 28% fewer calls and read 30% fewer prompt tokens, and finished in 7% less time.
- **R2 (Traccar):** 33.4 → 22.4 minutes, 27 → 15 calls.
- **T2 (app shell):** 4/5 → 5/5 in the same time.
- **R1 (UPI):** both arms passed 3/3 but kept working until the 45-minute limit.
- **T1:** still failed by both arms.
- **Caveat:** one run per arm, so treat the pass difference as a signal. The token and call savings are large and consistent on every task.
