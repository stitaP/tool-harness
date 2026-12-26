// settings: hero, prize, danger (emoji), goal (points), speed, sky [top, bottom], ground
const speed = (set.speed || 280), goal = set.goal || 15, floor = H - 80; let hero, things, next, far;
game({
  start() { hero = { x: 140, y: floor - 60, w: 48, h: 60, vy: 0, jumps: 0 }; things = []; next = 1.2; far = 0; },
  update(dt) {
    const pace = speed + score() * 7; far += pace * dt;
    if ((pressed("action") || pressed("up") || pointer.tapped) && hero.jumps < 2) { hero.vy = -640; hero.jumps++; sound("jump"); }
    hero.vy += 1700 * dt; hero.y += hero.vy * dt; if (hero.y >= floor - hero.h) { hero.y = floor - hero.h; hero.vy = 0; hero.jumps = 0; }
    next -= dt; if (next <= 0) { const bad = Math.random() < 0.55; things.push(bad ? { bad, x: W + 40, y: floor - 46, w: 42, h: 46 } : { bad, x: W + 40, y: floor - rand(90, 210), w: 42, h: 42 }); next = rand(0.75, 1.35) * 280 / pace; }
    for (const t of things) { t.x -= pace * dt; if (hit(hero, { x: t.x + 6, y: t.y + 6, w: t.w - 12, h: t.h - 12 })) { t.gone = true; if (t.bad) { shake(12); sound("hit"); lose(); } else { score(1); sound("point"); spark(t.x + 20, t.y + 20); if (score() >= goal) win(); } } }
    things = things.filter((t) => !t.gone && t.x > -60);
  },
  draw() {
    sky(...(set.sky || ["#7cc4f8", "#e6f6e4"])); for (let i = 0; i < 6; i++) { const x = ((i * 220 - far * 0.25) % 1320 + 1320) % 1320 - 160; circle(x, floor + 40, 130, "rgba(47,158,88,.35)"); }
    rect(0, floor, W, 90, set.ground || "#2f7d4a"); for (let i = 0; i < 13; i++) rect(((i * 90 - far) % 1170 + 1170) % 1170 - 90, floor + 14, 40, 8, "rgba(255,255,255,.22)", 4);
    for (const t of things) picture(t.bad ? set.danger || "🌵" : set.prize || "🍎", t.x + t.w / 2, t.y + t.h / 2, 44); picture(set.hero || "🐒", hero.x + hero.w / 2, hero.y + hero.h / 2, 58); text(`${score()} / ${goal}`, W - 24, 34, 30, "#0f1a2e", "right");
  },
});
