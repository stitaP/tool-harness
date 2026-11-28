"""Writing and prompt speed of a running OpenAI-compatible llama-server: 3 coding prompts x N tokens (server timings)."""
import json, sys, urllib.request
port, n = int(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 256
P = ["Write a Python function that parses a CSV file into a list of dicts, with a docstring and type hints.",
     "Explain the difference between a mutex and a semaphore, then show a short C example of each.",
     "Write a TypeScript function that debounces another function, with a usage example."]
dec, pr = [], []
for p in P:
    b = json.dumps({"messages": [{"role": "user", "content": p}], "max_tokens": n, "temperature": 0, "seed": 1, "cache_prompt": False}).encode()
    j = json.loads(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/v1/chat/completions", b, {"content-type": "application/json"}), timeout=3600).read())
    t = j["timings"]; dec.append(t["predicted_per_second"]); pr.append(t["prompt_per_second"])
    print(f"  {t['predicted_n']} tokens at {t['predicted_per_second']:.2f} tok/s (prompt {t['prompt_n']} at {t['prompt_per_second']:.1f})", flush=True)
print(f"MEAN decode {sum(dec)/len(dec):.2f} tok/s")
