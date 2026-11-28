# Flint 40B on TokenWing for the Tool Harness: diagnostics, 2026-11-17

Launcher: `bench/moe-stream/run-flint-harness.sh` (CPU build, memguard, skip-below 0.1 + cancel, thinking cap 1024, ctx 32768).
Model: flint-UD-Q4_K_XL (Q4, per the no-Q3 rule), build b1-5387a0b, 1 slot, 47 streamed layers x 112 slots (9.89 GiB of pools).
Start-up read-back check: 47/47 layers verified against the file checksums (0.36 GB in 0.67 s).

| Probe | Prompt tokens | Reading tok/s | Written tokens | Writing tok/s | Expert hit rate | Stall per word |
|---|---|---|---|---|---|---|
| 966-token prompt, 128 out, no cache | 966 | 24.3 | 128 | 12.0 | 69.3% | 27.8 ms |
| short chat question (reasoning on) | 14 | 12.2 | 306 | 15.4 | 93.8% | 18.2 ms |

- Approximate decode: 6.54% of routed expert pairs left out, 2.75% of routing weight per layer-word, every skipped read cancelled.
- Reasoning: 834 characters of thinking before a 3-line answer (the cap was not hit).
- Memory (memguard, last runs): peak wired 11.76 GiB, lowest reclaimable 0.65 GiB; limit 12.5 GiB.
- Quality note: the chat answer named made-up crafts ("Chilakata", "Kaithi"), so the site must use the
  researched notes (`specs/research-notes.md`), not Flint's memory.

`probe.json` and `metrics.txt` hold the raw numbers; `server.log` is the full server log.
