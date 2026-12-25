// 3D dashboard tiles: 3D column, 3D scatter and surface, drawn on a 2D canvas with the project's own projection
// (no chart library). Real axes and labels from the sheet, depth-sorted shaded faces, a slow turntable spin that
// stops while someone drags to rotate (mouse or touch), and live redraws when the bound cells change.

export const IS_3D = (type) => type === '3D column' || type === '3D scatter' || type === 'surface';

const RAMP = [[37, 99, 235], [8, 145, 178], [22, 163, 74], [234, 179, 8], [234, 88, 12], [220, 38, 38]];
const SERIES = ['#2563eb', '#0891b2', '#16a34a', '#9333ea', '#ea580c', '#db2777'];
const clamp01 = (t) => Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
function ramp(t) {
  const s = clamp01(t) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(s)), f = s - i;
  return RAMP[i].map((c, k) => Math.round(c + (RAMP[i + 1][k] - c) * f));
}
const rgb = (c, light = 1) => `rgb(${c.map((v) => Math.round(Math.max(0, Math.min(255, v * light)))).join(',')})`;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const short = (v) => {
  const a = Math.abs(v);
  return a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k` : `${Math.round(v * 100) / 100}`;
};
const extent = (vs) => { const f = vs.filter(Number.isFinite); return f.length ? [Math.min(...f), Math.max(...f)] : [0, 1]; };

export class Chart3DTile {
  /** `body` is the tile's body element; the renderer adds its own high-resolution canvas there. */
  constructor(body, type) {
    this.type = type;
    this.body = body;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'dashboard-chart-3d';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', `${type} chart — drag to rotate`);
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' });
    body.style.position = 'relative';
    body.appendChild(this.canvas);
    this.yaw = -0.6; this.pitch = 0.5; this.spin = true; this.data = null;
    this._bindDrag();
    this._last = performance.now();
    const loop = (now) => {
      if (this._dead) return;
      if (this.spin && this.data) this.yaw += Math.min(64, now - this._last) * 0.00025;
      this._last = now;
      if (this.data) this.draw();
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  _bindDrag() {
    let from = null, resume = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      from = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch };
      this.spin = false; clearTimeout(resume);
      this.canvas.setPointerCapture?.(e.pointerId); this.canvas.style.cursor = 'grabbing';
      e.stopPropagation();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!from) return;
      this.yaw = from.yaw + (e.clientX - from.x) * 0.01;
      this.pitch = Math.max(0.08, Math.min(1.35, from.pitch + (e.clientY - from.y) * 0.008));
      e.stopPropagation();
    });
    const up = (e) => {
      if (!from) return;
      from = null; this.canvas.style.cursor = 'grab';
      this.canvas.releasePointerCapture?.(e.pointerId);
      resume = setTimeout(() => { this.spin = true; }, 4000);
    };
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
  }

  /** data: { categories: string[], series: [{ name, values: number[] }] } — the shape every dashboard chart gets. */
  setData(data) {
    let series = (data?.series ?? []).map((s, i) => ({ name: s.name ?? `Series ${i + 1}`, values: (s.values ?? []).map(Number) }));
    // a scatter of three number columns: the first column (the chart's categories) is the x axis
    const cats = data?.categories ?? [];
    if (this.type === '3D scatter' && series.length === 2 && cats.length && cats.every((c) => c !== '' && Number.isFinite(Number(c)))) {
      series = [{ name: data.categoryName || 'X', values: cats.map(Number) }, ...series];
    }
    const n = Math.max(0, ...series.map((s) => s.values.length));
    const categories = (data?.categories?.length ? data.categories : [...Array(n)].map((_, i) => i + 1)).map(String).slice(0, n);
    // Series on very different scales (revenue vs orders) are each drawn against their own maximum.
    const maxes = series.map((s) => Math.max(...s.values.filter(Number.isFinite).map(Math.abs), 0));
    const big = Math.max(...maxes, 1), small = Math.min(...maxes.filter((m) => m > 0), big);
    this.data = { categories, series, perSeries: series.length > 1 && big / small > 4 };
  }

  destroy() { this._dead = true; cancelAnimationFrame(this._raf); this.canvas.remove(); }

  /** world (x right, y depth, z up; all about -1..1) → screen point and depth */
  _projector(W, H) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const scale = Math.min(W * 0.32, H * 0.36), ox = W / 2, oy = H * 0.6;
    return (x, y, z) => {
      const rx = x * cy - y * sy, ry = x * sy + y * cy;          // turn around the vertical axis
      const depth = ry * cp + z * sp;                              // larger = further away
      const up = z * cp - ry * sp;
      const k = 3.2 / (3.2 + depth);                               // gentle perspective
      return { x: ox + rx * scale * k, y: oy - up * scale * k, d: depth };
    };
  }

  draw() {
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, this.body.clientWidth), H = Math.max(1, this.body.clientHeight);
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
      this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr);
    }
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    const P = this._projector(W, H);
    const { categories, series } = this.data;
    if (!series.length || !categories.length) {
      ctx.fillStyle = '#64748b'; ctx.font = '13px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('No numbers in this range', W / 2, H / 2); return;
    }
    if (this.type === '3D scatter') this._scatter(ctx, P, W, H);
    else this._grid(ctx, P, W, H);
  }

  /** floor grid, back walls and axis labels around the -1..1 box */
  _box(ctx, P, { xLabels, yLabels, zTicks, xTitle, yTitle, zTitle, ylo = -0.7, yhi = 0.7 }) {
    const line = (a, b, color, w = 1) => { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
    // the two back walls are the ones facing away from the viewer
    const xBack = P(-1, 0, 0).d > P(1, 0, 0).d ? -1 : 1, yBack = P(0, ylo, 0).d > P(0, yhi, 0).d ? ylo : yhi;
    const xFront = -xBack, yFront = yBack === ylo ? yhi : ylo;
    ctx.fillStyle = 'rgba(241,245,249,.7)';
    for (const quad of [[P(-1, ylo, 0), P(1, ylo, 0), P(1, yhi, 0), P(-1, yhi, 0)], [P(xBack, ylo, 0), P(xBack, yhi, 0), P(xBack, yhi, 1), P(xBack, ylo, 1)], [P(-1, yBack, 0), P(1, yBack, 0), P(1, yBack, 1), P(-1, yBack, 1)]]) {
      ctx.beginPath(); quad.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.fill();
    }
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      line(P(xBack, ylo, t), P(xBack, yhi, t), '#e2e8f0'); line(P(-1, yBack, t), P(1, yBack, t), '#e2e8f0');
    }
    line(P(-1, yFront, 0), P(1, yFront, 0), '#94a3b8', 1.2); line(P(xFront, ylo, 0), P(xFront, yhi, 0), '#94a3b8', 1.2);
    line(P(xBack, yFront, 0), P(xBack, yFront, 1), '#94a3b8', 1.2);
    ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = '#475569'; ctx.textBaseline = 'middle';
    const every = Math.max(1, Math.ceil(xLabels.length / 8));
    xLabels.forEach(([x, text], i) => {
      if (i % every) return;
      const p = P(x, yFront + (yFront > 0 ? 0.18 : -0.18), 0); ctx.textAlign = 'center'; ctx.fillText(text, p.x, p.y);
    });
    yLabels.forEach(([y, text]) => { const p = P(xFront + (xFront > 0 ? 0.2 : -0.2), y, 0); ctx.textAlign = xFront > 0 ? 'left' : 'right'; ctx.fillText(text, p.x, p.y); });
    zTicks.forEach(([z, text]) => { const p = P(xBack, yFront + (yFront > 0 ? 0.1 : -0.1), z); ctx.textAlign = 'right'; ctx.fillText(text, p.x - 4, p.y); });
    ctx.font = '600 11px system-ui, sans-serif'; ctx.fillStyle = '#0f172a';
    if (xTitle) { const p = P(0, yFront + (yFront > 0 ? 0.4 : -0.4), 0); ctx.textAlign = 'center'; ctx.fillText(xTitle, p.x, p.y); }
    if (yTitle) { const p = P(xFront + (xFront > 0 ? 0.5 : -0.5), 0, 0); ctx.textAlign = 'center'; ctx.fillText(yTitle, p.x, p.y); }
    if (zTitle) { const p = P(xBack, yFront, 1.12); ctx.textAlign = 'center'; ctx.fillText(zTitle, p.x, p.y); }
  }

  /** 3D column and surface: categories along x, series along depth, values up */
  _grid(ctx, P, W) {
    const { categories, series, perSeries } = this.data;
    const nx = categories.length, ny = series.length;
    const all = series.flatMap((s) => s.values);
    const [lo0, hi0] = extent(all); const lo = Math.min(0, lo0), hi = hi0 === lo ? lo + 1 : hi0;
    const height = (j, v) => {
      if (!Number.isFinite(v)) return 0;
      if (perSeries) { const [, m] = extent(series[j].values); return clamp01(v / (m || 1)); }
      return clamp01((v - lo) / (hi - lo));
    };
    const xs = (i) => (nx === 1 ? 0 : -0.92 + 1.84 * i / (nx - 1));
    const ylo = ny === 1 ? -0.25 : -0.7, yhi = ny === 1 ? 0.25 : 0.7;
    const ys = (j) => (ny === 1 ? 0 : ylo + (yhi - ylo) * j / (ny - 1));
    this._box(ctx, P, {
      xLabels: categories.map((c, i) => [xs(i), c.length > 8 ? c.slice(0, 8) : c]),
      yLabels: ny > 1 ? series.map((s, j) => [ys(j), s.name]) : [],
      zTicks: perSeries ? [[0, '0'], [1, 'max']] : [0, 0.5, 1].map((t) => [t, short(lo + (hi - lo) * t)]),
      zTitle: perSeries ? '' : (ny === 1 ? series[0].name : ''), ylo, yhi,
    });
    if (perSeries) { ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = '#64748b'; ctx.textAlign = 'left'; ctx.fillText('Each series scaled to its own maximum', 10, ctx.canvas.height / (window.devicePixelRatio || 1) - 12); }
    const faces = [];
    // colours follow the heights actually drawn, so a surface shows its lows and highs
    const hs = series.flatMap((s, j) => s.values.map((v) => height(j, v)));
    const [hmin, hmax] = extent(hs);
    const tone = (h) => (hmax > hmin ? (h - hmin) / (hmax - hmin) : 0.5);
    if (this.type === 'surface' && nx > 1) {
      const rows = ny > 1 ? series.map((_, j) => j) : [0, 0];
      const yAt = ny > 1 ? ys : (j) => (j ? 0.25 : -0.25);
      for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i + 1 < nx; i++) {
        const h = (jj, ii) => height(rows[jj], series[rows[jj]].values[ii]);
        const pts = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([ii, jj]) => [xs(ii), yAt(jj), h(jj, ii)]);
        const avg = pts.reduce((a, p) => a + p[2], 0) / 4;
        const slope = Math.abs(pts[1][2] - pts[0][2]) + Math.abs(pts[3][2] - pts[0][2]);
        faces.push({ pts: pts.map((p) => P(...p)), fill: rgb(ramp(tone(avg)), 1.05 - Math.min(0.35, slope * 0.9)), stroke: 'rgba(255,255,255,.55)' });
      }
    } else {
      const w = Math.min(0.07, 0.8 / nx), d = ny > 1 ? Math.min(0.12, 0.45 / ny) : 0.12;
      series.forEach((s, j) => s.values.forEach((v, i) => {
        const z = height(j, v), x = xs(i), y = ys(j);
        const base = ny > 1 ? hex(SERIES[j % SERIES.length]) : ramp(tone(z));
        const c = (dx, dy, dz) => P(x + dx * w, y + dy * d, dz * z);
        // the four sides (only the ones facing the viewer survive the depth sort visually) and the top
        const sides = [
          [[-1, -1, 0], [1, -1, 0], [1, -1, 1], [-1, -1, 1], 0.82], [[1, -1, 0], [1, 1, 0], [1, 1, 1], [1, -1, 1], 0.68],
          [[1, 1, 0], [-1, 1, 0], [-1, 1, 1], [1, 1, 1], 0.82], [[-1, 1, 0], [-1, -1, 0], [-1, -1, 1], [-1, 1, 1], 0.68],
        ];
        for (const [a, b, e, f, light] of sides) faces.push({ pts: [c(...a), c(...b), c(...e), c(...f)], fill: rgb(base, light) });
        faces.push({ pts: [c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)], fill: rgb(base, 1.12) });
      }));
    }
    for (const f of faces) f.d = f.pts.reduce((a, p) => a + p.d, 0) / f.pts.length;
    faces.sort((a, b) => b.d - a.d);
    for (const f of faces) {
      ctx.beginPath(); f.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
      ctx.fillStyle = f.fill; ctx.fill();
      ctx.strokeStyle = f.stroke ?? 'rgba(15,23,42,.12)'; ctx.lineWidth = 0.6; ctx.stroke();
    }
    if (ny > 1 && this.type !== 'surface') this._legend(ctx, W, series.map((s, j) => [s.name, SERIES[j % SERIES.length]]));
  }

  /** 3D scatter: the first three series are x, y and z; colour follows z */
  _scatter(ctx, P, W) {
    const { categories, series } = this.data;
    if (series.length < 3) {
      ctx.fillStyle = '#64748b'; ctx.font = '13px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('A 3D scatter needs three number columns', W / 2, 40); return;
    }
    const [sx, sy, sz] = series;
    const ex = extent(sx.values), ey = extent(sy.values), ez = extent(sz.values);
    const u = (v, [a, b]) => (b === a ? 0 : (v - a) / (b - a));
    this._box(ctx, P, {
      xLabels: [[-0.92, short(ex[0])], [0.92, short(ex[1])]], yLabels: [[-0.7, short(ey[0])], [0.7, short(ey[1])]],
      zTicks: [[0, short(ez[0])], [1, short(ez[1])]], xTitle: sx.name, yTitle: sy.name, zTitle: sz.name,
    });
    const pts = categories.map((label, i) => {
      const t = u(sz.values[i], ez);
      const x = -0.92 + 1.84 * u(sx.values[i], ex), y = -0.7 + 1.4 * u(sy.values[i], ey), z = 0.05 + 0.9 * t;
      return { label, t, p: P(x, y, z), f: P(x, y, 0) };
    }).filter((q) => Number.isFinite(q.p.x));
    pts.sort((a, b) => b.p.d - a.p.d);
    for (const q of pts) {
      ctx.strokeStyle = 'rgba(100,116,139,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(q.f.x, q.f.y); ctx.lineTo(q.p.x, q.p.y); ctx.stroke();
      ctx.fillStyle = 'rgba(100,116,139,.25)'; ctx.beginPath(); ctx.ellipse(q.f.x, q.f.y, 3, 1.5, 0, 0, Math.PI * 2); ctx.fill();
      const r = 7 * (3.2 / (3.2 + q.p.d)), c = ramp(q.t);
      const g = ctx.createRadialGradient(q.p.x - r / 3, q.p.y - r / 3, r / 5, q.p.x, q.p.y, r);
      g.addColorStop(0, rgb(c, 1.6)); g.addColorStop(1, rgb(c, 0.85));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.p.x, q.p.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  _legend(ctx, W, items) {
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    let x = 10;
    for (const [name, color] of items) {
      ctx.fillStyle = color; ctx.fillRect(x, 10, 10, 10); ctx.fillStyle = '#334155'; ctx.fillText(name, x + 14, 15);
      x += 22 + ctx.measureText(name).width;
      if (x > W - 40) break;
    }
  }
}
