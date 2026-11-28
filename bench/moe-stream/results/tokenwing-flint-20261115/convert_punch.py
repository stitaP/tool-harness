"""Run TokenWing's make_model_file.py with the source freed as it is copied (APFS F_PUNCHHOLE).

Peak disk use is about one model instead of two. The source GGUF is DESTROYED (its tensor data becomes holes).
Each tensor is hashed as it is copied from the source; after the conversion, the output's tensors are re-read and compared.

usage: python3 -I convert_punch.py TOKENWING_DIR SRC.gguf OUT.gguf
"""
import fcntl
import hashlib
import os
import shutil
import struct
import sys



def run():
    global punch_fd, src_size, hashes, freed, mmf, orig_copy, orig_usage
    tw_dir, src, out = (os.path.abspath(a) for a in sys.argv[1:4])
    sys.path.insert(0, os.path.join(tw_dir, "tokenwing-tools", "experts"))
    import make_model_file as mmf  # noqa: E402

    F_PUNCHHOLE = 99
    BLK = 4096
    punch_fd = os.open(src, os.O_RDWR)
    src_size = os.path.getsize(src)
    hashes = []          # (offset, n, sha1) in copy order
    freed = [0]


    def punch(off, n):
        a = (off + BLK - 1) // BLK * BLK
        b = (off + n) // BLK * BLK
        if b > a:
            fcntl.fcntl(punch_fd, F_PUNCHHOLE, struct.pack("IIqq", 0, 0, a, b - a))
            freed[0] += b - a


    orig_copy = mmf.copy_range


    def copy_range(src_fd, dst, off, n, hashers=()):
        h = hashlib.sha1()
        orig_copy(src_fd, dst, off, n, tuple(hashers) + (h,))
        dst.flush()
        os.fsync(dst.fileno())          # the copy is on disk before its source goes
        punch(off, n)
        hashes.append((off, n, h.hexdigest()))
        if len(hashes) % 50 == 0:
            print(f"  {len(hashes)} tensors copied, {freed[0] / 1e9:.1f} GB of the source freed", flush=True)


    mmf.copy_range = copy_range

    # the converter checks for a whole second copy's free space: count the source's bytes too (they are freed as it goes)
    orig_usage = shutil.disk_usage


    def disk_usage(p):
        u = orig_usage(p)
        return u._replace(free=u.free + src_size)


    mmf.shutil.disk_usage = disk_usage

    sys.argv = ["make_model_file.py", src, "-o", out, "--no-check"]
    try:
        mmf.main()
    finally:
        os.close(punch_fd)

    # verify: every tensor of the output equals what was copied from the source
    print("verifying the output's tensors against the hashes taken while copying ...", flush=True)
    reader = mmf.gguf.GGUFReader(out)
    assert len(reader.tensors) == len(hashes), (len(reader.tensors), len(hashes))
    fd = mmf.open_ro(out)
    bad = 0
    for t, (_, n, sha) in zip(reader.tensors, hashes):
        assert t.data_offset % BLK == 0, f"{t.name} not 4096-aligned"
        h = hashlib.sha1()
        mmf.hash_range(fd, t.data_offset, t.n_bytes, (h,))
        if t.n_bytes != n or h.hexdigest() != sha:
            bad += 1
            print(f"MISMATCH {t.name}", flush=True)
    os.close(fd)
    print(f"verify: {len(hashes) - bad}/{len(hashes)} tensors identical, all 4096-aligned" if not bad else f"verify FAILED: {bad} tensors differ")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    run()
