# Memory-bandwidth check and speculative decoding (2026-11-24)

Flint UD-Q4_K_XL, CPU build, exact (SKIP=0), ~10.2k context, 3 replies x 128 tokens.

CPU read bandwidth on this M4 (bwtest/bw.c, NEON sum): 1 P-core 67 GB/s, 4 P-cores 73 GB/s, all 10 cores 110 GB/s.
TokenWing matvec kernels (test-backend-ops perf, 4096x14336, n=1, 10 threads): Q4_K 104 GB/s, Q8_0 102, F16 97, Q6_K 94.

Per decode token (config H): ~130 ms = ~43 ms stall on SSD expert reads (175-190 MiB/token, hit rate ~90%) + ~85 ms CPU.
Data the token needs from RAM: ~2.85 GB -> 22 GB/s, about 19% of 120 GB/s. Floor at 104 GB/s: ~27 ms.
SSD floor: ~185 MiB at ~2 GB/s = ~95 ms, so even with free CPU work exact Flint stays <= ~10.5 tok/s (~25% of RAM bandwidth).

| Config | tok/s | note |
|---|---|---|
| H (f16 KV, fused, 8 threads), 2026-11-23 | 7.51 | baseline |
| M = H + ngram-mod drafting | 7.66 | no draft ever made (needs a 48-token match) |
| S = H + ngram-simple drafting (n-max 8) | 7.51 | 8 drafts in 384 tokens, 2 accepted: answers paraphrase, they do not copy |
