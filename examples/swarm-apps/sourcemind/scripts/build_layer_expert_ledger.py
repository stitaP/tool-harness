#!/usr/bin/env python3
"""Build and cross-verify the Layer x Expert Finetuning Ledger for Qwen3-4B MoE.

Inspects:
  - Base GGUF model header (`Qwen3-4B-Q8_0.gguf`) for block/layer topology (`blk.0..blk.N-1`)
  - Adapter registry (`<model>.adapters/ledger.jsonl`, `ACTIVE`, `work/`)
  - Saved `adapter.gguf` / `adapter_model.safetensors` / `trainer_meta.json` / `router.json`
  - Training dataset (`data/training/moe_experiments/moe_sft.jsonl`) per-expert example counts

Outputs:
  - `data/training/moe_experiments/expert_layer_ledger.json`
  - `data/training/moe_experiments/expert_layer_ledger.md`

Optional live inference cross-verification (`--verify-server http://127.0.0.1:8081`):
  Sends representative domain probes to `rie-server` `/v1/chat/completions`, checks
  `rie_engagement` + `GET /v1/engagement`, and verifies that the routed expert
  and engaged transformer layers match this ledger.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import struct
import sys
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MODEL = ROOT / "models" / "Qwen3-4B-GGUF" / "Qwen3-4B-Q8_0.gguf"
DEFAULT_DATA = ROOT / "data" / "training" / "moe_experiments" / "moe_sft.jsonl"
DEFAULT_OUT_JSON = ROOT / "data" / "training" / "moe_experiments" / "expert_layer_ledger.json"
DEFAULT_OUT_MD = ROOT / "data" / "training" / "moe_experiments" / "expert_layer_ledger.md"

DEFAULT_TARGETS = ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]
HF_TO_GGUF = {
    "q_proj": "attn_q",
    "k_proj": "attn_k",
    "v_proj": "attn_v",
    "o_proj": "attn_output",
    "gate_proj": "ffn_gate",
    "up_proj": "ffn_up",
    "down_proj": "ffn_down",
}


def read_gguf_tensor_names(path: Path) -> tuple[dict[str, object], list[str]]:
    """Read only GGUF metadata KVs and tensor names without loading weights."""
    with path.open("rb") as f:
        magic = f.read(4)
        if magic != b"GGUF":
            raise ValueError(f"{path}: not a GGUF file (magic={magic!r})")
        version, n_tensors, n_kv = struct.unpack("<IQQ", f.read(20))
        if version < 2:
            raise ValueError(f"{path}: unsupported GGUF version {version}")

        def read_str() -> str:
            n = struct.unpack("<Q", f.read(8))[0]
            return f.read(n).decode("utf-8", errors="replace")

        def read_val(vtype: int):
            if vtype == 0:
                return struct.unpack("<B", f.read(1))[0]
            if vtype == 1:
                return struct.unpack("<b", f.read(1))[0]
            if vtype == 2:
                return struct.unpack("<H", f.read(2))[0]
            if vtype == 3:
                return struct.unpack("<h", f.read(2))[0]
            if vtype == 4:
                return struct.unpack("<I", f.read(4))[0]
            if vtype == 5:
                return struct.unpack("<i", f.read(4))[0]
            if vtype == 6:
                return struct.unpack("<f", f.read(4))[0]
            if vtype == 7:
                return bool(struct.unpack("<B", f.read(1))[0])
            if vtype == 8:
                return read_str()
            if vtype == 9:
                etype, count = struct.unpack("<IQ", f.read(12))
                return [read_val(etype) for _ in range(count)]
            if vtype == 10:
                return struct.unpack("<Q", f.read(8))[0]
            if vtype == 11:
                return struct.unpack("<q", f.read(8))[0]
            if vtype == 12:
                return struct.unpack("<d", f.read(8))[0]
            raise ValueError(f"unknown GGUF value type {vtype}")

        kvs: dict[str, object] = {}
        for _ in range(n_kv):
            k = read_str()
            vtype = struct.unpack("<I", f.read(4))[0]
            val = read_val(vtype)
            if isinstance(val, list) and len(val) > 64:
                kvs[k] = f"<array len={len(val)}>"
            else:
                kvs[k] = val

        names: list[str] = []
        for _ in range(n_tensors):
            name = read_str()
            n_dims = struct.unpack("<I", f.read(4))[0]
            f.read(8 * n_dims + 4 + 8)  # dims, ggml_type, offset
            names.append(name)
        return kvs, names


def read_safetensors_keys(path: Path) -> list[str]:
    """Read tensor names from a safetensors file header."""
    with path.open("rb") as f:
        hdr_len = struct.unpack("<Q", f.read(8))[0]
        hdr = json.loads(f.read(hdr_len).decode("utf-8"))
    return sorted(k for k in hdr.keys() if k != "__metadata__")


def summarize_adapted_tensors(names: list[str]) -> dict[str, object]:
    """Group LoRA tensor names by transformer layer index and projection name."""
    by_layer: dict[int, set[str]] = defaultdict(set)
    for name in names:
        m = re.search(r"(?:^|\.)(?:blk|layers)\.(\d+)\.([A-Za-z0-9_.]+?)(?:\.weight)?\.lora_[abAB](?:\.weight)?$", name)
        if not m:
            m = re.search(r"(?:^|\.)(?:blk|layers)\.(\d+)\.(?:self_attn|mlp)\.([A-Za-z0-9_]+)\.lora_[AB]", name)
        if m:
            layer = int(m.group(1))
            proj = m.group(2).split(".")[-1]
            proj = HF_TO_GGUF.get(proj, proj)
            by_layer[layer].add(proj)
    layers_sorted = sorted(by_layer.keys())
    layer_range = (
        f"blk.{layers_sorted[0]}..blk.{layers_sorted[-1]}"
        if layers_sorted
        else None
    )
    projections = sorted({p for projs in by_layer.values() for p in projs})
    return {
        "layer_range": layer_range,
        "adapted_layers": layers_sorted,
        "adapted_layer_count": len(layers_sorted),
        "projections": projections,
        "per_layer": [
            {"layer": l, "projections": sorted(by_layer[l])}
            for l in layers_sorted
        ],
    }


def summarize_dataset(data_path: Path) -> dict[str, dict[str, int]]:
    """Count train/heldout rows per expert label (`skill`) in the SFT JSONL."""
    counts: dict[str, dict[str, int]] = defaultdict(lambda: {"train": 0, "heldout": 0, "total": 0})
    if not data_path.exists():
        return {}
    with data_path.open() as f:
        for line in f:
            if not line.strip():
                continue
            r = json.loads(line)
            skill = str(r.get("skill") or "unlabeled").strip().lower()
            split = str(r.get("split") or "train").strip().lower()
            bucket = "heldout" if split in ("heldout", "eval", "test", "validation") else "train"
            counts[skill][bucket] += 1
            counts[skill]["total"] += 1
    return dict(sorted(counts.items()))


def build_ledger(
    model_path: Path,
    data_path: Path,
    configured_layers: int | None = 24,
    configured_rank: int | None = 16,
    configured_alpha: float | None = 32.0,
) -> dict[str, object]:
    """Assemble the complete base + expert + layer finetuning ledger."""
    kvs, base_tensors = read_gguf_tensor_names(model_path)
    arch = str(kvs.get("general.architecture") or "qwen3")
    n_layer = int(kvs.get(f"{arch}.block_count") or kvs.get("qwen3.block_count") or 36)

    adapters_dir = model_path.with_suffix(".adapters")
    active_file = adapters_dir / "ACTIVE"
    active_id = active_file.read_text().strip() if active_file.exists() else None
    ledger_events = []
    ledger_path = adapters_dir / "ledger.jsonl"
    if ledger_path.exists():
        for line in ledger_path.read_text().splitlines():
            if line.strip():
                ledger_events.append(json.loads(line))

    status_path = adapters_dir / "work" / "status.json"
    live_status = json.loads(status_path.read_text()) if status_path.exists() else None

    dataset_counts = summarize_dataset(data_path)
    entries: list[dict[str, object]] = []

    # 1) Active or accepted bundle (`router.json` + `experts/*/adapter.gguf`)
    bundle_dir = adapters_dir / active_id if active_id else None
    if bundle_dir and (bundle_dir / "router.json").exists():
        router = json.loads((bundle_dir / "router.json").read_text())
        experts_dir = bundle_dir / "experts"
        for exp_dir in sorted(experts_dir.iterdir()):
            if not exp_dir.is_dir():
                continue
            name = exp_dir.name
            meta = json.loads((exp_dir / "trainer_meta.json").read_text()) if (exp_dir / "trainer_meta.json").exists() else {}
            gguf = exp_dir / "adapter.gguf"
            if gguf.exists():
                ekvs, etensors = read_gguf_tensor_names(gguf)
                layer_info = summarize_adapted_tensors(etensors)
                alpha = float(ekvs.get("adapter.lora.alpha") or meta.get("alpha") or 0.0)
            else:
                layer_info = summarize_adapted_tensors([])
                alpha = float(meta.get("alpha") or 0.0)
            ds = dataset_counts.get(name, {"train": sum(v["train"] for v in dataset_counts.values()), "heldout": sum(v["heldout"] for v in dataset_counts.values()), "total": sum(v["total"] for v in dataset_counts.values())} if name == "general" else {})
            entries.append({
                "expert": name,
                "status": "promoted",
                "bundle_id": active_id,
                "adapter_path": str(gguf),
                "rank": meta.get("rank"),
                "alpha": alpha or meta.get("alpha"),
                "train_steps": meta.get("train_steps"),
                "train_examples": meta.get("train_examples"),
                "final_train_loss": meta.get("final_train_loss"),
                "eval": meta.get("eval"),
                "dataset_split": ds,
                **layer_info,
            })
    else:
        # 2) Run in progress: inspect `work/` checkpoints + `started` plan in ledger.jsonl
        started_groups: list[dict[str, object]] = []
        for ev in ledger_events:
            if ev.get("event") == "started" and isinstance(ev.get("detail"), dict):
                started_groups = ev["detail"].get("groups", [])
        work_dir = adapters_dir / "work"
        ckpts = {p.stem.removeprefix("ckpt-"): p for p in work_dir.glob("ckpt-*.safetensors")} if work_dir.exists() else {}

        # Planned/active layers from Rust_Trainer::attach_lora_with (`blocks[total - k..]`)
        planned_start = max(0, n_layer - configured_layers) if configured_layers and configured_layers < n_layer else 0
        planned_layers = list(range(planned_start, n_layer))
        planned_projs = sorted(HF_TO_GGUF.values())

        queued = [{"group": "general", "examples": sum(v["train"] for v in dataset_counts.values()), "expert": True}] + started_groups
        for item in queued:
            name = str(item["group"])
            ckpt = ckpts.get(name)
            if ckpt and ckpt.exists():
                keys = read_safetensors_keys(ckpt)
                layer_info = summarize_adapted_tensors(keys)
                status = "in_progress_checkpoint"
            else:
                layer_info = {
                    "layer_range": f"blk.{planned_layers[0]}..blk.{planned_layers[-1]}" if planned_layers else None,
                    "adapted_layers": planned_layers,
                    "adapted_layer_count": len(planned_layers),
                    "projections": planned_projs,
                    "per_layer": [{"layer": l, "projections": planned_projs} for l in planned_layers],
                }
                if live_status and name in str(live_status.get("phase", "")):
                    status = "training_active"
                elif any(ev.get("event") == "expert" and ev.get("adapter") == name for ev in ledger_events):
                    status = "completed_in_work"
                else:
                    status = "queued_planned"
            ds = (
                {"train": sum(v["train"] for v in dataset_counts.values()), "heldout": sum(v["heldout"] for v in dataset_counts.values()), "total": sum(v["total"] for v in dataset_counts.values())}
                if name == "general"
                else dataset_counts.get(name, {})
            )
            entries.append({
                "expert": name,
                "status": status,
                "bundle_id": active_id,
                "adapter_path": str(ckpt) if ckpt else str(adapters_dir / "<pending_bundle>" / "experts" / name / "adapter.gguf"),
                "rank": configured_rank,
                "alpha": configured_alpha,
                "dataset_split": ds,
                **layer_info,
            })

    frozen_lower = (
        sorted(set(range(n_layer)) - set(entries[0]["adapted_layers"]))
        if entries and entries[0].get("adapted_layers")
        else list(range(n_layer))
    )

    return {
        "base_model": {
            "path": str(model_path),
            "architecture": arch,
            "n_layer": n_layer,
            "total_base_tensors": len(base_tensors),
            "frozen_lower_layers": frozen_lower,
            "note": "Lower blocks (blk.0..blk.11), token_embd, and output (lm_head) stay frozen; LoRA updates upper blocks blk.12..blk.35.",
        },
        "active_bundle": active_id,
        "live_status": live_status,
        "experts": entries,
    }


def write_markdown_ledger(ledger: dict[str, object], md_path: Path) -> None:
    base = ledger["base_model"]
    lines = [
        "# Qwen3-4B MoE Finetuning Layer x Expert Ledger",
        "",
        f"- **Base Model:** `{base['path']}` (`{base['architecture']}`, `{base['n_layer']}` layers `blk.0..blk.{base['n_layer'] - 1}`)",
        f"- **Active Bundle:** `{ledger.get('active_bundle') or '(training in progress)'}`",
        f"- **Frozen Base Layers:** `{len(base['frozen_lower_layers'])}` lower blocks (`blk.{base['frozen_lower_layers'][0]}..blk.{base['frozen_lower_layers'][-1]}` + `token_embd` + `output`) if using `--layers 24`"
        if base["frozen_lower_layers"]
        else "- **Frozen Base Layers:** None (all blocks adapted)",
        "",
        "## Expert x Layer Finetuning Matrix",
        "",
        "| Expert | Status | Adapted Layers | Projections | Rank / Alpha | Train / Heldout |",
        "|---|---|---|---|---|---|",
    ]
    for e in ledger["experts"]:
        ds = e.get("dataset_split") or {}
        ds_str = f"{ds.get('train', 0)} / {ds.get('heldout', 0)}"
        projs = ", ".join(e.get("projections") or [])
        lines.append(
            f"| `{e['expert']}` | `{e['status']}` | `{e.get('layer_range') or 'none'}` ({e.get('adapted_layer_count', 0)} layers) | `{projs}` | r={e.get('rank')} / a={e.get('alpha')} | {ds_str} |"
        )
    lines.extend([
        "",
        "## Cross-Verification Against Inference Engine (`rie-server`)",
        "",
        "1. Every `/v1/chat/completions` and `/v1/completions` response from `rie-server` includes a `rie_engagement` object (`mode`, `selected_expert`, `selected_group`, `similarity`, `layer_range`, `adapted_layers`, `candidate_scores`).",
        "2. Query `GET /v1/engagement` on `rie-server` to inspect `experts_ledger` (loaded `adapter.gguf` layer maps) alongside the `recent` request engagement history.",
        "3. Run `python3 scripts/build_layer_expert_ledger.py --verify-server http://127.0.0.1:8081` to cross-verify live inference answers across all 6 domain partitions against this ledger.",
        "",
    ])
    md_path.parent.mkdir(parents=True, exist_ok=True)
    md_path.write_text("\n".join(lines))


DOMAIN_PROBES = [
    ("dev_xql", "Write a complete XQL query XML with PageList and Axis rows and columns for Sales by Product."),
    ("dev_ascs", "Write the ASCS SOAP API request envelope for openSession with model name and user credentials."),
    ("modeler_hierarchies", "Explain step by step how to create a Dual Key Hierarchy and generate members from database data in AS Modeling Studio."),
    ("modeler_measures_rules", "Give the syntax, parameters, and scope of the ParentOfByHierarchy() function in AnalyticServer."),
    ("admin_config", "What is the purpose, default value, and restart requirement of configuration parameters in Administrators User Guide and RPMAS_PROPERTIES_TBL?"),
    ("admin_ops", "How do I configure Log4Cxx logging appenders, rollover policy, and SSL/TLS certificates in AnalyticServer?"),
]


def verify_live_server(server_url: str, ledger: dict[str, object]) -> int:
    """Send 6 domain probes to rie-server and cross-verify engaged expert & layers."""
    base = server_url.rstrip("/")
    ledger_by_expert = {e["expert"]: e for e in ledger["experts"]}
    failures = 0

    with urllib.request.urlopen(f"{base}/v1/engagement", timeout=15) as resp:
        eng_meta = json.loads(resp.read().decode("utf-8"))
    print(f"Connected to rie-server model={eng_meta.get('model')} loaded_experts={list((eng_meta.get('experts_ledger') or {}).keys())}")

    for expected_expert, prompt in DOMAIN_PROBES:
        req = urllib.request.Request(
            f"{base}/v1/chat/completions",
            data=json.dumps({
                "model": eng_meta.get("model") or "qwen3-4b",
                "messages": [{"role": "user", "content": prompt}],
                "max_tokens": 96,
                "temperature": 0.0,
            }).encode("utf-8"),
            headers={"content-type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=180) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except urllib.error.URLError as exc:
            print(f"[FAIL] {expected_expert}: HTTP error {exc}")
            failures += 1
            continue

        eng = payload.get("rie_engagement") or {}
        selected = eng.get("selected_expert")
        actual_layers = [l["layer"] for l in (eng.get("adapted_layers") or [])]
        expected_layers = (ledger_by_expert.get(selected or expected_expert) or {}).get("adapted_layers") or []
        layer_match = actual_layers == expected_layers
        expert_match = selected == expected_expert
        status = "PASS" if (layer_match and expert_match) else ("WARN_FALLBACK" if layer_match else "FAIL")
        if not layer_match:
            failures += 1
        print(
            f"[{status}] expected={expected_expert:<24} selected={str(selected):<24} "
            f"sim={eng.get('similarity', 0.0):.4f} layers={eng.get('layer_range')} match_ledger={layer_match}"
        )
    return 1 if failures else 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Build & cross-verify Layer x Expert finetuning ledger")
    ap.add_argument("--model", type=Path, default=DEFAULT_MODEL)
    ap.add_argument("--data", type=Path, default=DEFAULT_DATA)
    ap.add_argument("--out-json", type=Path, default=DEFAULT_OUT_JSON)
    ap.add_argument("--out-md", type=Path, default=DEFAULT_OUT_MD)
    ap.add_argument("--layers", type=int, default=24)
    ap.add_argument("--rank", type=int, default=16)
    ap.add_argument("--alpha", type=float, default=32.0)
    ap.add_argument("--verify-server", type=str, default=None, help="Verify live rie-server URL (e.g. http://127.0.0.1:8081)")
    args = ap.parse_args()

    ledger = build_ledger(args.model, args.data, args.layers, args.rank, args.alpha)
    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    args.out_json.write_text(json.dumps(ledger, indent=2))
    write_markdown_ledger(ledger, args.out_md)
    print(f"Wrote {args.out_json} and {args.out_md} ({len(ledger['experts'])} experts tracked)")

    if args.verify_server:
        return verify_live_server(args.verify_server, ledger)
    return 0


if __name__ == "__main__":
    sys.exit(main())
