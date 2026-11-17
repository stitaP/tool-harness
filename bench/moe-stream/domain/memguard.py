"""Run a command and kill it before macOS runs out of memory it can reclaim.

Why: wired memory (GPU / Metal buffers, locked pages) cannot be compressed or swapped. When it fills the machine the
kernel's watchdog gets no CPU for 90 s and the Mac panics and reboots (seen twice on a 16 GB Mac with TokenWing's
GPU auto-placement). This guard polls vm_stat and SIGKILLs the command's whole process group when
  wired memory > --max-wired GiB, or
  reclaimable memory (free + inactive + speculative + purgeable) < --min-free GiB
for --strikes polls in a row. It prints one line per kill and exits with the command's status (137 when killed).

usage: python3 memguard.py [--max-wired 12.5] [--min-free 0.25] [--every 0.5] [--strikes 3] [--log FILE] -- CMD ...
"""
import argparse, os, re, signal, subprocess, sys, time


def vm():
    out = subprocess.run(["vm_stat"], capture_output=True, text=True).stdout
    page = int(re.search(r"page size of (\d+)", out).group(1))
    v = {m.group(1).strip(): int(m.group(2)) for m in re.finditer(r"^([^:]+):\s+(\d+)\.", out, re.M)}
    gib = lambda k: v.get(k, 0) * page / 2**30
    wired = gib("Pages wired down")
    free = gib("Pages free") + gib("Pages inactive") + gib("Pages speculative") + gib("Pages purgeable")
    return wired, free


def main():
    argv = sys.argv[1:]
    if "--" not in argv:
        sys.exit(__doc__)
    i = argv.index("--")
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-wired", type=float, default=12.5)
    ap.add_argument("--min-free", type=float, default=0.25)
    ap.add_argument("--every", type=float, default=0.5)
    ap.add_argument("--strikes", type=int, default=3)
    ap.add_argument("--log")
    a = ap.parse_args(argv[:i])
    cmd = argv[i + 1:]
    p = subprocess.Popen(cmd, start_new_session=True)       # own process group: one kill takes the server and its children
    peak_wired, low_free, strikes = 0.0, 1e9, 0

    def say(msg):
        print(f"[memguard] {msg}", file=sys.stderr, flush=True)
        if a.log:
            with open(a.log, "a") as f:
                f.write(time.strftime("%FT%T ") + msg + "\n")

    def forward(sig, _):
        try:
            os.killpg(p.pid, sig)
        except ProcessLookupError:
            pass
    signal.signal(signal.SIGTERM, forward)
    signal.signal(signal.SIGINT, forward)
    while p.poll() is None:
        wired, free = vm()
        peak_wired, low_free = max(peak_wired, wired), min(low_free, free)
        bad = wired > a.max_wired or free < a.min_free
        strikes = strikes + 1 if bad else 0
        if strikes >= a.strikes:
            say(f"KILLED {cmd[0].rsplit('/', 1)[-1]} (pid {p.pid}): wired {wired:.2f} GiB (limit {a.max_wired}), "
                f"reclaimable {free:.2f} GiB (floor {a.min_free})")
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            p.wait()
            sys.exit(137)
        time.sleep(a.every)
    say(f"done (exit {p.returncode}): peak wired {peak_wired:.2f} GiB, lowest reclaimable {low_free:.2f} GiB")
    sys.exit(p.returncode)


if __name__ == "__main__":
    main()
