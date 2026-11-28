# Expert-read stall on Flint, 2026-11-25

`predict/stall.sh NAME [flags]`: Flint with its serving settings (new f16 attention kernel, fused CPU steps, 8 threads,
approximate SKIP=0.1), 3 coding prompts x 256 tokens, short context. Each row is the mean decode speed, then the expert
stream's line per prompt (hit rate, misses, MiB read, stall = time spent waiting for reads, per decode token).

| run | change | tok/s | hit rate | misses/token | MiB read/token | stall ms/token |
|---|---|---|---|---|---|---|
| base | as served | 13.37 | 88% | 27-29 | 125-130 | 35-39 |
| base2 | same, after freeing 4 GB of other RAM | 13.13 | 86-89% | 27-32 | 127-138 | 35-39 |
| io4 / io6 | 4 / 6 read threads | 11.97 / 10.76 | 87% | 29-31 | 139-160 | 42-54 |
| gate | `--moe-stream-guess-gate 1` | 12.75 | 87-88% | 27-30 | 119-127 | 37-42 |
| cap1 | `--moe-stream-guess-cap 1` | 11.49 | 85% | 32-33 | 146-155 | 46-50 |
| la1 | lookahead 1 | 13.68 | 88-89% | 26-29 | 115-118 | 36-37 |
| **rf05** | **`--moe-stream-ram-free 512M`** | **15.42** | **90-92%** | **20-24** | **99-104** | **23-26** |
| rf05 + page cache | expert reads through the macOS file cache | 1.75 | 92-93% | 21-24 | 129-139 | 8-11 |
| hk48 | rf05 + `MOE_STREAM_HOT_KEEP=48` | 15.25 | 90-92% | 19-24 | 100 | 24-25 |
| hl256 | rf05 + `--moe-stream-evict-halflife 256` | 13.37 | 89-92% | 21-26 | 101-120 | 25-29 |
| la1rf | rf05 + lookahead 1 | 15.63 | 90-92% | 21-25 | 85-99 | 25-30 |

## What mattered

- **The slots were being given back.** With the default 1.5 GB kept free, the server's RAM guard found itself
  ~400 MB short on every prompt call (16 GB Mac: 11.6 GiB wired pools + macOS leave ~1.1 GB free) and switched off a few
  expert slots per layer each time, never getting them back: 112 -> 78 slots per layer after 7 requests. A long-running
  Flint kept shrinking its cache. `--moe-stream-ram-free 512M` keeps all 112 on: +15%, stall 36 -> 25 ms/token.
  Safety is unchanged: memguard still kills above 12.5 GiB wired or below 0.25 GiB reclaimable; the runs peaked at
  11.63 GiB wired with 0.77-0.81 GiB reclaimable, and the guard still gives slots back if other programs need RAM.
  Same numbers out (slots change speed only).
- **More parallel reads hurt.** The SSD is already busy most of the token; extra threads only issue more guessed reads
  that compete with the needed ones.
- **The macOS file cache as a second expert cache is a trap.** Stall fell to ~9 ms, but the cache pushed the server's own
  memory (KV cache, weights, buffers) into the compressor and swap (+1.6 GB swapped out), and decode fell to 1.75 tok/s.
  Reverted; reads stay F_NOCACHE.
- Guess gating, guess caps, a longer usage memory and hot-keep did not help; lookahead 1 is within noise.

## Where the time goes now (short context, 15.4 tok/s = 65 ms/token)

~25 ms waiting for ~21 expert reads (each ~1.8 MB, ~1.2 ms), ~40 ms computing. More slots would cut the wait but the
pools are wired memory and already at the safe limit for this Mac (see memory notes on the two kernel panics).

## The four ideas, checked (batch2.txt, batch3.txt; all with `--moe-stream-ram-free 512M`)

Runs swing by about ±1 tok/s, and the first half of batch2 (pm4 … la4) overlapped a disk scan, so only repeated
results count.

| idea | runs | tok/s | verdict |
|---|---|---|---|
| current setting | rf05, r1base, r2base | 15.42, 15.32, 15.03 | keep |
| **better prediction**: 4 guesses per layer instead of 6 | pm4 | 15.49 (more misses, fewer reads) | no gain |
| 8 ranks guessed (`--moe-stream-guess-top 8`) | gt8 | 14.32 (hit rate 94.6%, but more reads) | no gain |
| guess limits (`--moe-stream-guess-inflight 2`, `--moe-stream-prefetch-inflight 4`) | gi2, pi4 | 11.99, 15.44 | no gain |
| **earlier reads**: lookahead 3 | la3, r1la3, r2la3 | 15.78, 14.75, 14.91 | no gain |
| lookahead 4 | la4 | 12.11 | worse |
| guess handed to a helper early (`--moe-stream-needed-early 1`) | ne1 | 14.27 | no gain |
| **more slots**: 118 per layer | s118, r1s118, r2s118 | 16.33, 9.51, 10.56 | unstable: 12.1-12.2 GiB wired, the Mac is at its limit and slows down |
| 118 slots + 16k context (frees ~0.4 GB of cache) | s118c16 | 14.51 | no gain |
| 120 per layer | s120 | 14.21 (12.19 GiB wired) | no |
| **parallel reads**: 1 / 3 read threads | io1, io3 | 13.37, 15.61 | 2 or 3 the same; 1, 4, 6 worse |

The guess settings trade misses against wasted reads on an SSD that is already busy most of each token, so they move
the stall around without cutting it. The 3.2 GB outside the expert pools is mostly the 1.67 GB of weights that must
stay in RAM and the KV cache / compute buffers; freeing part of it would allow a few more slots, but more wired memory
than ~11.6 GiB makes this 16 GB Mac slow down (and the 12.5 GiB memguard limit is close). The served setting stays:
112 slots, 0.5 GB kept free, 2 read threads, lookahead 2: ~15 tok/s.
