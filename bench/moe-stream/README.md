# moestream — SSD-streamed MoE experts for MLX (plan P1–P4)

Runs MoE models that are larger than RAM (Qwen3-Coder-Next 80B-A3B on a 16 GB Mac) by keeping only
a cache of experts per layer in GPU memory and reading the rest from the SSD.

## Wing engine (default) — exact streaming with look-ahead, served to ToolHarness

Our own MLX take on the ideas behind SSD expert-streaming engines such as TokenWing (Run My AI), rebuilt for
Apple Silicon's unified memory (no VRAM tier, no PCIe copies, no CUDA/AVX kernels).

```bash
bash run-wing.sh            # OpenAI API on :8090; ToolHarness is pointed at it (model "default_model")
bash run-wing.sh profile    # once: learn hot coding experts → coding-profile.json (preloaded and pinned from then on)
bash run-wing.sh bench      # decode tok/s, hit rate, guess precision, SSD GB → results.jsonl
LOOKAHEAD=0 bash run-wing.sh bench    # compare without look-ahead
bash run-wing.sh test       # 20 tests on a tiny model, ~10 s
```

| Idea | How it works here (`moestream/wing.py`) |
|---|---|
| Exact routing | Every expert the router picks is computed with its own weights: logits equal stock mlx-lm (tested). No substitution, no top-k cut. |
| Zero-copy reads | Slots are allocated once per layer; `preadv` reads each expert from the original MLX safetensors straight into its slot's Metal buffer (NumPy view, `F_NOCACHE`). No repack, no second copy on disk. Checked at start-up. |
| Look-ahead guesses | At layer N the routers of layers N+1 and N+2 run on layer N's input; their top-k is read while layer N computes. Evaluated in the same sync as layer N's routing (one GPU sync per layer). |
| Needed first | One priority queue: experts needed now → guesses for N+1 → guesses for N+2. A queued guess its layer does not need is dropped; one it needs is promoted. |
| Cache policy | LFU, counts halved every 64 tokens; an unused guess is evicted before a used expert; the current layer's experts, pinned experts and slots being read are never evicted. A guess never evicts a clearly hotter expert. |
| Layer-major prompts | A prompt runs each layer once for all its tokens. If it needs more experts than there are slots, they run in chunks and the next chunk is read while the current one computes. `--prefill-step-size 8192` keeps prompts in few passes. |
| Serving | `moestream serve` wraps mlx-lm's OpenAI server (chat completions, streaming, tool calls, prompt cache), one sequence at a time; any model name maps to the streamed model. Cache stats are logged every 30 s. |

Settings for the M4 Mac mini (16 GB, 256 GB SSD): `WIRED_MB=12288` (the script raises `iogpu.wired_limit_mb`, asks for
your password), `CAPACITY=auto` (fills what is left after the resident weights and a 1.5 GB reserve), `IO_THREADS=4`
(P0: this SSD peaks at queue depth 2–8), `LOOKAHEAD=2`.

What to expect: the speed is set by the SSD (≈2.4 GB/s random) and the hit rate. At 4 bits an expert is ≈1.8 MB and a
token routes 480 of them; with ≈20% of experts cached, every 100 misses per token cost ≈75 ms of reads, so the hit rate
and the share of misses that land early (look-ahead) decide tok/s. A long new prompt touches nearly every expert
once (≈35 GB of uncached experts at 4 bits ≈ 15 s); mlx-lm's prompt cache avoids re-reading the unchanged prefix of an agent conversation.
On the synthetic 48-layer, 512-expert test model, look-ahead raised the hit rate from 30% to 73% at 100 slots.
Real numbers come from `bash run-wing.sh bench` on the Mac.

The older engine (`--engine approx`, `moestream/engine.py`) is kept for comparison: it substitutes cached experts
for missing ones (faster, but not exact).

| Part (PLAN.md §3) | Status |
|---|---|
| 2. Streaming loader — experts read straight from the MLX safetensors (no repack), parallel `preadv`, no OS page cache | done (wing: zero copy into slots) |
| 3. LFU-with-decay cache, pinned hot set, coding profile record/preload | done |
| 4. Router look-ahead prefetch (layers N+1, N+2), priority reads, stale-guess drop | done (wing) |
| 5. Cache-aware routing — a missing expert is replaced by the best *cached* candidate; coverage is measured | done (approx engine) |
| 7. Exact layer-major prefill, chunked when a prompt needs more experts than slots; prompt cache via server | done |
| OpenAI-compatible server for ToolHarness | done (`serve`) |
| 1. Mixed-precision repack (2-bit cold experts) · 6. speculative decoding | next |

Correctness (tests/, tiny Qwen3-Next): the wing engine's logits equal stock mlx-lm for every prompt and decode step
with 6 of 16 experts cached, with and without look-ahead, with chunked prompts (5 slots), with bfloat16 scales, and
under mlx-lm's own `generate_step`; the server answers chat completions and streams deterministically.

## Setup (once)

```bash
cd ~/Documents/GitHub/tool-harness/bench/moe-stream
python3 -m venv .venv && source .venv/bin/activate
pip install -U mlx mlx-lm huggingface_hub pytest
python -m pytest tests -q                    # 20 tests, about 10 seconds
```

## Benchmark (close other GPU apps first; ~45 GB download the first time)

```bash
sudo sysctl iogpu.wired_limit_mb=12288      # until reboot; lets the GPU use 12 GB
python -m moestream bench --model mlx-community/Qwen3-Coder-Next-4bit --save-profile coding-profile.json
python -m moestream sweep --model mlx-community/Qwen3-Coder-Next-4bit --profile coding-profile.json --extras 0,3,6,10
python -m moestream chat  --model mlx-community/Qwen3-Coder-Next-4bit --profile coding-profile.json "Write a CSV parser in Python"
```

Every run prints decode tok/s, hit rate, substituted/dropped share, **coverage** (share of the router's
top-k weight that actually ran — 100% = exact model) and SSD GB read, and appends a row to `results.jsonl`.

## GGUF route: `ggufcache.py` + llama.cpp (for the unsloth UD-IQ2_XXS download)

llama.cpp has no hook that reports which experts a token uses, so the cache runs as a separate process next to an
unmodified `llama-server`. Both memory-map the same GGUF, so they share the page cache.

- **Cache:** learns which (layer, expert) slices are used and keeps the hottest ones pinned in RAM (`mlock`) within a budget. Scores are LFU with decay, re-planned every 30 s.
- **Prefetch:** polls page residency (`mincore`, every 50 ms). When llama-server starts faulting in an expert, the whole expert (its gate, up and down weights) is read in one large parallel read instead of page by page.
- **Profile:** the learned scores are saved, so the next start reads and pins the hot set before the first token.

```bash
bash run-gguf-2bit.sh            # cache + llama-server (--cpu-moe, --no-warmup), OpenAI API on :8081
bash run-gguf-2bit.sh bench      # 2nd Terminal; run twice (the 2nd run uses the learned cache)
bash run-gguf-2bit.sh status
```
Tests: `python -m pytest tests -q` (12 tests, including 5 for ggufcache on a synthetic MoE GGUF).
Not done yet: per-token next-layer expert prediction. It needs a small llama.cpp patch that exports the router's top-k.

### Speed settings for the 80B on a 16 GB Mac (measured 4 Oct 2026, M4 Mac mini)

The full Qwen3-Coder-Next is larger than RAM even at its smallest quantization (UD-TQ1_0 is 18.9 GB; this machine has
17.2 GB), so experts always stream from the SSD and speed is bounded by it. Fewer experts per token means less to read:

```bash
EXPERTS=8 bash run-gguf-2bit.sh      # experts per token (model default 10)
LLAMA_EXTRA="--n-cpu-moe 40" bash run-gguf-2bit.sh   # pass extra llama-server flags
```

| `EXPERTS` | decode, mean | best | quality check (`is_prime` with docstring, temperature 0) |
|---|---|---|---|
| 10 (default) | 1.69 tok/s | 2.02 | correct |
| 8 | 2.21 tok/s | 2.27 | identical output to 10 |
| 6 | 2.89 tok/s | 3.09 | not yet checked |

A larger pinned cache does not help: `PIN_GB=8` measured 0.72 tok/s vs 1.44 at `PIN_GB=4` (it starves macOS's own page
cache). Threads 4 vs 6 made no difference. For tens of tokens per second the model has to fit in RAM — e.g. an
expert-pruned build such as Qwen3-Coder-Next-REAP-40B-A3B (i1-IQ2_XXS, 10.9 GB) run like the 30B with
`agent/scripts/start-local.mjs`.

