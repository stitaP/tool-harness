// settings: faces [emoji, up to 10], seconds, sky [top, bottom], back (card colour)
const faces = (set.faces || ["🍎", "🌳", "🐒", "🌧️", "🦜", "🌻", "🍃", "🐘"]).slice(0, 10), n = faces.length * 2, cols = n <= 8 ? 4 : n <= 12 ? 6 : n <= 16 ? 8 : n <= 18 ? 6 : 10, lines = Math.ceil(n / cols), s = Math.min(150, (W - 80) / cols - 12, (H - 100) / lines - 12), ox = (W - cols * (s + 12) + 12) / 2, oy = 66 + (H - 80 - lines * (s + 12) + 12) / 2; let cards, open, wait, left, at;
game({
  start() { cards = [...faces, ...faces].map((f) => [Math.random(), f]).sort((a, b) => a[0] - b[0]).map(([, face], i) => ({ face, x: ox + (i % cols) * (s + 12), y: oy + Math.floor(i / cols) * (s + 12), w: s, h: s, turn: 0 })); open = []; wait = 0; left = set.seconds || 90; at = 0; },
  update(dt) {
    left -= dt; for (const [k, d] of [["left", -1], ["right", 1], ["up", -cols], ["down", cols]]) if (pressed(k) && cards[at + d]) at += d;
    if (wait > 0 && (wait -= dt) <= 0) { for (const k of open) k.up = false; open = []; }
    let pick = pressed("action") ? cards[at] : null; if (pointer.tapped) { pick = cards.find((k) => hit({ x: pointer.x, y: pointer.y, w: 1, h: 1 }, k)); if (pick) at = cards.indexOf(pick); }
    if (pick && !pick.up && open.length < 2) { pick.up = true; open.push(pick); sound("tap"); if (open.length === 2) { if (open[0].face === open[1].face) { for (const k of open) { k.done = true; spark(k.x + s / 2, k.y + s / 2); } open = []; score(1); sound("point"); if (score() === faces.length) win(`All pairs found with ${Math.ceil(left)} seconds left.`); } else wait = 0.8; } }
    for (const k of cards) k.turn += ((k.up ? 1 : 0) - k.turn) * Math.min(1, dt * 14); if (left <= 0) lose("Time is up.");
  },
  draw() { sky(...(set.sky || ["#173a2c", "#0c2030"])); cards.forEach((k, i) => { const f = Math.abs(k.turn * 2 - 1), w = k.w * Math.max(0.06, f); if (i === at) rect(k.x - 5, k.y - 5, k.w + 10, k.h + 10, "rgba(255,214,102,.75)", 18); rect(k.x + (k.w - w) / 2, k.y, w, k.h, k.turn > 0.5 ? k.done ? "#cdeccf" : "#fff" : set.back || "#2f9e58", 14); if (k.turn > 0.8) picture(k.face, k.x + s / 2, k.y + s / 2, s * 0.55); }); text(`Pairs ${score()} / ${faces.length}`, W - 24, 34, 28, "#fff", "right"); text(`${Math.max(0, Math.ceil(left))} s`, 24, 34, 28, "#fff", "left"); },
});
