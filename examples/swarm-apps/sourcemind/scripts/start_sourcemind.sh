#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DEFAULT_GGUF="models/Qwen3-4B-GGUF/Qwen3-4B-Q8_0.gguf"
if [ -n "${1:-}" ]; then
  MODEL_PATH="$1"
elif [ -f "$DEFAULT_GGUF" ]; then
  MODEL_PATH="$DEFAULT_GGUF"
else
  MODEL_PATH="models/Qwen3.5-4B-sourcemind"
fi

LORA_PATH="${2:-${LORA_PATH:-}}"
LLM_PORT="${LLM_PORT:-8081}"
APP_PORT="${PORT:-4707}"
APP_HOST="${HOST:-127.0.0.1}"
RIE_SERVER_BIN="${RIE_SERVER_BIN:-/Users/prasu/Documents/GitHub/Rust_Interference_engine/target/release/rie-server}"

if [[ "$MODEL_PATH" == *.gguf ]]; then
  if [ ! -f "$MODEL_PATH" ]; then
    echo "GGUF model file not found: $MODEL_PATH" >&2
    exit 1
  fi
  if [ ! -x "$RIE_SERVER_BIN" ]; then
    echo "rie-server binary not found or not executable: $RIE_SERVER_BIN" >&2
    exit 1
  fi
  RIE_ARGS=(-m "$MODEL_PATH" --host 127.0.0.1 --port "$LLM_PORT" -c "${RIE_CTX_SIZE:-8192}" --kv "${RIE_KV:-q8_0}")
  if [ -n "$LORA_PATH" ]; then
    RIE_ARGS+=(--lora "$LORA_PATH")
  fi
  echo "Starting rie-server for $MODEL_PATH on 127.0.0.1:$LLM_PORT..."
  "$RIE_SERVER_BIN" "${RIE_ARGS[@]}" > sourcemind-llm.log 2>&1 &
  LLM_PID=$!
else
  if [ ! -d "$MODEL_PATH" ]; then
    echo "Model directory not found: $MODEL_PATH" >&2
    exit 1
  fi
  echo "Starting MLX OpenAI-compatible server for $MODEL_PATH on 127.0.0.1:$LLM_PORT..."
  .venv-ml/bin/mlx_lm.server \
    --model "$MODEL_PATH" \
    --host 127.0.0.1 \
    --port "$LLM_PORT" \
    --max-tokens 1400 \
    --temp 0.1 \
    --chat-template-args '{"enable_thinking":false}' \
    > sourcemind-llm.log 2>&1 &
  LLM_PID=$!
fi

cleanup() {
  kill "$LLM_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

for _ in $(seq 1 90); do
  if curl -sf "http://127.0.0.1:$LLM_PORT/health" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo "Starting SourceMind server on http://$APP_HOST:$APP_PORT (remote model=$MODEL_PATH)..."
SOURCEMIND_LLM_MODE=remote \
SOURCEMIND_LLM_ENDPOINT="http://127.0.0.1:$LLM_PORT/v1/chat/completions" \
SOURCEMIND_LLM_MODEL="$MODEL_PATH" \
node server.mjs --host "$APP_HOST" --port "$APP_PORT"
