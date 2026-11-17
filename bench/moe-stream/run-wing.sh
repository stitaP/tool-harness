#!/usr/bin/env bash
# Exact SSD-streamed MoE on MLX ("wing" engine) for the 16 GB M4 Mac mini, served to ToolHarness.
#
#   bash run-wing.sh            # OpenAI API on :8090 and point ToolHarness at it (Ctrl-C stops)
#   bash run-wing.sh bench      # decode benchmark on coding prompts → results.jsonl
#   bash run-wing.sh profile    # learn the hot coding experts → coding-profile.json (used from then on)
#   bash run-wing.sh chat "Write a CSV parser in Python"
#   bash run-wing.sh test       # unit tests (tiny model, a few seconds)
#
# Settings (environment variables):
#   MODEL=mlx-community/Qwen3-Coder-Next-4bit   any MLX MoE with SwitchGLU experts (Qwen3-Next, Qwen3-MoE, ...)
#   WIRED_MB=12288      GPU memory limit to ask macOS for (16 GB Mac: 12288 leaves ~4 GB for macOS)
#   CAPACITY=auto       expert slots per layer (auto = what fits in WIRED_MB)
#   LOOKAHEAD=2         layers ahead whose experts are guessed and read early (0 = off)
#   IO_THREADS=4        parallel SSD reads (P0: the 256 GB SSD peaks at queue depth 2-8)
#   PORT=8090  CTX=65536 (context told to ToolHarness)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE"
MODE="${1:-serve}"; shift || true
MODEL="${MODEL:-mlx-community/Qwen3-Coder-Next-4bit}"
WIRED_MB="${WIRED_MB:-12288}"; CAPACITY="${CAPACITY:-auto}"; LOOKAHEAD="${LOOKAHEAD:-2}"; IO_THREADS="${IO_THREADS:-4}"
PORT="${PORT:-8090}"; CTX="${CTX:-65536}"
PROFILE_FILE="$HERE/coding-profile.json"
say() { printf '\n=== %s  %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { echo "error: $*" >&2; exit 1; }

[[ "$(uname -s)" == "Darwin" ]] || [[ "$MODE" == "test" ]] || die "this script is for macOS on Apple Silicon"

# ── Python environment (once) ──
if [[ ! -x .venv/bin/python ]]; then
  say "creating .venv (mlx, mlx-lm, huggingface_hub, pytest)"
  python3 -m venv .venv
  .venv/bin/pip install -q -U pip mlx mlx-lm huggingface_hub pytest
fi
PY="$HERE/.venv/bin/python"
[[ "$MODE" == "test" ]] && exec "$PY" -m pytest tests -q

# ── GPU memory limit: the expert cache lives in GPU memory ──
cur="$(sysctl -n iogpu.wired_limit_mb 2>/dev/null || echo 0)"
if [[ "$cur" -lt "$WIRED_MB" ]]; then
  say "raising the GPU memory limit to $WIRED_MB MB (until reboot; needs your password)"
  sudo sysctl iogpu.wired_limit_mb="$WIRED_MB" >/dev/null || die "could not set iogpu.wired_limit_mb (run: sudo sysctl iogpu.wired_limit_mb=$WIRED_MB)"
fi
BUDGET_GB="$(python3 -c "print(round($WIRED_MB*1048576/1e9, 2))")"

# ── disk: the model is read in place from the Hugging Face cache (no repack, no second copy) ──
free_gb="$(df -g "$HOME" | awk 'NR==2 {print $4}')"
echo "free disk: ${free_gb} GB (Qwen3-Coder-Next 4-bit needs ~45 GB the first time)"

common=(--model "$MODEL" --capacity "$CAPACITY" --budget-gb "$BUDGET_GB" --lookahead "$LOOKAHEAD" --io-threads "$IO_THREADS")
[[ -f "$PROFILE_FILE" ]] && common+=(--profile "$PROFILE_FILE") && echo "preloading hot experts from $(basename "$PROFILE_FILE")"

case "$MODE" in
  bench)   exec "$PY" -m moestream bench "${common[@]}" "$@" ;;
  profile) exec "$PY" -m moestream profile "${common[@]}" --out "$PROFILE_FILE" "$@" ;;
  chat)    exec "$PY" -m moestream chat "${common[@]}" "$@" ;;
  sweep)   exec "$PY" -m moestream sweep "${common[@]}" "$@" ;;
  serve)   ;;
  *) die "unknown mode: $MODE (serve | bench | profile | chat | sweep | test)" ;;
esac

# ── serve, then point ToolHarness at it ──
LOG="$HERE/results/wing-serve-$(date +%Y%m%d-%H%M%S).log"
mkdir -p "$HERE/results"
say "serving $MODEL on http://127.0.0.1:$PORT/v1 — log: $LOG"
"$PY" -m moestream serve "${common[@]}" --port "$PORT" "$@" >"$LOG" 2>&1 &
SRV=$!
trap 'say stopping; kill $SRV 2>/dev/null; wait $SRV 2>/dev/null' INT TERM EXIT
for _ in $(seq 1 900); do
  curl -sf "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break
  kill -0 $SRV 2>/dev/null || { tail -30 "$LOG"; die "the server stopped"; }
  sleep 1
done
grep -E "slots per layer|streamed model ready" "$LOG" || true

HARNESS="$HERE/../../agent/bin/harness.mjs"
if [[ -f "$HERE/../../agent/dist/cli/main.js" ]] && command -v node >/dev/null; then
  node "$HARNESS" model default_model --base-url "http://127.0.0.1:$PORT/v1" --provider openai >/dev/null
  node "$HARNESS" config set model.context_window "$CTX" >/dev/null
  node "$HARNESS" config set model.max_output_tokens 0 >/dev/null
  node "$HARNESS" config set model.request_timeout 1800 >/dev/null   # long prompts stream every expert once
  echo "ToolHarness now uses this server (model default_model, context $CTX)."
else
  echo "ToolHarness not built here — point any OpenAI client at http://127.0.0.1:$PORT/v1 (model: default_model)."
fi

say "speed check"
t0=$(date +%s.%N)
out="$(curl -s "http://127.0.0.1:$PORT/v1/chat/completions" -H 'content-type: application/json' \
  -d '{"messages":[{"role":"user","content":"Write a Python function that parses a CSV file into a list of dicts."}],"max_tokens":128,"temperature":0}')"
t1=$(date +%s.%N)
python3 -c "import json,sys; u=json.loads(sys.argv[1])['usage']; dt=$t1-$t0; print(f\"{u['completion_tokens']} tokens in {dt:.1f}s (incl. prompt) → {u['completion_tokens']/dt:.1f} tok/s\")" "$out" || echo "$out" | head -5
echo "cache stats are logged every 30 s: grep moestream $LOG"
echo "Leave this window open; Ctrl-C stops the server."
wait $SRV
