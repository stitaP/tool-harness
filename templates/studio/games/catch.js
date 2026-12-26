// settings: basket, good [emoji], bad (emoji), goal, seconds, sky [top, bottom]
const goal = set.goal || 20, good = set.good || ["🍎", "🍊", "🍇", "🍌"]; let x, drops, next, left;
game({
  start() { x = W / 2; drops = []; next = 0.4; left = set.seconds || 45; },
  update(dt) {
    left -= dt; const v = 620 * dt; if (key("left")) x -= v; if (key("right")) x += v; if (pointer.down) x += Math.max(-v * 1.6, Math.min(v * 1.6, pointer.x - x)); x = Math.max(50, Math.min(W - 50, x));
    next -= dt; if (next <= 0) { const bad = Math.random() < 0.22; drops.push({ bad, face: bad ? set.bad || "💣" : good[Math.floor(rand(0, good.length))], x: rand(40, W - 80), y: -40, w: 40, h: 40, vy: rand(170, 260) + score() * 5 }); next = rand(0.35, 0.75); }
    for (const d of drops) { d.y += d.vy * dt; if (hit(d, { x: x - 52, y: H - 84, w: 104, h: 40 })) { d.gone = true; score(d.bad ? -Math.min(3, score()) : 1); sound(d.bad ? "hit" : "point"); if (d.bad) shake(9); else spark(d.x + 20, d.y + 20); } }
    drops = drops.filter((d) => !d.gone && d.y < H + 50); if (score() >= goal) win(); else if (left <= 0) lose();
  },
  draw() { sky(...(set.sky || ["#ffe9b8", "#a9dca4"])); rect(0, H - 34, W, 40, "#5f8f4e"); for (const d of drops) picture(d.face, d.x + 20, d.y + 20, 40); picture(set.basket || "🧺", x, H - 62, 82); text(`${score()} / ${goal}`, W - 24, 34, 30, "#1d2b16", "right"); text(`${Math.max(0, Math.ceil(left))} s`, 24, 34, 30, "#1d2b16", "left"); },
});
