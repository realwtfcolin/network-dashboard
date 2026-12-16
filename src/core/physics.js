'use strict';
// Springy node physics for the graph (pure, no DOM). Works in Node and in the renderer (window.Physics).
// One step = about 1/30 s. Forces: weak spring to home, springs on links, light repulsion, damping, tiny idle wobble.
(() => {
  const DEF = { homeK: 0.02, linkK: 0.008, repel: 0.06, minDist: 70, damping: 0.85, vmax: 14, noise: 0.035, noiseSpeed: 0.025 };

  // nodes: [{ id, x, y }] (home positions); links: [{ from, to }] (node ids); opts: overrides of DEF plus bounds {x0,y0,x1,y1}.
  function createSim(nodes, links, opts) {
    const o = Object.assign({}, DEF, opts || {});
    const list = nodes.map((n, i) => ({ id: n.id, hx: n.x, hy: n.y, x: n.x, y: n.y, vx: 0, vy: 0, pinned: false, ph: i * 2.399 }));
    const byId = new Map(list.map((n) => [n.id, n]));
    const ls = [];
    for (const l of links || []) {
      const a = byId.get(l.from), b = byId.get(l.to);
      if (a && b && a !== b) ls.push({ a, b, rest: Math.hypot(a.hx - b.hx, a.hy - b.hy) });
    }
    if (!o.bounds) {
      const xs = list.map((n) => n.hx), ys = list.map((n) => n.hy), m = 60;
      o.bounds = { x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, y0: Math.min(...ys) - m, y1: Math.max(...ys) + m };
    }
    return { o, list, byId, links: ls, t: 0 };
  }

  // Advance by dt steps (1 = one 30 fps frame). Returns the biggest node speed (so callers can drop to a calm frame rate).
  function step(sim, dt) {
    const o = sim.o, d = Math.min(2, Math.max(0.1, dt || 1)), L = sim.list;
    sim.t += d;
    for (const n of L) { n.fx = (n.hx - n.x) * o.homeK; n.fy = (n.hy - n.y) * o.homeK; }
    for (const l of sim.links) {
      const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, len = Math.hypot(dx, dy) || 1, f = (len - l.rest) * o.linkK;
      l.a.fx += (dx / len) * f; l.a.fy += (dy / len) * f; l.b.fx -= (dx / len) * f; l.b.fy -= (dy / len) * f;
    }
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j];
      let dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (len >= o.minDist) continue;
      if (len < 0.01) { dx = 1; dy = 0; len = 1; }
      const f = (o.minDist - len) * o.repel;
      a.fx -= (dx / len) * f; a.fy -= (dy / len) * f; b.fx += (dx / len) * f; b.fy += (dy / len) * f;
    }
    let maxV = 0;
    const B = o.bounds, damp = Math.pow(o.damping, d);
    for (const n of L) {
      if (n.pinned) { n.vx = 0; n.vy = 0; continue; }
      if (o.noise) {
        n.fx += Math.sin(sim.t * o.noiseSpeed + n.ph) * o.noise;
        n.fy += Math.cos(sim.t * o.noiseSpeed * 0.83 + n.ph * 1.7) * o.noise;
      }
      n.vx = (n.vx + n.fx * d) * damp; n.vy = (n.vy + n.fy * d) * damp;
      const v = Math.hypot(n.vx, n.vy);
      if (v > o.vmax) { n.vx *= o.vmax / v; n.vy *= o.vmax / v; }
      n.x += n.vx * d; n.y += n.vy * d;
      if (n.x < B.x0) { n.x = B.x0; n.vx = 0; } else if (n.x > B.x1) { n.x = B.x1; n.vx = 0; }
      if (n.y < B.y0) { n.y = B.y0; n.vy = 0; } else if (n.y > B.y1) { n.y = B.y1; n.vy = 0; }
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) { n.x = n.hx; n.y = n.hy; n.vx = 0; n.vy = 0; }
      maxV = Math.max(maxV, v);
    }
    return maxV;
  }

  function pin(sim, id, x, y) { const n = sim.byId.get(id); if (n) { n.pinned = true; n.x = x; n.y = y; n.vx = 0; n.vy = 0; } }
  function unpin(sim, id) { const n = sim.byId.get(id); if (n) n.pinned = false; }

  function selfTest() {
    const f = [];
    const ring = (k) => Array.from({ length: k }, (_, i) => ({ id: 'n' + i, x: Math.round(Math.cos((2 * Math.PI * i) / k) * 160), y: Math.round(Math.sin((2 * Math.PI * i) / k) * 160) }));
    const nodes = ring(8), links = nodes.map((n, i) => ({ from: n.id, to: nodes[(i + 1) % 8].id }));
    // 1. a displaced node returns near home (noise off)
    const s1 = createSim(nodes, links, { noise: 0 });
    const n0 = s1.byId.get('n0'); n0.x += 90; n0.y -= 60;
    for (let i = 0; i < 300; i++) step(s1, 1);
    if (Math.hypot(n0.x - n0.hx, n0.y - n0.hy) > 3) f.push('displaced node did not return home');
    // 2 and 3. stable for 5000 steps with the idle wobble: no NaN, nobody on top of another, near home
    const s2 = createSim(nodes, links);
    for (let i = 0; i < 5000; i++) step(s2, 1);
    for (const n of s2.list) {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) f.push('NaN position for ' + n.id);
      else if (Math.hypot(n.x - n.hx, n.y - n.hy) > 12) f.push(n.id + ' drifted from home');
    }
    for (let i = 0; i < s2.list.length; i++) for (let j = i + 1; j < s2.list.length; j++) {
      const a = s2.list[i], b = s2.list[j];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 55) f.push(`${a.id} and ${b.id} too close`);
    }
    // 4. nodes that start on top of each other are pushed apart
    const s3 = createSim([{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 1, y: 0 }, { id: 'c', x: 0, y: 1 }], [], { noise: 0, homeK: 0.001 });
    for (let i = 0; i < 400; i++) step(s3, 1);
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (Math.hypot(s3.list[i].x - s3.list[j].x, s3.list[i].y - s3.list[j].y) < 40) f.push('overlapping nodes not separated');
    // 5. a pinned node stays put and an empty sim does not crash
    const s4 = createSim(nodes, links); pin(s4, 'n1', 500, 500); step(s4, 1);
    const p = s4.byId.get('n1'); if (p.x !== 500 || p.y !== 500) f.push('pinned node moved');
    step(createSim([], []), 1);
    return f;
  }

  const P = { createSim, step, pin, unpin, selfTest, DEF };
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else window.Physics = P;
})();
