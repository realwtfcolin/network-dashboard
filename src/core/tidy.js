'use strict';
// Tidy node layout: Colin on top, agent roles in an even ring in workflow order, General tasks in the centre,
// projects in an outer arc below. Works in Node and in the renderer (window.Tidy).
(() => {
  const ORDER = ['Project Manager', 'Builder', 'QA Reviewer', 'Spec Writer', 'Researcher', 'Art Director', 'Vault Librarian', 'Production Director'];
  const MIN_DIST = 110;
  const PROJ_GAP = 170; // min spacing between project nodes (their labels are wide)
  const NODE_R = 30;

  const slotAngle = (i, n) => -Math.PI / 2 + Math.PI / n + (2 * Math.PI * i) / n;

  // Deterministic ring order for the known roles: tries the workflow order, its reverse (first slot fixed), then a bounded
  // swap search. Score = crossings x 1000 + chord length + penalty for linked roles more than 2 slots apart.
  function orderRing(names, edges) {
    const n = names.length;
    if (n < 4 || !edges || !edges.length) return names.slice();
    const set = new Set(names), seen = new Set(), pairs = [];
    for (const e of edges) {
      if (!set.has(e.from) || !set.has(e.to) || e.from === e.to) continue;
      const k = e.from < e.to ? e.from + '|' + e.to : e.to + '|' + e.from;
      if (!seen.has(k)) { seen.add(k); pairs.push([e.from, e.to]); }
    }
    if (!pairs.length) return names.slice();
    const score = (arr) => {
      const pos = new Map(arr.map((x, i) => [x, i]));
      const ch = pairs.map(([a, b]) => { const i = pos.get(a), j = pos.get(b); return i < j ? [i, j] : [j, i]; });
      let cross = 0, len = 0, pen = 0;
      for (let i = 0; i < ch.length; i++) {
        const [a, b] = ch[i], dd = Math.min(b - a, n - (b - a));
        len += Math.sin((Math.PI * dd) / n) * 200; if (dd > 2) pen += (dd - 2) * 60;
        for (let j = i + 1; j < ch.length; j++) {
          const [c, d] = ch[j];
          if (a === c || a === d || b === c || b === d) continue;
          if ((a < c && c < b && b < d) || (c < a && a < d && d < b)) cross++;
        }
      }
      return cross * 1000 + len + pen;
    };
    let best = names.slice(), bs = score(best);
    const rev = [names[0]].concat(names.slice(1).reverse()), rs = score(rev);
    if (rs < bs - 1e-9) { best = rev; bs = rs; }
    for (let pass = 0; pass < 6; pass++) {
      let improved = false;
      for (let i = 1; i < n; i++) for (let j = i + 1; j < n; j++) {
        const t = best.slice(); t[i] = best[j]; t[j] = best[i];
        const s = score(t);
        if (s < bs - 1e-9) { best = t; bs = s; improved = true; }
      }
      if (!improved) break;
    }
    return best;
  }

  // nodes: [{ id, type: 'colin'|'agent'|'project', data? }]; g: GRAPH constants; edges: optional [{ from, to }].
  // Returns { id: {x, y} }.
  // V1.2.5: Colin above one Assistant; three mode hats in a row below it; specialists as small tools to its left and right; projects below.
  function assistantLayout(nodes) {
    const MODES = ['Project Manager', 'Builder', 'Vault Librarian'];
    // V1.5.8: the Assistant sits in the centre; the three important roles circle it close by, every other role on an outer ring,
    // projects in a row below the rings and Colin on the outside above them. All angles are fixed, so the layout never jumps.
    const R1 = 260, deg = Math.PI / 180;
    const modes = MODES.filter((m) => nodes.some((n) => n.id === m)), spec = nodes.filter((n) => n.type === 'agent' && !MODES.includes(n.id));
    const R2 = Math.max(430, Math.ceil(spec.length > 1 ? 160 / (2 * Math.sin(Math.PI / spec.length)) : 0));
    const def = { Assistant: { x: 0, y: 0 }, Colin: { x: 0, y: -(R2 + 190) } };
    const at = (r, a) => ({ x: Math.round(Math.cos(a * deg) * r), y: Math.round(Math.sin(a * deg) * r) });
    const modeAngles = modes.map((m, i) => (360 * i) / modes.length);
    modes.forEach((m, i) => { def[m] = at(R1, modeAngles[i]); });
    // Spread the other roles evenly; pick the turn that keeps their spokes farthest from the modes and the vertical Colin/project spokes.
    const away = modeAngles.concat([90, -90]), far = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return 180 - d; };
    let off = 0, best = -1;
    for (let o = 0; o < 360 / Math.max(spec.length, 1); o += 1) {
      let m = 360;
      spec.forEach((n, i) => { const a = o + (360 * i) / spec.length; for (const b of away) m = Math.min(m, far(a, b)); });
      if (m > best + 1e-9) { best = m; off = o; }
    }
    spec.forEach((n, i) => { def[n.id] = at(R2, off + (360 * i) / spec.length); });
    const gen = nodes.filter((n) => n.type === 'project' && n.data && n.data.general), proj = nodes.filter((n) => n.type === 'project' && !(n.data && n.data.general));
    const row = gen.concat(proj);
    row.forEach((n, i) => { def[n.id] = { x: Math.round((i - (row.length - 1) / 2) * PROJ_GAP), y: R2 + 190 }; });
    return def;
  }

  function tidyLayout(nodes, g, edges) {
    if (nodes.some((n) => n.type === 'assistant')) return assistantLayout(nodes);
    let agents = nodes.filter((n) => n.type === 'agent');
    // Known roles in workflow order (then optimised), any other role takes the next free slot after them, unmoved.
    const rank = (n) => { const i = ORDER.indexOf(n.id); return i < 0 ? ORDER.length : i; };
    agents.sort((a, b) => rank(a) - rank(b));
    const known = agents.filter((n) => rank(n) < ORDER.length), extra = agents.filter((n) => rank(n) >= ORDER.length);
    const byId = new Map(agents.map((n) => [n.id, n]));
    agents = orderRing(known.map((n) => n.id), edges).map((id) => byId.get(id)).concat(extra);
    const n0 = Math.max(agents.length, 3);
    // Ring radius grows with the node count so neighbours are at least ~140 px apart.
    const R = Math.max(g.ringMin, agents.length * g.ringPer, 70 / Math.sin(Math.PI / n0));
    const def = { Colin: { x: 0, y: Math.round(-R - 140) } };
    agents.forEach((n, i) => {
      const a = slotAngle(i, agents.length);
      def[n.id] = { x: Math.round(Math.cos(a) * R), y: Math.round(Math.sin(a) * R) };
    });
    const slotOf = new Map(agents.map((n, i) => [n.id, slotAngle(i, agents.length)]));
    const isGen = (n) => n.type === 'project' && n.data && n.data.general;
    const gen = nodes.filter(isGen), projects = nodes.filter((n) => n.type === 'project' && !isGen(n));
    gen.forEach((n, i) => { def[n.id] = { x: Math.round((i - (gen.length - 1) / 2) * 90), y: 0 }; });
    // Each project sits on the outer arc at the average angle of the roles it links to (bottom when it has no links).
    const wantAngle = (n) => {
      let sx = 0, sy = 0;
      for (const e of edges || []) {
        const o = e.from === n.id ? e.to : e.to === n.id ? e.from : null;
        if (o && slotOf.has(o)) { sx += Math.cos(slotOf.get(o)); sy += Math.sin(slotOf.get(o)); }
      }
      return Math.hypot(sx, sy) < 0.3 ? Math.PI / 2 : Math.atan2(sy, sx);
    };
    const placed = Object.keys(def).map((id) => def[id]);
    const cnt = projects.length;
    const order = projects.map((n, i) => ({ n, a: edges && edges.length ? wantAngle(n) : cnt === 1 ? Math.PI / 2 : Math.PI / 2 - 0.85 * Math.PI + (1.7 * Math.PI * i) / (cnt - 1), i }));
    order.sort((p, q) => (p.a - q.a) || (p.i - q.i));
    const rOut = R + 230;
    // keep neighbours at least PROJ_GAP apart by angle, then push outward while anything is closer than the spacing
    for (let k = 1; k < order.length; k++) order[k].a = Math.max(order[k].a, order[k - 1].a + PROJ_GAP / rOut);
    for (const p of order) {
      let r = rOut, x, y;
      for (let tries = 0; tries < 12; tries++) {
        x = Math.round(Math.cos(p.a) * r); y = Math.round(Math.sin(p.a) * r);
        if (placed.every((q) => Math.hypot(q.x - x, q.y - y) >= PROJ_GAP)) break;
        r += 40;
      }
      def[p.n.id] = { x, y }; placed.push({ x, y });
    }
    return def;
  }

  // Label box under a node: about 7 px per letter, 20 px high, just below the circle.
  function labelBox(id, p, label) {
    const w = Math.max(40, String(label || id).length * 7);
    return { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y + NODE_R + 2, y1: p.y + NODE_R + 22 };
  }

  // Number of crossing pairs among the straight lines between placed nodes (shared end points do not count).
  function crossings(def, edges) {
    const seg = edges.filter((e) => def[e.from] && def[e.to]).map((e) => [def[e.from], def[e.to], e.from, e.to]);
    const ccw = (a, b, c) => (c.y - a.y) * (b.x - a.x) - (b.y - a.y) * (c.x - a.x);
    let n = 0;
    for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length; j++) {
      const [a, b, a1, b1] = seg[i], [c, d, c1, d1] = seg[j];
      if (a1 === c1 || a1 === d1 || b1 === c1 || b1 === d1) continue;
      if (ccw(a, b, c) * ccw(a, b, d) < 0 && ccw(c, d, a) * ccw(c, d, b) < 0) n++;
    }
    return n;
  }

  function check(nodes, g, tag, f, edges) {
    const def = tidyLayout(nodes, g, edges);
    const ids = nodes.map((n) => n.id);
    for (const id of ids) if (!def[id]) f.push(tag + ': no position for ' + id);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = def[ids[i]], b = def[ids[j]];
      if (a && b && Math.hypot(a.x - b.x, a.y - b.y) < MIN_DIST) f.push(`${tag}: ${ids[i]} and ${ids[j]} are closer than ${MIN_DIST}`);
    }
    for (const n of nodes) {
      const p = def[n.id]; if (!p) continue;
      const b = labelBox(n.id, p, n.label);
      for (const m of nodes) {
        if (m === n || !def[m.id]) continue;
        const q = def[m.id];
        const cx = Math.max(b.x0, Math.min(q.x, b.x1)), cy = Math.max(b.y0, Math.min(q.y, b.y1));
        if (Math.hypot(q.x - cx, q.y - cy) < NODE_R) f.push(`${tag}: label of ${n.id} overlaps node ${m.id}`);
        const c = labelBox(m.id, q, m.label);
        if (n.id < m.id && b.x0 < c.x1 && c.x0 < b.x1 && b.y0 < c.y1 && c.y0 < b.y1) f.push(`${tag}: labels of ${n.id} and ${m.id} overlap`);
      }
    }
  }

  function selfTest() {
    const f = [];
    const g = { ringMin: 240, ringPer: 42 };
    const nodes = [{ id: 'Colin', type: 'colin' }];
    for (const r of ORDER) nodes.push({ id: r, type: 'agent' });
    nodes.push({ id: 'p:General tasks', type: 'project', data: { general: true } });
    for (const p of ['Network Dashboard', 'Clip N Farm']) nodes.push({ id: 'p:' + p, type: 'project', data: {}, label: p });
    const E = (a, b) => ({ from: a, to: b });
    const edges = [E('Project Manager', 'Builder'), E('Builder', 'QA Reviewer'), E('QA Reviewer', 'Project Manager'), E('Project Manager', 'Spec Writer'),
      E('Spec Writer', 'Builder'), E('Researcher', 'Project Manager'), E('Art Director', 'Builder'), E('Builder', 'Vault Librarian'),
      E('QA Reviewer', 'Vault Librarian'), E('Project Manager', 'Vault Librarian'), E('Production Director', 'Project Manager'),
      E('Production Director', 'Builder'), E('Colin', 'Project Manager'), E('Builder', 'p:Network Dashboard'), E('Project Manager', 'p:Network Dashboard'),
      E('Builder', 'p:Clip N Farm'), E('Art Director', 'p:Clip N Farm'), E('Production Director', 'p:Clip N Farm')];
    check(nodes, g, 'current', f);
    check(nodes, g, 'current+edges', f, edges);
    // optimiser: no more crossings than the plain ring, same result twice, fast, and new roles do not reorder known ones
    const plain = tidyLayout(nodes, g), opt = tidyLayout(nodes, g, edges);
    if (crossings(opt, edges) > crossings(plain, edges)) f.push('optimised layout has more crossings than the plain ring');
    if (JSON.stringify(opt) !== JSON.stringify(tidyLayout(nodes, g, edges))) f.push('layout is not stable between runs');
    const t0 = Date.now(); tidyLayout(nodes, g, edges); if (Date.now() - t0 > 50) f.push('layout took more than 50 ms');
    const grown = nodes.concat([{ id: 'New Role', type: 'agent' }, { id: 'Another Role', type: 'agent' }]);
    const fromTop = (p) => (Math.atan2(p.y, p.x) + Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI);
    const ringOrder = (d, list) => list.filter((n) => n.type === 'agent' && ORDER.includes(n.id)).sort((a, b) => fromTop(d[a.id]) - fromTop(d[b.id])).map((n) => n.id).join(',');
    if (ringOrder(opt, nodes) !== ringOrder(tidyLayout(grown, g, edges), nodes)) f.push('adding roles reordered the known roles');
    const more = nodes.slice();
    for (const r of ['New Role', 'Another Role', 'Third Role']) more.push({ id: r, type: 'agent' });
    for (const p of ['Project Alpha', 'Project Beta']) more.push({ id: 'p:' + p, type: 'project', data: {}, label: p });
    check(more, g, 'plus3roles2projects', f);
    const an = [{ id: 'Colin', type: 'colin' }, { id: 'Assistant', type: 'assistant' }];
    for (const r of ORDER) an.push({ id: r, type: 'agent' });
    an.push({ id: 'p:General tasks', type: 'project', data: { general: true } });
    for (const p of ['Network Dashboard', 'Clip N Farm', 'Third']) an.push({ id: 'p:' + p, type: 'project', data: {}, label: p });
    check(an, g, 'assistant', f);
    const ad = tidyLayout(an, g);
    // V1.5.8: Colin is farther from the Assistant than every role; the three modes are closer in than the other roles.
    const dist = (id) => Math.hypot(ad[id].x - ad.Assistant.x, ad[id].y - ad.Assistant.y);
    if (ORDER.some((r) => dist('Colin') <= dist(r))) f.push('assistant layout: Colin is not outside every role');
    if (['Project Manager', 'Builder', 'Vault Librarian'].some((m) => ORDER.filter((r) => !['Project Manager', 'Builder', 'Vault Librarian'].includes(r)).some((r) => dist(m) >= dist(r)))) f.push('assistant layout: modes are not on the inner ring');
    if (JSON.stringify(ad) !== JSON.stringify(tidyLayout(an, g))) f.push('assistant layout is not stable between runs');
    // V1.2.19: every edge goes through the Assistant: no mode-to-mode, mode-to-project or specialist-to-project edges.
    const hubEdges = [E('Colin', 'Assistant'), ...ORDER.map((r) => E('Assistant', r)), ...['p:General tasks', 'p:Network Dashboard', 'p:Clip N Farm', 'p:Third'].map((p) => E('Assistant', p)), E('Builder', 'Assistant')];
    if (hubEdges.some((e) => e.from !== 'Assistant' && e.to !== 'Assistant' && e.from !== 'Colin')) f.push('hub edges must touch the Assistant');
    const hubLay = tidyLayout(an, g, hubEdges);
    if (crossings(hubLay, hubEdges) !== 0) f.push('hub layout has crossings');
    const small = tidyLayout(nodes.slice(0, 3), g);
    if (Object.keys(small).length !== 3) f.push('small list not fully placed');
    return f;
  }

  const T = { tidyLayout, crossings, selfTest, ORDER, MIN_DIST };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Tidy = T;
})();
