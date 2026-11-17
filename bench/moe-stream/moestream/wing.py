"""Exact SSD-streamed MoE for MLX, with look-ahead prefetch ("wing" engine).

The design takes the ideas behind expert-streaming engines such as TokenWing and rebuilds them for MLX on
Apple Silicon's unified memory:

* **Exact routing.** Every expert the router picks is computed with its own weights. Nothing is skipped or
  substituted, so outputs match stock mlx-lm. (The older `engine.py` trades accuracy for speed instead.)
* **Slot cache in GPU memory.** Each MoE layer owns `capacity` slots. Slot buffers are allocated once; an
  expert is read from the model's safetensors with `preadv` straight into its slot (zero copy: the read
  lands in the Metal buffer through a NumPy view, with the OS file cache bypassed by `F_NOCACHE`).
* **Look-ahead guesses.** At layer N the routers of layers N+1 and N+2 are applied to layer N's input. Their
  top-k picks are read in the background while layer N computes, so many misses have landed before they are
  needed. The guesses are evaluated in the same sync as layer N's own routing (one sync per layer).
* **Needed first.** Reads go through a priority queue: experts a layer needs now go ahead of guesses for the
  next layer, which go ahead of guesses two layers out. A guess that is still queued when its layer turns out
  not to need it is dropped; one that is needed is promoted.
* **LFU with decay.** Use counts are halved every `halve_every` tokens; the lowest count is evicted. Experts in
  use by the current layer, pinned experts and slots still being read are never evicted.
* **Exact prompts, layer-major.** A prompt processes each layer once for all of its tokens. If the prompt
  needs more experts than a layer has slots, they run in chunks, and the next chunk is read while the current
  one computes.

The engine plugs into a model by replacing each layer's `mlp.switch_mlp` (mlx-lm's SwitchGLU), so the rest of
the model (attention, DeltaNet, shared experts, routers, scores) is stock mlx-lm code, and any mlx-lm generator
or server can drive it. The model needs no repacking: experts are read from the original MLX safetensors.
"""
from __future__ import annotations

import heapq
import itertools
import json
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

import mlx.core as mx
import mlx.nn as nn
import numpy as np

from .store import PROJS, ExpertStore

_STORAGE = {"U32": mx.uint32, "F16": mx.float16, "BF16": mx.uint16, "F32": mx.float32, "U8": mx.uint8, "I32": mx.int32}
_COMPUTE_VIEW = {"BF16": mx.bfloat16}

NEED, GUESS1, GUESS2 = 0, 1, 2


@dataclass
class WingConfig:
    capacity: int = 96               # expert slots per layer
    lookahead: int = 2               # layers ahead to guess (0 = off)
    guess_extra: int = 0             # extra router candidates per guess beyond top-k
    guess_cap: int | None = None     # most guessed reads issued per layer per step (None = top-k)
    guess_max_tokens: int = 4        # guesses only for steps with at most this many tokens (decode)
    halve_every: int = 64            # LFU counts are halved every this many tokens
    io_threads: int = 4
    profile: str | None = None       # JSON {layer: [expert ids]}: preloaded, and the first half pinned
    pin_fraction: float = 0.5
    zero_copy: bool = True           # read straight into slot memory (falls back automatically if unsupported)
    skip_below: float = 0.0          # decode only, NOT exact when > 0: a routed expert that is not resident yet and whose
                                     # normalised routing weight is below this is left out (no wait); the token's other
                                     # experts are re-weighted to fill its share. Its read still runs, for later tokens.
                                     # Each token's strongest expert is always computed (1.0 = wait for that one only).


@dataclass
class WingStats:
    steps: int = 0                   # forward calls of the first MoE layer (decode tokens or prompt chunks)
    decode_steps: int = 0
    pairs: int = 0                   # (token, k) routing pairs (decode)
    needed: int = 0                  # distinct experts needed per layer-step (decode)
    hit_ready: int = 0               # needed and already in a slot
    hit_inflight: int = 0            # needed and already being read (by a guess): waited for less than a miss
    miss: int = 0                    # needed and not in a slot: read on demand
    guess_issued: int = 0
    guess_used: int = 0              # guessed reads that a layer later needed
    guess_dropped: int = 0           # guessed reads cancelled before they started
    skip_pairs: int = 0              # (token, k) pairs left out by skip_below
    skip_weight: float = 0.0         # their share of the routing weight, summed over tokens
    skip_tokens: int = 0             # token-layers that skip_below looked at
    prompt_needed: int = 0
    prompt_miss: int = 0
    wait_s: float = 0.0              # time the compute thread waited for the SSD
    reads: int = 0
    bytes: int = 0


class _Read:
    """One expert read into one slot. State moves queued → running → done, or queued → cancelled."""
    __slots__ = ("layer", "expert", "slot", "guess", "state", "error", "event", "lock")

    def __init__(self, layer, expert, slot, guess):
        self.layer, self.expert, self.slot, self.guess = layer, expert, slot, guess
        self.state = "queued"
        self.error: BaseException | None = None
        self.event = threading.Event()
        self.lock = threading.Lock()


class _IOQueue:
    """Worker threads that run reads in priority order (needed now, then near guesses, then far guesses)."""

    def __init__(self, threads: int, run):
        self._heap: list = []
        self._cv = threading.Condition()
        self._seq = itertools.count()
        self._run = run
        self._stop = False
        self._workers = [threading.Thread(target=self._loop, daemon=True, name=f"wing-io-{i}") for i in range(max(1, threads))]
        for w in self._workers:
            w.start()

    def put(self, prio: int, job: _Read):
        with self._cv:
            heapq.heappush(self._heap, (prio, next(self._seq), job))
            self._cv.notify()

    def _loop(self):
        while True:
            with self._cv:
                while not self._heap and not self._stop:
                    self._cv.wait()
                if self._stop:
                    return
                _, _, job = heapq.heappop(self._heap)
            with job.lock:
                if job.state != "queued":
                    continue                 # cancelled, or a promoted duplicate entry already ran it
                job.state = "running"
            try:
                self._run(job)
            except BaseException as e:      # surfaced to the waiting compute thread
                job.error = e
            job.state = "done"
            job.event.set()

    def close(self):
        with self._cv:
            self._stop = True
            self._cv.notify_all()


class LayerCache:
    """Slot buffers and bookkeeping for one MoE layer. Mutated only by the compute thread (reads only fill slots)."""

    def __init__(self, eng: "WingEngine", layer: int, quant: dict, activation, router, top_k: int):
        self.eng, self.layer, self.quant, self.act = eng, layer, quant, activation
        self.router, self.top_k = router, top_k
        self.sigmoid = False               # set by attach(): sigmoid (Flint) or softmax (Qwen3-Next) routing scores
        cap, E = eng.cfg.capacity, eng.num_experts
        self.raw: dict[tuple[str, str], mx.array] = {}
        self.view: dict[tuple[str, str], np.ndarray] = {}
        self.bufs: dict[tuple[str, str], mx.array] = {}
        for (l, p, q), ref in eng.store.refs.items():
            if l != layer:
                continue
            raw = mx.zeros((cap, *ref.shape[1:]), dtype=_STORAGE[ref.dtype])
            mx.eval(raw)
            self.raw[(p, q)] = raw
            self.view[(p, q)] = np.array(raw, copy=False)
            v = _COMPUTE_VIEW.get(ref.dtype)
            self.bufs[(p, q)] = raw.view(v) if v is not None else raw
        self.slot_expert = np.full(cap, -1, dtype=np.int64)
        self.expert_slot = np.full(E, -1, dtype=np.int64)
        self.reads: dict[int, _Read] = {}          # expert -> read in flight (queued or running)
        self.guessed = np.zeros(cap, dtype=bool)   # slot filled by a guess and not used yet
        self.busy = np.zeros(cap, dtype=bool)      # slot being read
        self.count = np.zeros(E, dtype=np.float64)
        self.pinned: set[int] = set()
        self.tokens = 0

    # ── reads ────────────────────────────────────────────────────────────────
    def _slot_views(self, slot: int) -> dict:
        return {k: v[slot] for k, v in self.view.items()}

    def _victims(self, m: int, protect: set[int]) -> list[int]:
        """Up to `m` slots to fill: free slots first, then the evictable slots with the lowest use counts.
        Never a slot being read, nor one holding a protected or pinned expert. One vectorised pass."""
        held = self.slot_expert
        empty = held < 0
        free = np.flatnonzero(empty & ~self.busy)
        if len(free) >= m:
            return free[:m].tolist()
        need = m - len(free)
        score = self.count[np.maximum(held, 0)] - 0.5 * self.guessed    # an unused guess goes before a used expert
        blocked = self.busy | empty
        stop = protect | self.pinned
        if stop:
            mark = np.zeros(len(self.count), dtype=bool)
            mark[list(stop)] = True
            blocked |= mark[np.maximum(held, 0)]
        score[blocked] = np.inf
        n_ok = int((~blocked).sum())
        need = min(need, n_ok)
        if need <= 0:
            return free.tolist()
        idx = np.argpartition(score, need - 1)[:need] if need < len(score) else np.arange(len(score))
        idx = idx[np.argsort(score[idx], kind="stable")]
        return free.tolist() + idx.tolist()

    def _assign(self, expert: int, slot: int, prio: int) -> _Read:
        old = int(self.slot_expert[slot])
        if old >= 0:
            self.expert_slot[old] = -1
        self.slot_expert[slot] = expert
        self.expert_slot[expert] = slot
        self.guessed[slot] = prio != NEED
        self.busy[slot] = True
        r = _Read(self.layer, expert, slot, prio != NEED)
        self.reads[expert] = r
        self.eng.io.put(prio, r)
        return r

    def issue_many(self, experts: list[int], prio: int, protect: set[int]) -> int:
        """Start reading `experts` (none of them resident) into slots. Returns how many were issued."""
        slots = self._victims(len(experts), protect)
        for e, s in zip(experts, slots):
            self._assign(int(e), int(s), prio)
        return len(slots)

    def _forget(self, r: _Read) -> None:
        self.reads.pop(r.expert, None)
        self.busy[r.slot] = False
        if r.error is not None or r.state == "cancelled":
            if self.slot_expert[r.slot] == r.expert:
                self.slot_expert[r.slot] = -1
            if self.expert_slot[r.expert] == r.slot:
                self.expert_slot[r.expert] = -1
            self.guessed[r.slot] = False

    def cancel(self, expert: int) -> bool:
        r = self.reads.get(expert)
        if r is None:
            return False
        with r.lock:
            if r.state != "queued":
                return False
            r.state = "cancelled"
        self._forget(r)
        return True

    def wait(self, experts) -> None:
        t = None
        for e in experts:
            r = self.reads.get(int(e))
            if r is None:
                continue
            if r.state == "queued":
                self.eng.io.put(NEED, r)          # promote: a second heap entry; whichever pops first runs it
            if not r.event.is_set():
                t = t or time.perf_counter()
                r.event.wait()
            self._forget(r)
            if r.error is not None:
                raise r.error
        if t is not None:
            self.eng.stats.wait_s += time.perf_counter() - t

    def reap(self) -> None:
        """Forget finished reads (keeps `reads` to the ones still in flight)."""
        for r in [r for r in self.reads.values() if r.event.is_set()]:
            self._forget(r)

    def prepare(self, experts: np.ndarray, decode: bool) -> None:
        """Classify the needed experts (hit / in flight / miss) and start reading the misses."""
        st = self.eng.stats
        slots = self.expert_slot[experts]
        held = slots >= 0
        if held.any():
            hs = slots[held]
            used_guess = self.guessed[hs]
            st.guess_used += int(used_guess.sum())
            self.guessed[hs] = False
            if decode:
                inflight = sum(1 for e in experts[held] if int(e) in self.reads)
                st.hit_inflight += inflight
                st.hit_ready += int(held.sum()) - inflight
        missing = [int(e) for e in experts[~held]]
        if not missing:
            return
        if decode:
            st.miss += len(missing)
        else:
            st.prompt_miss += len(missing)
        protect = set(int(e) for e in experts)
        n = self.issue_many(missing, NEED, protect)
        if n < len(missing):                       # slots tied up by other reads: let them land, then retry
            self.wait([x for x in list(self.reads) if x not in protect])
            rest = missing[n:]
            if self.issue_many(rest, NEED, protect) < len(rest):
                raise RuntimeError(f"layer {self.layer}: no free slot (capacity {len(self.slot_expert)} too small)")
        self.guessed[self.expert_slot[missing]] = False

    def ensure(self, experts: np.ndarray, decode: bool) -> None:
        """Make every expert in `experts` resident (the caller checks that they fit)."""
        self.prepare(experts, decode)
        self.wait(experts)

    # ── guesses ──────────────────────────────────────────────────────────────
    def drop_stale_guesses(self, needed: set[int]) -> None:
        for e in [e for e, r in self.reads.items() if r.guess and e not in needed]:
            if self.cancel(e):
                self.eng.stats.guess_dropped += 1

    def guess(self, experts: np.ndarray, prio: int) -> None:
        """Read likely experts of this layer early. A guess only evicts an expert used less than it."""
        cap = self.eng.cfg.guess_cap or self.top_k
        _, first = np.unique(experts, return_index=True)
        cand = experts[np.sort(first)]                          # unique, in rank order
        cand = cand[self.expert_slot[cand] < 0][:cap]
        if not len(cand):
            return
        slots = self._victims(len(cand), set())
        issued = 0
        for e, s in zip(cand.tolist(), slots):
            old = int(self.slot_expert[s])
            if old >= 0 and self.count[old] > self.count[e] + 1.0:
                continue
            self._assign(e, s, prio)
            issued += 1
        self.eng.stats.guess_issued += issued

    # ── LFU ──────────────────────────────────────────────────────────────────
    def observe(self, ids: np.ndarray, n_tokens: int) -> None:
        h = self.eng.cfg.halve_every
        w = 1.0 if n_tokens <= h else h / n_tokens      # a long prompt counts like `halve_every` tokens
        np.add.at(self.count, ids.reshape(-1), w)
        before = self.tokens // h
        self.tokens += n_tokens
        if self.tokens // h > before:
            self.count *= 0.5 ** (self.tokens // h - before)

    # ── compute ──────────────────────────────────────────────────────────────
    def _proj(self, x, proj, idx, sorted_indices):
        q = self.quant
        out = mx.gather_qmm(
            x, self.bufs[(proj, "weight")], self.bufs[(proj, "scales")], self.bufs.get((proj, "biases")),
            rhs_indices=idx, transpose=True, group_size=q["group_size"], bits=q["bits"],
            mode=q.get("mode", "affine"), sorted_indices=sorted_indices,
        )
        if (proj, "bias") in self.bufs:
            out = out + mx.expand_dims(self.bufs[(proj, "bias")][idx], -2)
        return out

    def glu(self, x, idx, sorted_indices):
        up = self._proj(x, "up_proj", idx, sorted_indices)
        gate = self._proj(x, "gate_proj", idx, sorted_indices)
        return self._proj(self.act(up, gate), "down_proj", idx, sorted_indices)

    def run_resident(self, x, ids_np: np.ndarray):
        """mlx-lm SwitchGLU over slot buffers (every routed expert is resident)."""
        slots = mx.array(self.expert_slot[ids_np].astype(np.uint32))
        x = mx.expand_dims(x, (-2, -3))
        do_sort = slots.size >= 64
        if do_sort:
            M = slots.shape[-1]
            flat = slots.flatten()
            order = mx.argsort(flat)
            inv = mx.argsort(order)
            xs = x.flatten(0, -3)[order // M]
            out = self.glu(xs, flat[order], True)[inv]
            out = mx.unflatten(out, 0, slots.shape)
        else:
            out = self.glu(x, slots, False)
        return out.squeeze(-2)

    def run_skipping(self, x, ids_np: np.ndarray, logits_k: np.ndarray):
        """Decode with --skip-below: wait only for the resident-or-heavy experts, leave out light ones still being read,
        and re-weight the rest. The block multiplies by its own routing weights afterwards, so a kept expert's output is
        scaled by W_all / W_kept (its weight then equals w / W_kept) and a left-out one by 0."""
        st, thr = self.eng.stats, self.eng.cfg.skip_below
        k = ids_np.shape[-1]
        flat = ids_np.reshape(-1, k)
        if self.sigmoid:
            w = 1.0 / (1.0 + np.exp(-logits_k))
        else:
            w = np.exp(logits_k - logits_k.max(-1, keepdims=True))
        wn = w / w.sum(-1, keepdims=True)

        def ready(e):
            r = self.reads.get(int(e))
            return self.expert_slot[int(e)] >= 0 and (r is None or r.event.is_set())

        rdy = np.vectorize(ready, otypes=[bool])(flat)
        must = rdy | (wn >= thr)
        must[np.arange(flat.shape[0]), wn.argmax(-1)] = True        # the token's strongest expert is always computed
        self.wait(np.unique(flat[must]))
        keep = must | np.vectorize(ready, otypes=[bool])(flat)      # a light read that landed meanwhile is used
        st.skip_tokens += flat.shape[0]
        if keep.all():
            return self.run_resident(x, ids_np)
        st.skip_pairs += int((~keep).sum())
        st.skip_weight += float((wn * ~keep).sum())
        # a left-out expert's slot may be mid-read: compute the token's top expert in its place, then zero it
        top = flat[np.arange(flat.shape[0]), wn.argmax(-1)]
        safe = np.where(keep, flat, top[:, None])
        scale = np.where(keep, 1.0 / np.maximum((wn * keep).sum(-1, keepdims=True), 1e-9), 0.0)
        out = self.run_resident(x, safe.reshape(ids_np.shape))
        return out * mx.array(scale.reshape(ids_np.shape)[..., None].astype(np.float32)).astype(out.dtype)

    def run_chunked(self, x, ids_np: np.ndarray, uniq: np.ndarray):
        """Prompt that needs more experts than there are slots: run the experts in chunks, reading the
        next chunk while the current one computes. Same per-row math as the sorted path above."""
        k = ids_np.shape[-1]
        flat_ids = ids_np.reshape(-1)
        xf = x.reshape(-1, x.shape[-1])
        chunk = max(1, (len(self.slot_expert) - len(self.pinned)) // 2)
        groups = [uniq[i:i + chunk] for i in range(0, len(uniq), chunk)]
        outs, rows_all = [], []
        for gi, g in enumerate(groups):
            gs = set(int(e) for e in g)
            self.ensure(g, decode=False)
            if gi + 1 < len(groups):                      # read the next chunk while this one computes
                nxt = groups[gi + 1]
                ahead = [int(e) for e in nxt if self.expert_slot[int(e)] < 0]
                self.eng.stats.prompt_miss += self.issue_many(ahead, NEED, gs | set(int(e) for e in nxt))
            rows = np.flatnonzero(np.isin(flat_ids, g))
            slots = self.expert_slot[flat_ids[rows]]
            order = np.argsort(slots, kind="stable")
            rows, slots = rows[order], slots[order]
            xs = mx.expand_dims(xf[mx.array(rows // k)], -2)
            o = self.glu(xs, mx.array(slots.astype(np.uint32)), True)
            mx.eval(o)                                    # slots of this chunk may be reused by the next
            outs.append(o)
            rows_all.append(rows)
        rows_all = np.concatenate(rows_all)
        inv = np.empty_like(rows_all)
        inv[rows_all] = np.arange(len(rows_all))
        out = mx.concatenate(outs, axis=0)[mx.array(inv)]
        return out.reshape(*ids_np.shape, out.shape[-1])


class StreamingSwitchGLU(nn.Module):
    """Drop-in for mlx-lm's SwitchGLU: `(x, inds) -> [..., k, dims]`, with experts streamed from the SSD."""

    def __init__(self, cache: LayerCache):
        super().__init__()
        self._c = cache
        self.freeze()

    def __call__(self, x, indices):
        c, eng = self._c, self._c.eng
        n_tokens = int(np.prod(x.shape[:-1]))
        decode = n_tokens <= eng.cfg.guess_max_tokens
        if c.layer == eng.first_layer:
            eng.stats.steps += 1
            eng.stats.decode_steps += int(decode)
        guesses = []
        if decode and eng.cfg.lookahead > 0:
            for d in range(1, eng.cfg.lookahead + 1):
                nxt = eng.caches.get(eng.next_layer(c.layer, d))
                if nxt is None:
                    break
                kg = min(nxt.top_k + eng.cfg.guess_extra, eng.num_experts)
                logits = nxt.router(x).reshape(-1, eng.num_experts)
                guesses.append((nxt, d, mx.argsort(-logits, axis=-1)[:, :kg]))
        skip = decode and eng.cfg.skip_below > 0
        logits_k = None
        if skip:
            logits_k = mx.take_along_axis(c.router(x).reshape(-1, eng.num_experts).astype(mx.float32),
                                          indices.reshape(-1, indices.shape[-1]), axis=-1)
        mx.eval(indices, *[g for _, _, g in guesses], *([logits_k] if skip else []))   # the one sync of this layer
        ids = np.asarray(indices)
        uniq = np.unique(ids)
        c.reap()
        c.drop_stale_guesses(set(int(e) for e in uniq))
        c.observe(ids, n_tokens)
        st = eng.stats
        if decode:
            st.pairs += ids.size
            st.needed += len(uniq)
        else:
            st.prompt_needed += len(uniq)
        needed = set(int(e) for e in uniq)
        room = len(c.slot_expert) - len(c.pinned - needed) - len([e for e in c.reads if e not in needed])
        if len(uniq) <= room:
            c.prepare(uniq, decode)              # this layer's misses go to the front of the read queue
            for nxt, d, g in guesses:            # then the guesses for the next layers
                nxt.guess(np.asarray(g).T.reshape(-1), GUESS1 if d == 1 else GUESS2)
            if not skip:
                c.wait(uniq)
                return c.run_resident(x, ids)
            return c.run_skipping(x, ids, np.asarray(logits_k))
        return c.run_chunked(x, ids, uniq)


class WingEngine:
    def __init__(self, model: nn.Module, model_dir: str | Path, cfg: WingConfig | None = None):
        self.cfg = cfg or WingConfig()
        self.model = model
        self.store = ExpertStore(model_dir, threads=1)
        self.num_experts = self.store.num_experts
        self.stats = WingStats()
        self.caches: dict[int, LayerCache] = {}
        self.order: list[int] = []
        self.io = _IOQueue(self.cfg.io_threads, self._do_read)

    # ── setup ─────────────────────────────────────────────────────────────────
    def attach(self) -> "WingEngine":
        layers = self.model.layers
        for li, layer in enumerate(layers):
            block = getattr(layer, "mlp", None)
            sm = getattr(block, "switch_mlp", None) if block is not None else None
            if sm is None or li not in self.store.layers:
                continue
            q = {"group_size": sm.up_proj.group_size, "bits": sm.up_proj.bits, "mode": getattr(sm.up_proj, "mode", "affine")}
            top_k = getattr(block, "top_k", None) or getattr(block, "num_experts_per_tok")
            cache = LayerCache(self, li, q, sm.activation, block.gate, top_k)
            cache.sigmoid = not hasattr(block, "shared_expert_gate")   # Flint: sigmoid scores; Qwen3-Next: softmax
            block.switch_mlp = StreamingSwitchGLU(cache)   # drops the lazy, never-loaded stacked expert tensors
            self.caches[li] = cache
        if not self.caches:
            raise ValueError("no SwitchGLU MoE layers found")
        self.order = sorted(self.caches)
        self.first_layer = self.order[0]
        self._check_zero_copy()
        self._preload()
        return self

    def next_layer(self, layer: int, d: int) -> int | None:
        i = self.order.index(layer) + d
        return self.order[i] if i < len(self.order) else None

    def _check_zero_copy(self):
        """Verify that a write through a NumPy view of slot memory is seen by MLX compute on this device."""
        c = self.caches[self.first_layer]
        key = next(iter(c.raw))
        v = c.view[key]
        old = v[0].copy()
        pattern = (np.arange(v[0].size) % 7 + 1).astype(v.dtype).reshape(v[0].shape)
        v[0] = pattern
        seen = np.array(mx.array(c.raw[key][0] + 0))          # computed by MLX on the default device
        v[0] = old
        if not np.array_equal(seen, pattern):
            raise RuntimeError("zero-copy slot writes are not visible to MLX on this device")

    def _do_read(self, r: _Read):
        c = self.caches[r.layer]
        n = self.store.read_into(r.layer, r.expert, c._slot_views(r.slot))
        self.stats.reads += 1
        self.stats.bytes += n

    def _preload(self):
        if not (self.cfg.profile and Path(self.cfg.profile).exists()):
            return
        prof = {int(k): v for k, v in json.loads(Path(self.cfg.profile).read_text()).items()}
        cap = self.cfg.capacity
        for li, c in self.caches.items():
            want = list(dict.fromkeys(int(e) for e in prof.get(li, [])))[:cap]
            c.pinned = set(want[: int(cap * self.cfg.pin_fraction)])
            c.issue_many(want, NEED, set(want))
            c.wait(want)
            c.count[want] = 1.0
        self.stats.reads = self.stats.bytes = 0

    # ── API used by load.generate and the CLI ───────────────────────────────
    def after_token(self):
        pass

    def flush(self):
        for c in self.caches.values():
            c.wait(list(c.reads))

    def reset_stats(self):
        self.stats = WingStats()
        self.store.bytes_read = 0

    def summary(self) -> dict:
        s = self.stats
        hit = s.hit_ready / s.needed if s.needed else None
        return {
            "engine": "wing", "capacity": self.cfg.capacity, "lookahead": self.cfg.lookahead,
            "steps": s.decode_steps, "hit_rate": hit,
            "inflight_rate": s.hit_inflight / s.needed if s.needed else None,
            "miss_rate": s.miss / s.needed if s.needed else None,
            "coverage": 1.0 - s.skip_weight / s.skip_tokens if s.skip_tokens else 1.0, "substituted": 0.0,
            "dropped": s.skip_pairs / s.pairs if s.pairs else 0.0,
            "guess_issued": s.guess_issued, "guess_precision": s.guess_used / s.guess_issued if s.guess_issued else None,
            "guess_dropped": s.guess_dropped,
            "prompt_miss": s.prompt_miss, "ssd_gb": round(s.bytes / 1e9, 3), "io_wait_s": round(s.wait_s, 2),
            "swaps": s.reads,
        }

    def save_profile(self, path: str | Path, top: int | None = None):
        top = top or self.cfg.capacity
        prof = {li: [int(e) for e in np.argsort(-c.count)[:top]] for li, c in self.caches.items()}
        Path(path).write_text(json.dumps(prof))

    def close(self):
        self.io.close()
        self.store.close()
