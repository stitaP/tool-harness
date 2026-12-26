// settings: hero, enemy (emoji), goal, lives, speed, sky [top, bottom]
const goal = set.goal || 25; let hero, shots, foes, next, wait, lives, stars;
game({
  start() { hero = { x: W / 2, y: H - 60 }; shots = []; foes = []; next = 0.6; wait = 0; lives = set.lives || 3; stars = Array.from({ length: 60 }, () => [rand(0, W), rand(0, H), rand(0.5, 2)]); },
  update(dt) {
    const v = 460 * dt; if (key("left")) hero.x -= v; if (key("right")) hero.x += v; if (pointer.down) hero.x += Math.max(-v, Math.min(v, pointer.x - hero.x)); hero.x = Math.max(30, Math.min(W - 30, hero.x));
    wait -= dt; if ((key("action") || pointer.down) && wait <= 0) { shots.push({ x: hero.x - 3, y: hero.y - 40, w: 6, h: 18 }); wait = 0.22; sound("shoot"); }
    next -= dt; if (next <= 0) { foes.push({ x: rand(40, W - 80), y: -40, w: 44, h: 44, vy: (set.speed || 90) + score() * 4 + rand(0, 40), a: rand(0, 6) }); next = Math.max(0.35, 1.1 - score() * 0.025); }
    for (const s of shots) s.y -= 640 * dt; for (const f of foes) { f.a += dt * 2; f.y += f.vy * dt; f.x = Math.max(0, Math.min(W - 44, f.x + Math.sin(f.a) * 60 * dt)); for (const s of shots) if (!s.gone && !f.gone && hit(s, f)) { s.gone = f.gone = true; score(1); sound("point"); spark(f.x + 22, f.y + 22, "#ff9d5c"); } if (!f.gone && (f.y > H - 40 || hit(f, { x: hero.x - 22, y: hero.y - 22, w: 44, h: 44 }))) { f.gone = true; lives--; shake(12); sound("hit"); } }
    shots = shots.filter((s) => !s.gone && s.y > -20); foes = foes.filter((f) => !f.gone); if (lives <= 0) lose(); else if (score() >= goal) win();
  },
  draw() { sky(...(set.sky || ["#0a1030", "#2a1a52"])); for (const [x, y, r] of stars) circle(x, (y + clock * 20 * r) % H, r, "rgba(255,255,255,.7)"); for (const s of shots) rect(s.x, s.y, s.w, s.h, "#ffe27a", 3); for (const f of foes) picture(set.enemy || "👾", f.x + 22, f.y + 22, 42); picture(set.hero || "🚀", hero.x, hero.y, 50); text(`${score()} / ${goal}`, W - 24, 34, 28, "#fff", "right"); text("♥".repeat(Math.max(0, lives)), 24, 34, 28, "#ff7d8a", "left"); },
});
