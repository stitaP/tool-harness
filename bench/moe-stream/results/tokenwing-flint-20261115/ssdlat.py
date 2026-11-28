"""Random uncached 1.9 MB reads (expert-sized) from the model file at queue depth 1/2/4: latency and throughput."""
import fcntl, os, random, sys, time, threading
path = sys.argv[1]; N = 1_900_000 // 16384 * 16384
fd = os.open(path, os.O_RDONLY); fcntl.fcntl(fd, 48, 1)   # F_NOCACHE
size = os.fstat(fd).st_size
for qd in (1, 2, 4):
    lat, lock = [], threading.Lock()
    def work(n):
        buf = bytearray(N)
        for _ in range(n):
            off = random.randrange(0, size - N) // 16384 * 16384
            t = time.perf_counter(); os.preadv(fd, [buf], off); d = time.perf_counter() - t
            with lock: lat.append(d)
    t0 = time.perf_counter(); th = [threading.Thread(target=work, args=(200 // qd,)) for _ in range(qd)]
    [x.start() for x in th]; [x.join() for x in th]; T = time.perf_counter() - t0
    lat.sort()
    print(f"QD{qd}: {len(lat)*N/T/1e9:.2f} GB/s, latency median {lat[len(lat)//2]*1e3:.2f} ms, p90 {lat[int(len(lat)*.9)]*1e3:.2f} ms")
