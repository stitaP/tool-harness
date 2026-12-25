"""Fuse a Rust_Trainer PEFT LoRA adapter into BF16 base weights and save 4-bit MLX model."""

import argparse
import json
import os
import shutil
import mlx.core as mx


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--hf-base", default="models/Qwen3.5-4B")
    parser.add_argument("--mlx-base", default="models/Qwen3.5-4B-4bit")
    parser.add_argument("--adapter", default="models/adapters/qwen35-4b-sourcemind-rt")
    parser.add_argument("--out", default="models/Qwen3.5-4B-sourcemind")
    args = parser.parse_args()

    cfg = json.load(open(os.path.join(args.adapter, "adapter_config.json")))
    scale = float(cfg["lora_alpha"]) / float(cfg["r"])
    print(f"Fusing adapter {args.adapter} (r={cfg['r']}, alpha={cfg['lora_alpha']}, scale={scale})")

    adapter_w = mx.load(os.path.join(args.adapter, "adapter_model.safetensors"))
    # Group lora_A and lora_B by HF module path (e.g. model.language_model.layers.16.mlp.gate_proj)
    modules = {}
    for k, v in adapter_w.items():
        if k.endswith(".lora_A.weight"):
            mod = k[len("base_model.model.") : -len(".lora_A.weight")]
            modules.setdefault(mod, {})["A"] = v
        elif k.endswith(".lora_B.weight"):
            mod = k[len("base_model.model.") : -len(".lora_B.weight")]
            modules.setdefault(mod, {})["B"] = v

    print(f"Found {len(modules)} adapted modules")
    hf_index = json.load(open(os.path.join(args.hf_base, "model.safetensors.index.json")))["weight_map"]
    by_shard = {}
    for mod in modules:
        hf_key = f"{mod}.weight"
        shard = hf_index[hf_key]
        by_shard.setdefault(shard, []).append(mod)

    mlx_weights = mx.load(os.path.join(args.mlx_base, "model.safetensors"))
    qcfg = json.load(open(os.path.join(args.mlx_base, "config.json"))).get("quantization", {})
    bits = int(qcfg.get("bits", 4))
    group_size = int(qcfg.get("group_size", 64))
    mode = qcfg.get("mode", "affine")

    fused_count = 0
    for shard, mods in sorted(by_shard.items()):
        shard_path = os.path.join(args.hf_base, shard)
        print(f"Loading HF shard {shard} for {len(mods)} modules...")
        shard_w = mx.load(shard_path)
        for mod in mods:
            hf_key = f"{mod}.weight"
            w_bf16 = shard_w[hf_key]
            a = modules[mod]["A"].astype(mx.float32)
            b = modules[mod]["B"].astype(mx.float32)
            delta = scale * (b @ a)
            w_fused = (w_bf16.astype(mx.float32) + delta).astype(mx.bfloat16)
            wq, scales, biases = mx.quantize(w_fused, group_size=group_size, bits=bits, mode=mode)
            mx.eval(wq, scales, biases)

            # Map model.language_model.<rest> -> language_model.model.<rest>
            rest = mod[len("model.language_model.") :]
            mlx_prefix = f"language_model.model.{rest}"
            assert f"{mlx_prefix}.weight" in mlx_weights, f"Missing MLX key {mlx_prefix}.weight"
            mlx_weights[f"{mlx_prefix}.weight"] = wq
            mlx_weights[f"{mlx_prefix}.scales"] = scales
            mlx_weights[f"{mlx_prefix}.biases"] = biases
            fused_count += 1
        del shard_w
        mx.clear_cache()

    os.makedirs(args.out, exist_ok=True)
    for fn in os.listdir(args.mlx_base):
        src = os.path.join(args.mlx_base, fn)
        dst = os.path.join(args.out, fn)
        if fn == "model.safetensors" or not os.path.isfile(src):
            continue
        shutil.copy2(src, dst)

    out_st = os.path.join(args.out, "model.safetensors")
    print(f"Saving {fused_count} fused quantized modules to {out_st}...")
    mx.save_safetensors(out_st, mlx_weights)
    print("Done.")


if __name__ == "__main__":
    main()
