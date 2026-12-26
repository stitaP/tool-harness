/*! A banyan that grows from a seed, on a canvas: a wide crown, and roots that hang from the branches until they reach the ground and become trunks. No dependencies. Used by the harness app and the website.
 *  const t = StitapTree(canvas, { seed: 7 });
 *  t.grow(0.6, 1800)          grow to 60 % in 1.8 s (0 = seed, 1 = full tree)
 *  t.count(83, 153)           one leaf per finished item: 83 leaves on a tree with room for 153 (under 75 items, a few leaves each)
 *  t.gust(1)  t.shed(12)  t.bloom(true)  t.at(x, y) -> number of the leaf under a point, or -1
 *  t.year(true)              after growing, go round the seasons: new leaves, red figs, leaf fall, monsoon rain
 *  t.go(2)                   jump to a season (0-3); with reduced motion it shows that season as a still picture
 *  It draws only while something moves and the canvas is on screen; with "reduce motion" on, it shows the result at once. */
(function () {
  const less = matchMedia("(prefers-reduced-motion: reduce)"), calm = { get matches() { return less.matches || document.documentElement.hasAttribute("data-still"); } }, night = matchMedia("(prefers-color-scheme: dark)");
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  const out = (x) => 1 - Math.pow(1 - clamp(x), 2.4);
  const random = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  function plan(seed, depthMax) {
    const r = random(seed), limbs = [], leaves = [], props = [];
    (function limb(parent, at, ang, len, depth, birth, abs) {   // abs: angle from straight up, so a branch spreads but never points at the ground
      const me = limbs.length, dur = [0.8, 0.5, 0.36, 0.28, 0.22, 0.18][depth] ?? 0.18;
      limbs.push({ parent, at, ang, len, depth, birth, dur, bend: depth === 1 ? -abs * 0.35 : (r() - 0.5) * (depth ? 0.5 : 0.22), phase: r() * 6.3 });
      if (depth < depthMax) {
        const n = depth === 0 ? 7 : depth === 1 ? 4 : 3; let side = r() < 0.5 ? -1 : 1;
        for (let k = 0; k < n; k++) {
          const last = k === n - 1, a = last ? 1 : (depth === 0 ? 0.58 : 0.34) + (k / (n - 1)) * (depth === 0 ? 0.42 : 0.6) + (r() - 0.5) * 0.05; side = -side;
          let turn = depth === 0 ? (last ? (r() - 0.5) * 0.3 : side * (1.42 - (k / (n - 1)) * 0.75 + (r() - 0.5) * 0.1)) : last ? Math.sign(abs) * 0.12 + (r() - 0.5) * 0.3 : side * (0.5 + r() * 0.4);
          if (Math.abs(abs + turn) > 1.62) turn = Math.sign(abs + turn) * 1.62 - abs;
          limb(me, a, turn, len * (depth === 0 ? 0.92 + Math.abs(turn) * 0.42 : last ? 0.6 : 0.56) * (0.88 + r() * 0.24), depth + 1, birth + dur * (0.2 + a * 0.42), abs + turn);
        }
      }
      if (depth === 1 && Math.abs(abs) > 0.75) for (const u of [0.42, 0.72, 0.98]) if (r() < 0.86) props.push({ limb: me, at: clamp(u + (r() - 0.5) * 0.12), birth: 0.5 + r() * 0.3, down: r() < 0.72 ? 1 : 0.3 + r() * 0.4, w: 0.5 + r() * 0.5, lean: (r() - 0.5) * 0.1 });
      if (depth >= Math.max(1, depthMax - 1)) {
        const n = depth === depthMax ? 5 : 3;
        for (let k = 0; k < n; k++) { const a = n === 1 ? 1 : 0.25 + (k / (n - 1)) * 0.75; leaves.push({ limb: me, at: a, turn: k === n - 1 ? (r() - 0.5) * 0.5 : (k % 2 ? 1 : -1) * (0.7 + r() * 0.5), birth: birth + dur * (0.1 + a * 0.4), size: 0.066 + r() * 0.03, tone: r(), phase: r() * 6.3, s: 0, v: 0, on: false, hold: 0 }); }
      }
      // a young tree's own leaves: they make way when the crown fills in, and never count as items
      if (depth < depthMax) for (let k = 0; k < (depth ? 6 : 7); k++) { const a = 0.35 + k / (depth ? 5 : 6) * 0.65; leaves.push({ limb: me, at: a, turn: (k % 2 ? 1 : -1) * (0.6 + r() * 0.5), birth: birth + dur * (0.08 + a * 0.25), until: 0.6 + r() * 0.25, size: 0.07 + r() * 0.02, tone: r(), phase: r() * 6.3, s: 0, v: 0, on: false, hold: 0 }); }
    })(-1, 0, (r() - 0.5) * 0.05, 0.62, 0, 0.02, 0);
    const end = Math.max(...leaves.map((l) => l.birth), ...limbs.map((b) => b.birth + b.dur * 0.7)); for (const x of [...limbs, ...leaves]) x.birth = x.birth / end * 0.94; for (const b of limbs) b.dur /= end;
    leaves.sort((a, b) => a.birth - b.birth);
    return { limbs, leaves, props, crown: leaves.filter((l) => !l.until) };
  }

  window.StitapTree = function (canvas, o = {}) {
    const c = canvas.getContext("2d"), { limbs, leaves, crown, props } = plan(o.seed ?? 7, o.detail ?? 3), pos = limbs.map(() => ({}));
    let W = 0, H = 0, dpr = 1, fit = null, p = 0, from = 0, to = 0, t0 = 0, ms = 0, wind = 0, seen = true, raf = 0, last = 0, bloom = 0, bloomTo = 0, counted = null, col = {}, falling = [], year = false, still = false, sea = 0, wood = 0, mx = -1e4, my = -1e4, skip = false;
    const ground = o.ground ?? 0.006, sway = o.sway ?? true;
    const paint = () => { const s = getComputedStyle(canvas), v = (n) => s.getPropertyValue(n).trim(); col = { l: [v("--leaf-1"), v("--leaf-2"), v("--leaf-3")], fresh: v("--leaf-new"), bark: v("--bark"), bloom: v("--bloom"), fall: [v("--fall-1"), v("--fall-2"), v("--fall-3")], fruit: v("--fruit"), snow: v("--snow"), water: v("--water") }; };
    const along = (q, t) => { const u = 1 - t; return [u * u * q.x + 2 * u * t * q.cx + t * t * q.ex, u * u * q.y + 2 * u * t * q.cy + t * t * q.ey, Math.atan2(u * (q.cy - q.y) + t * (q.ey - q.cy), u * (q.cx - q.x) + t * (q.ex - q.cx))]; };

    function place(grow, time, scale, ox, oy) {
      for (let i = 0; i < limbs.length; i++) {
        const b = limbs[i], q = pos[i], g = out((grow - b.birth) / b.dur); let x = ox, y = oy, a = -Math.PI / 2;
        if (b.parent >= 0) [x, y, a] = along(pos[b.parent], b.at);
        const move = time === null ? 0 : (sway && !calm.matches ? Math.sin(time * 0.0011 + b.phase) * 0.007 * (b.depth + 0.4) : 0) + wind * (0.02 + 0.035 * b.depth) * (1 + 0.4 * Math.sin(time * 0.006 + b.phase));
        a += b.ang + move; const L = b.len * scale * g, m = a + b.bend * 0.6;
        q.g = g; q.x = x; q.y = y; q.cx = x + Math.cos(m) * L * 0.5; q.cy = y + Math.sin(m) * L * 0.5; q.ex = x + Math.cos(a) * L; q.ey = y + Math.sin(a) * L;
      }
    }
    function measure() {
      const r = canvas.getBoundingClientRect(); if (!r.width || !r.height) return false;
      dpr = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      const w = wind; wind = 0; place(1, null, 1, 0, 0); wind = w; let a = 0, b = 0, top = 0; for (const q of pos) { a = Math.min(a, q.ex); b = Math.max(b, q.ex); top = Math.min(top, q.ey); }
      const pad = 0.09, scale = Math.min(W / (b - a + pad * 2), (H * (1 - ground)) / (-top + pad)); fit = { scale, x: W / 2 - ((a + b) / 2) * scale, y: H * (1 - ground) }; return true;
    }
    function leaf(x, y, a, size, open, fill) {
      if (size < 0.4) return; const w = size * 0.5 * open; c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(size * 0.08, -w * 1.05, size * 0.72, -w * 1.15, size, 0); c.bezierCurveTo(size * 0.72, w * 1.15, size * 0.08, w * 1.05, 0, 0); c.fillStyle = fill; c.fill();
      if (size > 9) { c.beginPath(); c.moveTo(0, 0); c.lineTo(size * 0.88, 0); if (size > 15) for (const v of [0.25, 0.48]) for (const q of [-1, 1]) { c.moveTo(size * v, 0); c.lineTo(size * (v + 0.2), q * w * 0.62); } c.strokeStyle = "rgba(255,255,255,.34)"; c.lineWidth = 0.8; c.stroke(); } c.restore();
    }
    const spot = (l) => { const [x, y, a] = along(pos[l.limb], l.at); return [x, y, a + l.turn]; };

    function frame(now) {
      raf = 0; if (!seen || document.hidden) return; if (!fit && !measure()) return;
      const dt = Math.min(48, now - (last || now)); let busy = false; last = now;
      if (ms) { const k = clamp((now - t0) / ms); p = from + (to - from) * (k < 1 ? k * k * (3 - 2 * k) : 1); if (k < 1) busy = true; else ms = 0; }
      wind *= Math.pow(0.985, dt / 16); if (Math.abs(wind) > 0.01) busy = true; else wind = 0;
      if (bloom !== bloomTo) { bloom = calm.matches ? bloomTo : clamp(bloom + Math.sign(bloomTo - bloom) * dt / 900); busy = true; }
      const idle = sway && !calm.matches; if (!busy && idle && !falling.length) { skip = !skip; if (skip) return void (raf = requestAnimationFrame(frame)); }   // half the frames are enough for a gentle sway
      if (year && !ms && !calm.matches) { sea += dt / (o.season ?? 5200); if (sea >= 4) sea -= 4; }   // 0 new leaves, 1 figs, 2 leaf fall, 3 rain
      const live = year && !ms && (still || !calm.matches); if (live) bloomTo = 0;
      const S = fit.scale; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); place(p, now, S, fit.x, fit.y);
      const born = 1 - smooth(0.1, 0.2, p); if (born > 0) { c.globalAlpha = born; c.fillStyle = col.bark; c.beginPath(); c.ellipse(fit.x, fit.y - S * 0.008, S * 0.034, S * 0.022, -0.35, 0, 7); c.fill(); c.globalAlpha = 1; }
      c.strokeStyle = col.bark; c.lineCap = "round"; const thick = 0.25 + 0.75 * p;
      for (const k of props) { const g = clamp((p - k.birth) / 0.2), q = pos[k.limb]; if (g <= 0 || q.g < k.at) continue; const [x, y] = along(q, k.at), far = (fit.y - y) * k.down, L = far * out(g), firm = k.down === 1 ? smooth(k.birth + 0.16, 1, p) : 0, X = x + k.lean * L; c.lineWidth = Math.max(0.8, S * (0.007 + 0.02 * k.w * firm)); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + k.lean * L * 0.1 + wind * 4 * (1 - firm), y + L * 0.5, X, y + L); c.stroke(); if (firm > 0.3) { c.lineWidth *= 0.7; for (const d of [-1, 1]) { c.beginPath(); c.moveTo(X, fit.y - S * 0.07); c.quadraticCurveTo(X, fit.y - S * 0.02, X + d * S * 0.03 * firm, fit.y); c.stroke(); } } }
      { const g = smooth(0.35, 0.9, p), q = pos[0]; if (g > 0) for (const d of [-1, -0.4, 0.4, 1]) { c.lineWidth = S * 0.04 * g; c.beginPath(); c.moveTo(q.x + d * S * 0.045 * g, fit.y); c.quadraticCurveTo(q.x + d * S * 0.018, q.y - S * 0.1, q.cx + d * S * 0.012, q.cy - S * 0.1); c.stroke(); } }
      for (let i = 0; i < limbs.length; i++) { const q = pos[i], b = limbs[i]; if (q.g < 0.01) continue; if (b.depth === 0 && p < 0.3) c.strokeStyle = col.l[1]; else c.strokeStyle = col.bark; c.lineWidth = Math.max(0.7, S * (b.depth ? 0.09 : 0.1) * Math.pow(0.5, b.depth) * q.g * thick); c.beginPath(); c.moveTo(q.x, q.y); c.quadraticCurveTo(q.cx, q.cy, q.ex, q.ey); c.stroke(); }
      const first = smooth(0.03, 0.11, p) * (1 - smooth(0.3, 0.45, p)); if (first > 0) { const q = pos[0]; for (const s of [-1, 1]) leaf(q.ex, q.ey, -Math.PI / 2 + s * (1.15 - first * 0.25), S * 0.13 * first, 0.4 + 0.6 * first, col.l[1]); }
      const big = (o.leaf ?? 1) * (counted ? counted.big : 1);
      for (const l of leaves) {
        const gone = live && l.tone < 0.4 && (sea > 2.1 + l.tone || sea < wood - l.tone);   // it never stands bare: only the oldest leaves fall
        if (gone && l.s > 0.6 && sea > 2 && !calm.matches) { if (Math.random() < 0.5) drop(l, now - 3e3, tint(l)); else l.s = 0.5; }
        const want = gone ? 0 : l.hold > now ? 0 : counted ? (l.slot !== undefined && l.slot < counted.done ? 1 : 0) : p >= l.birth && !(p > l.until) ? 1 : 0;
        if (calm.matches || o.instant) l.s = want; else if (l.s !== want || l.v) { const f = (want - l.s) * 0.00016 - l.v * 0.016; l.v += f * dt; l.s += l.v * dt; if (Math.abs(want - l.s) < 0.004 && Math.abs(l.v) < 0.0004) { l.s = want; l.v = 0; } else busy = true; } if (l.hold > now) busy = true;
        if (l.s <= 0.02) continue; const [x, y, a] = spot(l), near = Math.max(0, 1 - Math.hypot(x - mx, y - my) / 60);
        const f = live ? tint(l) : l.fresh ? col.fresh : l.tone > 0.94 ? col.fresh : col.l[(l.tone * 3) | 0] || col.l[0];
        leaf(x, y, a + (idle ? Math.sin(now * 0.002 + l.phase) * 0.07 : 0) + near * 0.7 * Math.sin(now * 0.012 + l.phase) * (idle ? 1 : 0), S * l.size * big * Math.max(0, l.s) * (1 + near * 0.35), clamp(l.s, 0.15, 1.1), l === hot ? col.bloom : f);
      }
      const fig = (x, y, r, fill) => { c.fillStyle = fill; for (const d of [-1, 1]) { c.beginPath(); c.arc(x + d * r * 0.95, y + r * 0.6, r, 0, 7); c.fill(); } };   // a banyan carries its figs in pairs
      if (bloom > 0) for (let i = 3; i < crown.length; i += 7) { const l = crown[i]; if (l.s < 0.6) continue; const [x, y] = spot(l), r = S * 0.021 * out(bloom * 2 - (i % 7) / 7); if (r > 0) fig(x, y, r, col.fruit); }
      if (live && sea > 1.1 && sea < 2.7) for (let i = 5; i < crown.length; i += 9) { const l = crown[i], g = clamp((sea - 1.1 - (i % 5) * 0.06) * 2.2), r = S * 0.018 * g; if (g <= 0) continue; const [a, b] = spot(l), lost = Math.max(0, sea - 2.2 - (i % 7) * 0.05), y = Math.min(fit.y - r, b + r + lost * lost * S * 5); fig(a, y, r, g < 0.7 ? col.l[1] : col.fruit); }
      if (live && sea > 2.7) { c.strokeStyle = col.water; c.lineWidth = 1.4; c.globalAlpha = Math.min(0.75, (sea - 2.7) * 4, (4 - sea) * 5); c.beginPath(); for (let i = 0; i < 70; i++) { const y = ((now * (0.42 + (i % 5) * 0.05) + i * 97) % (H + 30)) - 15, sx = (i * 61.8 % 100) / 100 * W; c.moveTo(sx, y); c.lineTo(sx - 1.5, y + 11); } c.stroke(); c.globalAlpha = 1; }
      falling = falling.filter((f) => f.life > 0); for (const f of falling) { if (f.y < fit.y - 2) { f.vy = Math.min(0.09, f.vy + 0.00012 * dt); f.y += f.vy * dt; f.x += (Math.sin(now * 0.004 + f.k) * 0.05 + wind * 0.1) * dt; f.a += 0.0025 * dt * Math.sin(now * 0.003 + f.k); } else f.life -= dt / 1200; c.globalAlpha = clamp(f.life); leaf(f.x, f.y, f.a, f.size, 0.8, f.fill); c.globalAlpha = 1; }
      if (busy || idle || falling.length) raf = requestAnimationFrame(frame);
    }
    let hot = null; const back = () => { if (!document.hidden) wake(); };
    const wake = () => { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
    const tint = (l) => sea < 0.8 + l.tone * 0.5 ? (l.tone > 0.55 ? col.fresh : col.l[1]) : l.tone < 0.4 && sea > 1.45 + l.tone ? col.fall[(l.tone * 9 | 0) % 3] : col.l[(l.tone * 3) | 0] || col.l[0];
    const drop = (l, now, fill) => { const [x, y, a] = spot(l); falling.push({ x, y, a, k: l.phase, vy: 0.01, life: 1, size: fit.scale * l.size * (o.leaf ?? 1), fill: fill || col.l[(l.tone * 3) | 0] || col.l[0] }); l.s = 0; l.v = 0; l.hold = now + 1500 + l.tone * 1500; };
    const nearest = (x, y, within) => { let best = null, d = within; if (fit) for (const l of leaves) { if (l.s < 0.5) continue; const [lx, ly, a] = spot(l), h = fit.scale * l.size * 0.5, k = Math.hypot(lx + Math.cos(a) * h - x, ly + Math.sin(a) * h - y); if (k < d) { d = k; best = l; } } return best; };
    const xy = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const api = {
      get p() { return p; }, get room() { return crown.length; },
      grow(v, time = 1400) { v = clamp(v); counted = null; if (calm.matches || !time) { p = to = v; ms = 0; } else if (v !== to || p !== v) { from = p; to = v; t0 = performance.now(); ms = time; } wake(); return api; },
      /** done of total items. Few items get a small cluster of leaves each, so a finished tree is never bare; above a few hundred, a leaf stands for several items. */
      count(done, total, time = 1600, size) {
        const room = Math.min(crown.length, Math.max(1, total)), each = Math.max(1, Math.min(9, Math.floor(150 / room))), n = total > crown.length ? Math.round(done / total * room) : done;
        if (!counted || counted.room !== room) crown.forEach((l, i) => { const k = Math.floor(i * room / crown.length); const nth = i - Math.ceil(k * crown.length / room); l.slot = nth < each ? k : undefined; });
        const v = size ?? (done ? 0.3 + 0.7 * Math.sqrt(done / Math.max(1, total)) : 0.12), was = counted; for (const l of leaves) l.fresh = was && n - was.done < 13 && l.slot >= was.done && l.slot < n; api.grow(v, time); counted = { done: n, room, big: Math.min(1.9, Math.pow(crown.length / (room * each), 0.45)) }; return api;
      },
      gust(v = 1) { if (!calm.matches) { wind = clamp(wind + v, -2.2, 2.2); wake(); } return api; },
      shed(n = 10) { if (calm.matches || !fit) return api; const on = leaves.filter((l) => l.s > 0.6), now = performance.now(); for (let i = 0; i < n && on.length; i++) drop(on.splice((Math.random() * on.length) | 0, 1)[0], now); wake(); return api; },
      year(v = true) { if (v && !year) { sea = 0; wood = 0; setTimeout(() => { wood = 0.75; }, 9000); } if (!v) { bloomTo = 0; still = false; } year = v; wake(); return api; },
      go(i) { api.year(true); still = true; sea = [0.02, 1.3, 2.05, 3][i]; if (calm.matches) { sea = [0.8, 1.6, 2.1, 3.5][i]; wood = 0.75; } wake(); return api; },
      get season() { return year ? sea : -1; },
      bloom(v) { bloomTo = v ? 1 : 0; wake(); return api; },
      at(x, y) { const l = nearest(x, y, 22); if (l !== hot) { hot = l; wake(); } return l && l.slot !== undefined ? l.slot : -1; },
      repaint() { paint(); fit = null; wake(); }, stop() { cancelAnimationFrame(raf); raf = 1; night.removeEventListener("change", api.repaint); less.removeEventListener("change", wake); document.removeEventListener("stillness", wake); document.removeEventListener("visibilitychange", back); ro.disconnect(); io.disconnect(); },
    };
    if (o.touch !== false) {
      let px = null;
      canvas.addEventListener("pointermove", (e) => { [mx, my] = xy(e); if (px !== null) api.gust(clamp((mx - px) * 0.012, -0.25, 0.25)); px = mx; wake(); });
      canvas.addEventListener("pointerleave", () => { mx = my = -1e4; px = null; hot = null; wake(); });
      canvas.addEventListener("pointerdown", (e) => { const [x, y] = xy(e); if (!fit || calm.matches) return; api.gust(x < W / 2 ? 0.7 : -0.7); const now = performance.now(); for (const l of leaves) { if (l.s < 0.5) continue; const [a, b] = spot(l); if (Math.hypot(a - x, b - y) < 24) drop(l, now); } wake(); });
    }
    const ro = new ResizeObserver(() => { fit = null; wake(); }), io = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; if (seen) wake(); });
    paint(); ro.observe(canvas); io.observe(canvas); night.addEventListener("change", api.repaint); less.addEventListener("change", wake); document.addEventListener("stillness", wake); document.addEventListener("visibilitychange", back);
    wake(); return api;
  };
  /** One tree for a page's own progress: <canvas id="pageTree"> with <p id="pageTreeNote">. It rests when it has grown. */
  let page = null, had = -1;
  window.growPage = function (share, note, bloom = false) {
    const c = document.getElementById("pageTree"); if (!c) return; page ??= window.StitapTree(c, { seed: 11, sway: false }); document.getElementById("pageTreeNote").textContent = note;
    const p = 0.13 + 0.87 * clamp(share); if (p === had) return; page.grow(p, had < 0 ? 2200 : 900).bloom(bloom); had = p;
  };
})();
