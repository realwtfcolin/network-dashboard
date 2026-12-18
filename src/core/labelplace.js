'use strict';
// V1.2.39: greedy label placement for the graph. Pure; works in Node (selfTest) and the renderer (window.LabelPlace).
// Rects are {x, y, w, h} (top-left). An item is {id, keep, variants: [{w, h, cands: [{x, y}]}]}, placed in the order given
// (most important first). A variant is tried in order; its candidates in order; the first that overlaps nothing wins.
// A `keep` item that fits nowhere is forced onto its LAST variant's first candidate (a node name is never hidden); other items are hidden.
(() => {
  const PAD = 2;
  const hit = (a, b) => a.x < b.x + b.w + PAD && b.x < a.x + a.w + PAD && a.y < b.y + b.h + PAD && b.y < a.y + a.h + PAD;

  function place(items, obstacles) {
    const placed = (obstacles || []).slice(), out = new Map();
    for (const it of items) {
      let got = null;
      for (let vi = 0; vi < it.variants.length && !got; vi++) {
        const v = it.variants[vi];
        for (const c of v.cands) {
          const r = { x: c.x, y: c.y, w: v.w, h: v.h };
          if (!placed.some((o) => hit(r, o))) { got = { x: r.x, y: r.y, variant: vi, hidden: false, forced: false, rect: r }; break; }
        }
      }
      if (!got) {
        const vi = it.variants.length - 1, v = it.variants[vi], c = v.cands[0];
        const r = { x: c.x, y: c.y, w: v.w, h: v.h };
        got = it.keep ? { x: c.x, y: c.y, variant: vi, hidden: false, forced: true, rect: r } : { x: c.x, y: c.y, variant: vi, hidden: true, forced: false, rect: null };
      }
      if (got.rect) placed.push(got.rect);
      out.set(it.id, got);
    }
    return out;
  }

  function selfTest() {
    const f = [];
    // Crowded layout: 12 nodes on a tight ring, each with a name (keep) and a status block, plus edge tags.
    const nodes = [], obstacles = [], items = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, x = 200 + Math.cos(a) * 90, y = 200 + Math.sin(a) * 90, r = 18;
      nodes.push({ x, y, r });
      obstacles.push({ x: x - r, y: y - r, w: r * 2, h: r * 2 });
    }
    nodes.forEach((n, i) => {
      const mk = (w, h) => ({ w, h, cands: [{ x: n.x - w / 2, y: n.y + n.r + 4 }, { x: n.x + n.r + 4, y: n.y - h / 2 }, { x: n.x - n.r - 4 - w, y: n.y - h / 2 }, { x: n.x - w / 2, y: n.y - n.r - 4 - h }] });
      items.push({ id: 'n' + i, keep: true, variants: [mk(110, 36), mk(60, 16)] });
    });
    for (let i = 0; i < 12; i++) {
      const a = nodes[i], b = nodes[(i + 1) % 12], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      items.push({ id: 'e' + i, keep: false, variants: [{ w: 34, h: 22, cands: [{ x: mx - 17, y: my - 11 }, { x: mx - 17, y: my - 41 }, { x: mx - 17, y: my + 19 }] }] });
    }
    const res = place(items, obstacles);
    const rects = [];
    for (const [id, p] of res) {
      if (id[0] === 'n' && p.hidden) f.push('node name hidden: ' + id);
      if (p.rect) rects.push([id, p.rect]);
    }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const [ia, a] = rects[i], [ib, b] = rects[j];
      const forced = res.get(ia).forced || res.get(ib).forced;
      if (!forced && hit(a, b)) f.push(`overlap ${ia} / ${ib}`);
    }
    for (const [id, p] of res) if (p.rect && !p.forced) for (const o of obstacles) if (hit(p.rect, o)) f.push(`${id} covers a node`);
    // A non-keep item with no free spot is hidden; a keep item is forced, never hidden.
    const blocker = [{ x: 0, y: 0, w: 500, h: 500 }];
    const one = place([{ id: 'a', keep: false, variants: [{ w: 10, h: 10, cands: [{ x: 5, y: 5 }] }] }, { id: 'b', keep: true, variants: [{ w: 10, h: 10, cands: [{ x: 5, y: 5 }] }] }], blocker);
    if (!one.get('a').hidden) f.push('blocked non-keep item should be hidden');
    if (one.get('b').hidden || !one.get('b').forced) f.push('blocked keep item should be forced, not hidden');
    // Falls back to the smaller variant when the big one does not fit.
    const fb = place([{ id: 'c', keep: true, variants: [{ w: 100, h: 100, cands: [{ x: 0, y: 0 }] }, { w: 10, h: 10, cands: [{ x: 0, y: 0 }] }] }], [{ x: 50, y: 50, w: 20, h: 20 }]);
    if (fb.get('c').variant !== 1) f.push('variant fallback');
    return f;
  }

  const T = { place, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.LabelPlace = T;
})();
