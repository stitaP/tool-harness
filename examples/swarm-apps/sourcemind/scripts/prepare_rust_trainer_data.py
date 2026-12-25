"""Prepare pre-tokenized balanced SFT JSONL for Rust_Trainer from train.jsonl & valid.jsonl."""

import json
import os
import random
from collections import defaultdict
from transformers import AutoTokenizer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL_DIR = os.path.join(ROOT, "models", "Qwen3.5-4B")
TRAIN_IN = os.path.join(ROOT, "data", "training", "moe_experiments", "train.jsonl")
VALID_IN = os.path.join(ROOT, "data", "training", "moe_experiments", "valid.jsonl")
OUT_PATH = os.path.join(ROOT, "data", "training", "moe_experiments", "rust_trainer_sft.jsonl")

MAX_SEQ_LEN = 1024

# Balanced caps per category for ~75 min CPU/AMX run (~450 train + 40 heldout).
TRAIN_QUOTAS = {
    "rag_refusal": 45,
    "rag_xql_ascs": 90,
    "direct_xql_ascs": 90,
    "rag_func": 70,
    "rag_guide": 65,
    "plasma_json": 45,
    "doc_qa": 45,
}
HELD_QUOTAS = {
    "rag_refusal": 4,
    "rag_xql_ascs": 8,
    "direct_xql_ascs": 8,
    "rag_func": 6,
    "rag_guide": 6,
    "plasma_json": 4,
    "doc_qa": 4,
}


def classify(ex: dict) -> str:
    sys = ex["messages"][0]["content"]
    usr = ex["messages"][1]["content"]
    ans = ex["messages"][2]["content"]
    if "SourceMind" in sys:
        if "do not contain enough information" in ans:
            return "rag_refusal"
        if any(tag in ans for tag in ("<xql:", "<Query", "<ascs:", "<env:Envelope", "<Discover", "<Execute")):
            return "rag_xql_ascs"
        if "Function Reference Guide" in usr and "Syntax" in ans:
            return "rag_func"
        return "rag_guide"
    if "AnalyticServer XQL" in sys:
        return "direct_xql_ascs"
    if "Plasma assistant" in sys:
        return "plasma_json"
    return "doc_qa"


def tokenize_split(path: str, tok, split_name: str, quotas: dict[str, int], rng: random.Random) -> list[dict]:
    buckets: dict[str, list[dict]] = defaultdict(list)
    with open(path) as f:
        for idx, line in enumerate(f):
            ex = json.loads(line)
            msgs = ex["messages"]
            p_str = tok.apply_chat_template(msgs[:-1], tokenize=False, add_generation_prompt=True, enable_thinking=False)
            f_str = tok.apply_chat_template(msgs, tokenize=False, enable_thinking=False)
            p_ids = tok.encode(p_str, add_special_tokens=False)
            f_ids = tok.encode(f_str, add_special_tokens=False)
            if not f_ids[: len(p_ids)] == p_ids:
                continue
            r_ids = f_ids[len(p_ids) :]
            if not r_ids or len(f_ids) > MAX_SEQ_LEN:
                continue
            cat = classify(ex)
            buckets[cat].append(
                {
                    "id": f"{split_name}_{cat}_{idx}",
                    "confirmed": True,
                    "split": split_name,
                    "skill": cat,
                    "prompt_ids": p_ids,
                    "response_ids": r_ids,
                }
            )

    selected = []
    for cat, cap in quotas.items():
        items = buckets[cat]
        rng.shuffle(items)
        chosen = items[:cap]
        selected.extend(chosen)
        toks = sum(len(x["prompt_ids"]) + len(x["response_ids"]) for x in chosen)
        print(f"  {split_name:7s} {cat:16s}: {len(chosen):3d}/{len(items):3d} ({toks:6d} toks)")
    rng.shuffle(selected)
    return selected


def main():
    rng = random.Random(42)
    tok = AutoTokenizer.from_pretrained(MODEL_DIR)
    train_rows = tokenize_split(TRAIN_IN, tok, "train", TRAIN_QUOTAS, rng)
    held_rows = tokenize_split(VALID_IN, tok, "heldout", HELD_QUOTAS, rng)
    all_rows = train_rows + held_rows
    with open(OUT_PATH, "w") as f:
        for r in all_rows:
            f.write(json.dumps(r) + "\n")
    tr_toks = sum(len(x["prompt_ids"]) + len(x["response_ids"]) for x in train_rows)
    he_toks = sum(len(x["prompt_ids"]) + len(x["response_ids"]) for x in held_rows)
    print(f"Wrote {len(train_rows)} train ({tr_toks} toks) + {len(held_rows)} heldout ({he_toks} toks) -> {OUT_PATH}")


if __name__ == "__main__":
    main()
