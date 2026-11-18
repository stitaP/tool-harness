#!/usr/bin/env python3
"""Cut a GGUF MoE model to its first N blocks, byte for byte (the oracle model; idea from kimi-k3-in-c's truncated test model).

usage: python3 -I truncate.py IN.gguf OUT.gguf N
Keeps token_embd, output_norm, output and blk.0..N-1 unchanged; sets <arch>.block_count = N and cuts per-layer metadata arrays to N.
Drops the tokenwing.* keys and the alignment (make_model_file.py adds them back for the cut model).
"""
import sys, os
sys.path.insert(0, os.path.expanduser("~/Documents/AgenticAI/tokenwing/src/tokenwing-dev/gguf-py"))
import gguf
import numpy as np

src, dst, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
r = gguf.GGUFReader(src)
arch = bytes(r.fields["general.architecture"].parts[-1]).decode()
n_all = int(r.fields[f"{arch}.block_count"].parts[-1][0])
w = gguf.GGUFWriter(dst, arch, use_temp_file=False)

def keep_tensor(name):
    if not name.startswith("blk."):
        return True
    return int(name.split(".")[1]) < n

for k, f in r.fields.items():
    if k.startswith("GGUF.") or k == "general.architecture" or k.startswith("tokenwing.") or k == "general.alignment":
        continue
    vt = f.types[0]
    if k == f"{arch}.block_count":
        w.add_uint32(k, n); continue
    if vt == gguf.GGUFValueType.ARRAY:
        et = f.types[-1]
        if et == gguf.GGUFValueType.STRING:
            vals = [bytes(f.parts[i]).decode("utf-8", errors="surrogateescape") for i in f.data]
        else:
            vals = [f.parts[i].tolist()[0] for i in f.data]
        if k.startswith(arch + ".") and len(vals) == n_all:   # per-layer arrays (sliding window / rope pattern)
            vals = vals[:n]
        w.add_array(k, vals) if et != gguf.GGUFValueType.STRING else w.add_array(k, vals)
    elif vt == gguf.GGUFValueType.STRING:
        w.add_string(k, bytes(f.parts[f.data[0]]).decode("utf-8", errors="surrogateescape"))
    else:
        v = f.parts[f.data[0]].tolist()[0]
        {gguf.GGUFValueType.UINT8: w.add_uint8, gguf.GGUFValueType.INT8: w.add_int8, gguf.GGUFValueType.UINT16: w.add_uint16,
         gguf.GGUFValueType.INT16: w.add_int16, gguf.GGUFValueType.UINT32: w.add_uint32, gguf.GGUFValueType.INT32: w.add_int32,
         gguf.GGUFValueType.FLOAT32: w.add_float32, gguf.GGUFValueType.UINT64: w.add_uint64, gguf.GGUFValueType.INT64: w.add_int64,
         gguf.GGUFValueType.FLOAT64: w.add_float64, gguf.GGUFValueType.BOOL: w.add_bool}[vt](k, v)

kept = [t for t in r.tensors if keep_tensor(t.name)]
for t in kept:
    shape = [int(x) for x in reversed(t.shape.tolist())]   # the reader gives ggml order (ne0 first); the writer takes numpy order
    w.add_tensor_info(t.name, shape, np.dtype(np.uint8), int(t.n_bytes), raw_dtype=t.tensor_type)
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_ti_data_to_file()
for t in kept:
    w.write_tensor_data(np.asarray(t.data).view(np.uint8).reshape(-1))
w.close()
print(f"{dst}: {len(kept)} tensors, {n} of {n_all} blocks, {os.path.getsize(dst)/2**30:.2f} GiB")
