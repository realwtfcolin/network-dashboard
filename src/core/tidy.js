'use strict';
// Tidy node layout. With the Assistant (V1.5.69): roles on one ring around it, Colin outside the ring, the Tasks area bottom left
// and the Projects area bottom right (see assistantPlan). Without it (older graph): Colin on top, roles in an even ring in workflow
// order, General tasks in the centre, projects in an outer arc below. Works in Node and in the renderer (window.Tidy).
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
  // V1.5.69 (Colin: roles in the centre around the Assistant, projects bottom right, tasks bottom left; sketch
  // notes/mockup/V1.5.69-1 Graph Three Areas Mockup.html). World units, the Assistant at (0, 0):
  //  - every role on ONE ring around it (even, clockwise from the top, the ring grows with the role count), Colin just outside the ring above;
  //  - under the ring, two soft areas side by side: "Tasks" (General tasks, Vault check, Debugging tasks, then any new task) on the left
  //    and "Projects" (every project, in vault order) on the right, each a grid of AREA.cols columns that grows DOWNWARD, never sideways,
  //    so a new node takes the next slot and no other node moves. The status box (top left of the stage) is kept clear by the camera
  //    fit (fitCam) and checked in selfTest at three stage sizes.
  const RING_ORDER = ['Project Manager', 'Spec Writer', 'Researcher', 'Builder', 'QA Reviewer', 'Debugger', 'Vault Librarian', 'Art Director', 'Production Director'];
  const AREA = { cols: 4, cellW: 140, cellH: 100, pad: 20, title: 44, gap: 30, below: 130, node: 26 };
  const isGeneral = (n) => n.type === 'project' && !!(n.data && n.data.general);
  const isTaskNode = (n) => n.type === 'task' || isGeneral(n);
  const taskRank = (n) => (isGeneral(n) ? 0 : n.id === 't:Vault check' ? 1 : n.id === 't:Debugging tasks' ? 2 : 3);

  function assistantPlan(nodes) {
    const roles = nodes.filter((n) => n.type === 'agent');
    const rk = (n) => { const i = RING_ORDER.indexOf(n.id); return i < 0 ? RING_ORDER.length : i; };
    const ring = roles.map((n, i) => ({ n, i })).sort((a, b) => (rk(a.n) - rk(b.n)) || (a.i - b.i)).map((x) => x.n);
    const R = Math.max(230, Math.round(75 / Math.sin(Math.PI / Math.max(ring.length, 3))));   // neighbours at least 150 apart
    const def = { Assistant: { x: 0, y: 0 } };
    ring.forEach((n, i) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / ring.length; def[n.id] = { x: Math.round(Math.cos(a) * R), y: Math.round(Math.sin(a) * R) }; });
    def.Colin = { x: 0, y: -(R + 110) };
    const areas = [], top = R + AREA.below, w = AREA.cols * AREA.cellW + 2 * AREA.pad;
    const fill = (id, title, list, x0) => {
      list.forEach((n, i) => { def[n.id] = { x: x0 + AREA.pad + AREA.cellW * ((i % AREA.cols) + 0.5), y: top + AREA.title + AREA.cellH * Math.floor(i / AREA.cols) + AREA.node + 4 }; });
      areas.push({ id, title, x: x0, y: top, w, h: AREA.title + Math.max(1, Math.ceil(list.length / AREA.cols)) * AREA.cellH + 10 });
    };
    fill('tasks', 'Tasks', nodes.filter(isTaskNode).map((n, i) => ({ n, i })).sort((a, b) => (taskRank(a.n) - taskRank(b.n)) || (a.i - b.i)).map((x) => x.n), -(AREA.gap + w));
    fill('projects', 'Projects', nodes.filter((n) => n.type === 'project' && !isGeneral(n)), AREA.gap);
    return { def, areas, R };
  }
  const assistantLayout = (nodes) => assistantPlan(nodes).def;

  // The two soft areas (id, title, x, y, w, h in world units), or [] for a graph without the Assistant.
  function tidyAreas(nodes) { return nodes.some((n) => n.type === 'assistant') ? assistantPlan(nodes).areas : []; }

  // Camera that fits every node (circle plus label) and area into a stage W x H, leaving room for the floating panels.
  function fitCam(ns, W, H, areas) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const n of ns) { x0 = Math.min(x0, n.x - n.r); x1 = Math.max(x1, n.x + n.r); y0 = Math.min(y0, n.y - n.r); y1 = Math.max(y1, n.y + n.r + 26); }
    for (const a of areas || []) { x0 = Math.min(x0, a.x); x1 = Math.max(x1, a.x + a.w); y0 = Math.min(y0, a.y); y1 = Math.max(y1, a.y + a.h); }
    const padX = 60, padTop = 50, padBottom = 96;
    const k = Math.max(0.25, Math.min(1.4, (W - 2 * padX) / Math.max(1, x1 - x0), (H - padTop - padBottom) / Math.max(1, y1 - y0)));
    return { k, tx: W / 2 - ((x0 + x1) / 2) * k, ty: padTop + (H - padTop - padBottom) / 2 - ((y0 + y1) / 2) * k };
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

  function check(nodes, g, tag, f, edges, minD) {
    const MIN = minD || MIN_DIST;
    const def = tidyLayout(nodes, g, edges);
    const ids = nodes.map((n) => n.id);
    for (const id of ids) if (!def[id]) f.push(tag + ': no position for ' + id);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = def[ids[i]], b = def[ids[j]];
      if (a && b && Math.hypot(a.x - b.x, a.y - b.y) < MIN) f.push(`${tag}: ${ids[i]} and ${ids[j]} are closer than ${MIN}`);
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
    check(an, g, 'assistant', f, undefined, 100);
    const ad = tidyLayout(an, g);
    // V1.5.69: three areas. Roles on one ring around the Assistant (3 to 13 roles), tasks in the bottom-left area, projects in the
    // bottom-right area (1 to 9 projects, 3 to 6 tasks), no two nodes closer than 100, Colin outside the ring and above everything,
    // the status box (x 20, y 20, w min(320, 28% of W), h 150) free of every node, label and area at 1920x1080, 1366x768 and 1000x700,
    // and a new project or task takes the next slot without moving any other node.
    const WF = ['Project Manager', 'Builder', 'Vault Librarian', 'QA Reviewer', 'Debugger', 'Researcher', 'Art Director', 'Production Director', 'Spec Writer', 'R9', 'R10', 'R11', 'R12'];
    const build = (nr, np, nt) => {
      const l = [{ id: 'Colin', type: 'colin' }, { id: 'Assistant', type: 'assistant' }];
      WF.slice(0, nr).forEach((r) => l.push({ id: r, type: 'agent' }));
      l.push({ id: 'p:General tasks', type: 'project', data: { general: true }, label: 'General tasks' }, { id: 't:Vault check', type: 'task', label: 'Vault check' }, { id: 't:Debugging tasks', type: 'task', label: 'Debugging tasks' });
      for (let i = 0; i < nt; i++) l.push({ id: 't:New ' + i, type: 'task', label: 'New task ' + i });
      for (let i = 0; i < np; i++) l.push({ id: 'p:P' + i, type: 'project', data: {}, label: 'Project ' + i });
      return l;
    };
    const inside = (p, a, m) => p.x - m >= a.x && p.x + m <= a.x + a.w && p.y - m >= a.y && p.y + m <= a.y + a.h;
    for (const nr of [3, 8, 12, 13]) for (const np of [1, 3, 5, 9]) for (const nt of [0, 3]) {
      const l = build(nr, np, nt), d = tidyLayout(l, g), ar = tidyAreas(l), t = `areas ${nr}r${np}p${nt}t`;
      if (JSON.stringify(d) !== JSON.stringify(tidyLayout(l, g))) f.push(t + ': not stable');
      const roles = l.filter((n) => n.type === 'agent'), tasks = l.filter((n) => n.type === 'task' || n.id === 'p:General tasks'), projs = l.filter((n) => n.id.startsWith('p:P'));
      const dd = (id) => Math.hypot(d[id].x, d[id].y), tA = ar.find((a) => a.id === 'tasks'), pA = ar.find((a) => a.id === 'projects');
      if (!tA || !pA) { f.push(t + ': an area is missing'); continue; }
      const r0 = dd(roles[0].id);
      if (roles.some((r) => Math.abs(dd(r.id) - r0) > 1.5)) f.push(t + ': the roles are not on one ring around the Assistant');
      if (dd('Colin') <= r0 + 1 || l.some((n) => n.id !== 'Colin' && d.Colin.y >= d[n.id].y)) f.push(t + ': Colin is not outside the ring and above everything');
      if (tasks.some((n) => !inside(d[n.id], tA, 26))) f.push(t + ': a task is outside the Tasks area');
      if (projs.some((n) => !inside(d[n.id], pA, 26))) f.push(t + ': a project is outside the Projects area');
      if (!(tA.x + tA.w < 0 && pA.x > 0 && tA.y >= r0 + 60 && pA.y >= r0 + 60)) f.push(t + ': the areas are not bottom left and bottom right under the ring');
      const ids = l.map((n) => n.id);
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (Math.hypot(d[ids[i]].x - d[ids[j]].x, d[ids[i]].y - d[ids[j]].y) < 100) f.push(`${t}: ${ids[i]} and ${ids[j]} closer than 100`);
      for (const n of l) if (n.type !== 'task' && !isGeneral(n) && n.type !== 'project' && ar.some((a) => d[n.id].y + 34 > a.y && d[n.id].x > a.x - 34 && d[n.id].x < a.x + a.w + 34)) f.push(t + ': ' + n.id + ' is inside an area');
      const more = tidyLayout(build(nr, np + 1, nt + 1), g);   // a fourth project and a fourth task
      for (const n of l) if (JSON.stringify(more[n.id]) !== JSON.stringify(d[n.id])) f.push(t + ': adding a project and a task moved ' + n.id);
      for (const [W, H] of [[1920, 1080], [1366, 768], [1000, 700]]) {
        const ns = l.map((n) => ({ id: n.id, x: d[n.id].x, y: d[n.id].y, r: n.type === 'colin' ? 30 : n.type === 'assistant' ? 36 : 26 })), cam = fitCam(ns, W, H, ar);
        const sb = { x0: 20, y0: 20, x1: 20 + Math.min(320, W * 0.28), y1: 170 }, hit = (x0, y0, x1, y1) => x1 > sb.x0 && x0 < sb.x1 && y1 > sb.y0 && y0 < sb.y1;
        for (const n of ns) { const lw = Math.max(40, n.id.length * 7) / 2 * cam.k; if (hit(cam.tx + n.x * cam.k - Math.max(n.r * cam.k, lw), cam.ty + (n.y - n.r) * cam.k, cam.tx + n.x * cam.k + Math.max(n.r * cam.k, lw), cam.ty + (n.y + n.r + 26) * cam.k)) f.push(`${t} ${W}x${H}: ${n.id} is under the status box`); }
        for (const a of ar) if (hit(cam.tx + a.x * cam.k, cam.ty + a.y * cam.k, cam.tx + (a.x + a.w) * cam.k, cam.ty + (a.y + a.h) * cam.k)) f.push(`${t} ${W}x${H}: the ${a.title} area is under the status box`);
      }
    }
    // roles keep their relative order when one is added (known roles in the fixed ring order)
    const ringIds = (d, l) => l.filter((n) => n.type === 'agent' && ORDER.concat(WF).includes(n.id)).sort((a, b) => fromTop(d[a.id]) - fromTop(d[b.id])).map((n) => n.id);
    const r8 = ringIds(tidyLayout(build(8, 2, 0), g), build(8, 2, 0)), r9 = ringIds(tidyLayout(build(9, 2, 0), g), build(9, 2, 0));
    if (r9.filter((x) => r8.includes(x)).join() !== r8.join()) f.push('adding a role reordered the known roles');
    const dist = (id) => Math.hypot(ad[id].x - ad.Assistant.x, ad[id].y - ad.Assistant.y);
    if (ORDER.some((r) => dist('Colin') <= dist(r))) f.push('assistant layout: Colin is not outside every role');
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

  const T = { tidyLayout, tidyAreas, fitCam, crossings, selfTest, ORDER, MIN_DIST };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Tidy = T;
})();
