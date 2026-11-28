# Approximate decode in TokenWing — Flint UD-Q4_K_XL (16 GB M4 Mac mini, 2026-11-16)

The approximate engine's idea moved into TokenWing, on the Q4 GGUF itself (the MLX copy cannot be re-downloaded: ~40 KB/s).
Patch: `tokenwing-skip-below.patch` (applied in `~/Documents/AgenticAI/tokenwing/src/tokenwing-dev`, backups `*.pre-skip`).

**Rule (decode words only, NOT exact):** when a layer runs, a routed expert whose read has not landed yet and whose share of the
token's routing weight is below `MOE_STREAM_SKIP_BELOW` is left out (it gets an all-zero slice, so the matmul never waits
for it). The other experts' weights are scaled up so the sum stays the router's. The top-weighted expert is never left out.
With `MOE_STREAM_SKIP_CANCEL=1` the read of a left-out expert is cancelled too, so it costs no SSD time. That is where the
speed comes from: Flint reads ~128 MB per word and the SSD gives ~2 GB/s.

Unset, both variables leave TokenWing exact (default).

## Results (3 coding prompts, 128 tokens; best CPU settings + ridge correction; `predict/speed.sh`, `predict/agree.sh`)

Agreement = teacher-forced top-1 agreement with the exact answers (`predict/tfagree.py`): the exact answer is fed one token
at a time as decode calls and the setting's greedy token is compared. The exact setting scores 96.6% (tokenizer round trip and
float noise), so that is the ceiling.

| Setting | decode tok/s | agreement | experts left out | routing weight left out |
|---|---|---|---|---|
| exact (correction) | 12.6 (earlier runs 12.1–12.5) | 96.6% | 0 | 0 |
| skip 0.1, reads kept | 13.2–13.5 | 95.3% | 7.2% | 3.0% |
| skip 0.2, reads kept | 14.3 | 90.8% | | |
| **skip 0.1 + cancel** | **15.2** | **95.0%** | 8.3% | 3.5% |
| skip 0.15 + cancel | 17.6 | 91.9% | | |
| skip 0.2 + cancel | 19.8 | 89.5% | 18.8% | 12.2% |
| skip 0.2 + cancel + keep started (`MOE_STREAM_SKIP_KEEP_STARTED=1`) | 16.7 | 93.7% | 9.4% | 5.5% |
| skip 0.3 + cancel + keep started | 15.8 | | 10.4% | 6.2% |

Keep-started (a read an I/O thread has already begun is waited for, only queued reads are left out) sits ~0.5 points above
the plain curve at the same speed: within the noise of 381 tokens (±1.2 points), so not a clear win.
| old MLX approx engine (substitution), for reference | 32.5–33.3 | 72–74% (MLX harness) | | |

All runs peak at ~11.4 GiB wired memory (under memguard); answers stay coherent at 0.2. Approximate answers are not exactly
repeatable run to run (what is left out depends on read timing).

## Use

```bash
MOE_STREAM_SKIP_BELOW=0.1 MOE_STREAM_SKIP_CANCEL=1 zsh predict/speed.sh NAME --moe-stream-pred-shared 1 --moe-stream-correction results/predict-flint-20261116/flint.correction
MOE_STREAM_SKIP_BELOW=0.1 MOE_STREAM_SKIP_CANCEL=1 zsh predict/agree.sh NAME
```
