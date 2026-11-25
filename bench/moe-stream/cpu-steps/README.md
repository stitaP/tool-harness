# Per-layer CPU steps: where decode time goes, and the f16 GQA attention kernel (2026-11-24)

Flint UD-Q4_K_XL on TokenWing flint-dev (CPU build), exact (no skip), 10.2k context, 8 threads, f16 KV, fused CPU steps.

## Profile (GGML_PROFILE_HANDOFF=1, per decode token, 140 ms)
| step | ms |
|---|---|
| FLASH_ATTN_EXT (49 calls; the 14 full-context layers ~3.1 ms each) | 53.8 |
| MUL_MAT_ID (experts; mostly waiting for SSD reads inside the gate step) | 51.5 |
| MUL_MAT (481, near memory speed) | 28.2 |
| everything else | ~6 |

## The rewrite (ggml/src/ggml-cpu/ops.cpp, `ggml_compute_forward_flash_attn_ext_f16_gqa`, on with --moe-stream-cpu-fa 1)
The per-row kernel walked the cache once per q head (8x per KV row), one position at a time with fp16 accumulators.
The new decode path takes all 8 q heads of a KV head through each K/V row together in blocks of 64 rows: K/V converted
to f32 once, f32 accumulators in registers, one softmax step per block with the vector expf; work split into 4 pieces per
thread taken dynamically (the efficiency cores no longer set the pace). Masked rows are never read; sinks supported.

Kernel test (../../../../AgenticAI/tokenwing/fatest, server layout, 8 threads, persistent pool):
full 8.5k context 3345 -> 645 us, sliding window 324 -> 45 us; error vs double 6e-3 -> 6e-7.
In the server (GGML_FA_F16_GQA_CHECK=1, 1127 calls): old kernel median error 1.6e-3, max 7e-2; new 3.4e-7, max 1.2e-5.

## Result at 10k context (prof.py, same context restored from a saved slot)
| setup | tok/s | ms/token |
|---|---|---|
| old kernel, 8 threads | 7.45 | 133 |
| new kernel, 8 threads | 9.68 | 102.5 |
| new kernel, 6 threads | 8.80 | 113 |
| new kernel, 7 threads + 3 readers | 9.37 | 106 |

Attention per token 53.8 -> 20.4 ms (with the profiler on). The token is now paced by the SSD: ~185 MiB of experts per
token at ~1.8 GB/s is ~100 ms. RAM bandwidth use ~2.85 GB/token -> 28 GB/s, ~23% of 120 GB/s (was ~19%).

Teacher-forced agreement with the recorded exact answers: old 96.59%, new 95.28% (6 near-tie flips of 381 tokens, 2 with
larger margins); the recorded answers carry the old kernel's fp16 errors, which the in-server check above measures.
(-ctk f32 -ctv f32 gave probabilities identical to the f16 run in this build, so it is not a usable f32 reference.)
