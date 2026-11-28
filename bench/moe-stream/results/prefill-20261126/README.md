# Flint tuning, 2026-11-26: prompt batches, disk prompt cache, q8_0 KV cache, ngram speculation

- **Setup:** Flint UD-Q4_K_XL on the TokenWing CPU build, 16 GB M4 Mac mini.
- **Settings:** serving settings (run-flint-harness.sh), under memguard, nothing else running.
- **Tools:** `predict/prefill.py` (new: fresh prompt, chat switching, agent-style edit) and `predict/stall.sh` (decode).
- **Raw data:** `prefill.jsonl`, `srv-*.log` and `memguard-*.log` here, plus `../kvq8-20261126/`.

## 1. Bigger prompt batches: adopted (`-ub 2048 -b 2048`)

Fresh prompt of 3,568 tokens (agent source code), cache off:

| batch (-ub) | prompt tok/s | time | peak wired | expert slots |
|---|---|---|---|---|
| 512 (old) | 22.84 | 156 s | 11.74 GiB | 112 |
| 1024 | 27.81 | 128 s | 11.65 GiB | 112 |
| **2048** | **32.61, 32.39** | **109–110 s** | 11.59–11.61 GiB | **112** |
| 4096 | 35.60 | 100 s | 11.59 GiB | **107**: the RAM guard gave back 5 per layer for the 854 MiB work buffer |

- **Gain:** 2048 is +43% prompt reading with no slot loss.
- **Why not 4096:** it reads faster, but slots given back never return, and that costs decode speed for the rest of the server's life (stall-20261125).

## 2. Prompt cache across sessions: adopted (`--cache-disk`, plus X-Conversation-Id from the harness)

The agent pattern: chat A (2,649 tokens), then chat B, then chat A again with one more message.

| setting | going back to chat A |
|---|---|
| no cache (old: `--cache-ram 0`) | read 2,643 tokens again, **85.7 s** |
| `--cache-disk` + X-Conversation-Id | read **9** tokens, **1.5 s** |

- **What it is:** TokenWing's `--cache-disk` writes each chat's state after a reply (about 70 KB per token: a 20k-token chat is about 1.4 GB). It restores that state when the same X-Conversation-Id comes back.
- **Harness change:** the harness now sends the agent session id as `X-Conversation-Id`, to local servers only (`ChatRequest.conversation`, openai.ts).
- **Serve script:** `--cache-disk ~/Documents/AgenticAI/tokenwing/cache-disk --cache-disk-gb 12`. The oldest states are deleted first, and 55 GB of disk is free.

## 3. q8_0 KV cache: not adopted

Decode, 3 coding prompts × 256 tokens, short context:

| run | tok/s | peak wired |
|---|---|---|
| f16 KV, 112 slots | 14.27 | 11.55 GiB |
| q8_0 KV, 112 slots | 14.06 | 11.53 GiB |
| q8_0 KV, 118 slots | 14.14 | **12.04 GiB** (past the ~11.6 GiB this Mac stays fast at) |

- **Result:** no gain. The KV cache is small at agent context lengths, so q8_0 frees too little.
- **Kernel:** the fast grouped attention kernel (`--moe-stream-cpu-fa 1`) is written for f16 KV.

## 4. Speculation: ngram (no draft model) works on edit tasks; opt-in only (`SPEC=1`)

- **Why no draft model:** none on disk shares Flint's tokenizer, and a download needs the owner's approval.
- **What ngram does:** TokenWing's `--spec-type ngram-simple` guesses the next tokens from text already in the prompt or answer, so it costs nothing extra to load.
- **Test:** an agent-style edit ("return this file with a comment above each export"), 600 tokens, exact mode (SKIP=0), each run twice:

| run | tok/s | drafts / accepted |
|---|---|---|
| plain | 5.52, 6.41 | – |
| ngram (n 6, m 8, max 8) | 8.44, 7.47 | 120 / 45 |

- **Speed:** about +33% (7.96 vs 5.97 tok/s mean).
- **Output:** each mode repeats exactly run to run, but the two modes differ from each other after ~150 tokens of thinking. The batched check of drafted tokens changes float rounding, and a near-tie token flipped. Both answers are reasonable, but "identical answers" does not hold.
- **Decision:** opt-in for now (`SPEC=1 zsh run-flint-harness.sh`). Before making it the default, run `predict/agree.sh` with it on to measure agreement against exact decoding.
- **Approximate mode:** in the served approximate mode (SKIP=0.1) runs are not repeatable at all, because the skip depends on read timing. Speed swung 5.6–9.0 tok/s with and without ngram, so measure speculation in exact mode only.
- **Draft models:** speculation with a real draft model remains research. Checking k drafted tokens needs the experts of all k tokens, and this Mac is SSD-bound.
