'use strict';
// SVG graph: deterministic layout, arrowed edges, drag, zoom, pan, fit, tooltip, selection dimming.
const Graph = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (name, attrs, parent) => {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const S = { svg: null, tip: null, root: null, data: null, cfg: null, cb: {}, over: {}, def: {}, zoom: 1, px: 0, py: 0, sel: null, fitted: false, nodeEls: new Map(), edgeEls: new Map(), drag: null };

  S.live = {}; S.sim = null; S.simRaf = 0; S.glide = 0; S.last = 0; S.fxPaths = [];
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const simOn = () => !reduced() && !!S.sim;
  // R5z54: Fluid (nodes drift) or Static (forces off); remembered in localStorage.
  S.mode = window.MotionMode.normalizeMode((() => { try { return localStorage.getItem('motion'); } catch (_) { return null; } })());
  const forces = () => window.MotionMode.forcesOn(S.mode);
  const pos = (id) => (simOn() && S.live[id]) || S.over[id] || S.def[id] || { x: 0, y: 0 };
  // V1.2.5: the Assistant is the biggest dot; specialists are small tools off it.
  const radius = (n) => (n.type === 'colin' ? S.cfg.GRAPH.colinR : n.type === 'assistant' ? S.cfg.GRAPH.assistantR : n.type === 'agent' ? (n.specialist ? S.cfg.GRAPH.toolR : S.cfg.GRAPH.agentR) : S.cfg.GRAPH.projectR);
  // Trail of the last few mode switches (Project Manager, Builder, Vault Librarian), drawn as an animated dashed curve.
  S.trail = [];
  function noteModes() {
    for (const st of S.steps || []) {
      const n = !st.queued && S.nodeById && S.nodeById.get(st.from === 'Assistant' ? st.to : st.from);
      if (n && n.mode && S.trail[S.trail.length - 1] !== n.id) { S.trail.push(n.id); if (S.trail.length > 4) S.trail.shift(); }
    }
  }
  function paintTrail() {
    if (!S.trailEl) return;
    // V1.2.19: every recent mode switch is a short line from the Assistant (the hub) to that mode.
    const ids = [...new Set(S.trail.filter((id) => S.nodeById.has(id)))];
    if (!ids.length || !S.nodeById.has('Assistant')) { S.trailEl.style.display = 'none'; return; }
    let d = '';
    const a = pos('Assistant'), ra = radius(S.nodeById.get('Assistant'));
    for (const id of ids) {
      const b = pos(id), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, rb = radius(S.nodeById.get(id)) + 4;
      d += `M${a.x + dx / len * ra} ${a.y + dy / len * ra}L${b.x - dx / len * rb} ${b.y - dy / len * rb}`;
    }
    S.trailEl.setAttribute('d', d); S.trailEl.style.display = '';
  }
  // The plain "Right now" words beside the Assistant.
  function paintNowText() {
    const el = S.nodeEls && S.nodeEls.get('Assistant');
    if (!el || !el.nowEl) return;
    const act = [...new Set((S.steps || []).filter((x) => !x.queued).map((x) => (x.from === 'Assistant' ? x.to : x.from)).filter((id) => S.nodeById.has(id) && S.nodeById.get(id).type === 'agent'))];
    const modes = act.filter((id) => S.nodeById.get(id).mode);
    el.nowEl.textContent = modes.length ? `Working as ${modes.join(' and ')}` : act.length ? `Calling ${act.join(' and ')}` : '';
    el.nowEl.classList.toggle('on', act.length > 0);
    placeLabels();
  }

  // V1.2.39: one label stack per node (name, then status pills) and the edge tags, placed greedily so nothing overlaps.
  function placeLabels() {
    if (!S.data || !S.nodeEls.size || !window.LabelPlace) return;
    const ys = S.data.nodes.map((m) => pos(m.id).y), cy = ys.reduce((a, b) => a + b, 0) / (ys.length || 1);
    const obstacles = [], items = [], info = new Map();
    const ordered = S.data.nodes.slice().sort((a, b) => (a.type === 'assistant' ? 0 : 1) - (b.type === 'assistant' ? 0 : 1));
    for (const n of ordered) {
      const el = S.nodeEls.get(n.id);
      if (!el || !el.labelEl) continue;
      const p = pos(n.id), r = radius(n), bub = el.bubble && el.bubble.style.display !== 'none' ? 32 : 0;
      obstacles.push({ x: p.x - r - 3, y: p.y - r - 3, w: 2 * r + 6, h: 2 * r + 6 });
      if (bub) obstacles.push({ x: p.x - 23, y: p.y - r - bub, w: 46, h: bub });
      const nameL = { t: el.labelEl, w: String(n.label).length * 7.4, h: 16 };
      const full = [nameL];
      for (const t of [el.autoTag, el.nowEl]) if (t && t.textContent) full.push({ t, w: t.textContent.length * 6.2 + 10, h: 15, pill: true });
      const mkv = (lines) => {
        const W = Math.max(...lines.map((l) => l.w)) + 12, H = lines.reduce((s, l) => s + l.h, 0) + 3 * (lines.length - 1) + 6;
        const side = [{ x: p.x + r + 5, y: p.y - H / 2 }, { x: p.x - r - 5 - W, y: p.y - H / 2 }];
        const below = { x: p.x - W / 2, y: p.y + r + 5 }, above = { x: p.x - W / 2, y: p.y - r - 5 - bub - H };
        return { w: W, h: H, lines, cands: p.y < cy ? [...side, below, above] : [below, ...side, above] };
      };
      const variants = [mkv(full)];
      if (full.length > 1) variants.push(mkv([nameL]));
      items.push({ id: n.id, keep: true, variants });
      info.set(n.id, el);
    }
    const steps = S.steps || [], edgeInfo = new Map();
    for (const e of S.data.edges) {
      const el = S.edgeEls.get(e.id);
      if (!el || !el.badge || !el.geo) continue;
      const hov = S.hoverEdge === e.id;
      const live = steps.some((x) => (x.from === e.from && x.to === e.to) || (x.from === e.to && x.to === e.from) || (S.sel && (e.from === S.sel || e.to === S.sel)));
      if (!(hov || (live && S.zoom >= 0.5))) { el.badge.style.display = 'none'; continue; }
      const g = el.geo, dx = g.t.x - g.s.x, dy = g.t.y - g.s.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len, off = S.cfg.GRAPH.badgeOff || 20;
      const cs = [g.badge, ...[1, -1, 1.8, -1.8, 2.6, -2.6].map((k) => ({ x: g.mid.x + nx * off * k, y: g.mid.y + ny * off * k }))];
      items.push({ id: 'e:' + e.id, keep: hov, variants: [{ w: 34, h: 22, cands: cs.map((c) => ({ x: c.x - 17, y: c.y - 11 })) }] });
      edgeInfo.set('e:' + e.id, el);
    }
    const res = LabelPlace.place(items, obstacles);
    for (const [id, el] of info) {
      const p = pos(id), r = res.get(id), n = S.nodeById.get(id);
      const v = items.find((i) => i.id === id).variants[r.variant];
      el.stackBg.setAttribute('x', r.x - p.x); el.stackBg.setAttribute('y', r.y - p.y);
      el.stackBg.setAttribute('width', v.w); el.stackBg.setAttribute('height', v.h);
      let top = r.y - p.y + 3;
      for (const l of [el.labelEl, el.autoTag, el.nowEl]) if (l && !v.lines.some((x) => x.t === l)) l.style.display = 'none';
      for (const l of v.lines) {
        l.t.style.display = ''; l.t.setAttribute('x', r.x - p.x + v.w / 2); l.t.setAttribute('y', top + l.h - 4);
        top += l.h + 3;
      }
      void n;
    }
    for (const [id, el] of edgeInfo) {
      const r = res.get(id);
      if (r.hidden) { el.badge.style.display = 'none'; continue; }
      el.badge.style.display = ''; el.badge.setAttribute('transform', `translate(${r.x + 17} ${r.y + 11})`);
    }
  }

  function layout() {
    S.def = Tidy.tidyLayout(S.data.nodes, S.cfg.GRAPH, S.data.edges);
  }

  // Quadratic curve between two nodes, shortened to the node edges.
  // Slot of each edge among the edges sharing its target node (so they fan out), centred on 0.
  function assignSlots() {
    S.slot = new Map();
    const byTo = new Map();
    for (const e of S.data.edges) { if (!byTo.has(e.to)) byTo.set(e.to, []); byTo.get(e.to).push(e); }
    for (const list of byTo.values()) list.forEach((e, i) => S.slot.set(e.id, i - (list.length - 1) / 2));
  }
  const unit = (from, to) => { const l = Math.hypot(to.x - from.x, to.y - from.y) || 1; return { x: (to.x - from.x) / l, y: (to.y - from.y) / l }; };
  // True when the curve p0-c-p1 passes within clearance of any node other than a and b.
  function crossesNode(p0, c, p1, a, b) {
    const g = S.cfg.GRAPH;
    for (const n of S.data.nodes) {
      if (n === a || n === b) continue;
      const q = pos(n.id), lim = radius(n) + g.clearance;
      for (let t = 0.1; t < 0.95; t += 0.1) {
        const m = 1 - t, x = m * m * p0.x + 2 * m * t * c.x + t * t * p1.x, y = m * m * p0.y + 2 * m * t * c.y + t * t * p1.y;
        if (Math.hypot(x - q.x, y - q.y) < lim) return true;
      }
    }
    return false;
  }

  // Quadratic curve between two nodes; the tip of the arrowhead touches the target node edge.
  function geom(e) {
    const g = S.cfg.GRAPH, a = S.nodeById.get(e.from), b = S.nodeById.get(e.to);
    const p0 = pos(a.id), p1 = pos(b.id);
    const dx = p1.x - p0.x, dy = p1.y - p0.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const slot = (S.slot && S.slot.get(e.id)) || 0;
    const base = Math.min(g.curveMax, len * 0.12) + slot * g.fan;
    const ctrl = (k) => ({ x: (p0.x + p1.x) / 2 + nx * k, y: (p0.y + p1.y) / 2 + ny * k });
    let k = base, c = ctrl(k);
    // Bend away from nodes the curve would cross: try growing offsets on both sides.
    for (let i = 1; crossesNode(p0, c, p1, a, b) && i <= 8; i++) {
      const step = Math.ceil(i / 2) * g.avoidStep * (i % 2 ? 1 : -1);
      const kk = base + step; const cc = ctrl(kk);
      if (!crossesNode(p0, cc, p1, a, b)) { k = kk; c = cc; break; }
    }
    // marker tip sits (10 - refX) * markerWidth / 10 past the path end, so stop short by that much.
    const r0 = radius(a) + 2, r1 = radius(b) + g.tipGap;
    const u0 = unit(p0, c), u1 = unit(p1, c);
    const s = { x: p0.x + u0.x * r0, y: p0.y + u0.y * r0 }, t = { x: p1.x + u1.x * r1, y: p1.y + u1.y * r1 };
    const mid = { x: 0.25 * s.x + 0.5 * c.x + 0.25 * t.x, y: 0.25 * s.y + 0.5 * c.y + 0.25 * t.y };
    // badge sits beside the line, on the bulge side, not on it
    const bs = k >= 0 ? 1 : -1, bx = mid.x + nx * bs * g.badgeOff, by = mid.y + ny * bs * g.badgeOff;
    return { d: `M${s.x} ${s.y}Q${c.x} ${c.y} ${t.x} ${t.y}`, mid, badge: { x: bx, y: by }, s, t };
  }

  function updateEdge(e) {
    const el = S.edgeEls.get(e.id), g = geom(e);
    el.geo = g;
    if (el.lessonLbl_lesson || el.lessonLbl_change) updateLessonLabel();
    el.line.setAttribute('d', g.d); el.hit.setAttribute('d', g.d);
    if (el.grad) NodeArt.placeGradient(el.grad, g.s, g.t);
  }
  // Name label sits on the side of the node facing away from the graph centre.
  function updateNode(n, cyIn) {
    const p = pos(n.id), el = S.nodeEls.get(n.id);
    let cy = cyIn;
    if (cy === undefined) { const ps = S.data.nodes.map((m) => pos(m.id)); cy = ps.reduce((s, q) => s + q.y, 0) / ps.length; }
    const r = radius(n);
    el.setAttribute('transform', `translate(${p.x} ${p.y})`);
    const labelAbove = p.y < cy;
    // V1.2.39: the name label and status pills are placed together by placeLabels() (no overlaps).
    // The waiting bubble sits just above the dot, stacked above the name label when that is above too.
    if (el.bubble) el.bubble.setAttribute('transform', `translate(0 ${labelAbove ? -r - 32 : -r - 6})`);
  }
  // Bubble above each role's dot: how many things wait for it (Open handoffs to it; the Project Manager also gets the pending changes).
  function updateBubbles() {
    S.waiting = window.Waiting ? Waiting.byRole(S.data) : new Map();
    for (const n of S.data.nodes) {
      const el = S.nodeEls.get(n.id);
      if (!el || n.type !== 'agent') continue;
      const w = S.waiting.get(n.id);
      if (!w) { if (el.bubble) el.bubble.style.display = 'none'; continue; }
      if (!el.bubble) {
        el.bubble = mk('g', { class: 'waitBubble' }, el);
        const pulse = mk('g', { class: 'waitPulse' }, el.bubble);
        mk('path', { class: 'waitBody', d: 'M-17 -26H17A6 6 0 0 1 23 -20V-12A6 6 0 0 1 17 -6H5L0 0L-5 -6H-17A6 6 0 0 1 -23 -12V-20A6 6 0 0 1 -17 -26Z' }, pulse);
        mk('path', { class: 'waitIcon', d: 'M-16 -22H-8V-17H-11L-13 -14.5V-17H-16Z' }, pulse); // tiny chat icon
        el.bubbleTxt = mk('text', { class: 'waitTxt', x: 5, y: -12 }, pulse);
        el.bubble.addEventListener('mousemove', (ev) => { ev.stopPropagation(); if (!S.drag) showTip(ev, (S.waiting.get(n.id) || {}).tip || ''); });
      }
      el.bubble.style.display = '';
      el.bubble.classList.toggle('lesson', w.color === 'lesson');
      el.bubbleTxt.textContent = String(w.count);
      el.bubble.setAttribute('aria-label', w.tip);
    }
    for (const n of S.data.nodes) if (S.nodeEls.get(n.id)) updateNode(n);
    placeLabels();
  }
  function applyView() { S.root.setAttribute('transform', `translate(${S.px} ${S.py}) scale(${S.zoom})`); if (S.hoverEdge || S.sel || (S.steps && S.steps.length)) placeLabels(); }

  function nodeTip(n) {
    const d = n.data;
    if (n.type === 'assistant') return `Assistant\n${d.purpose}`;
    if (n.type === 'agent') return `${n.label}${n.mode ? ' (mode)' : ' (specialist, on demand)'}\n${d.purpose}\nModel: ${d.model || '?'} · Effort: ${d.effort || '?'}`;
    if (n.type === 'project' && d.general) return `${n.label}\nTasks waiting: ${d.waiting}\nStatus: ${d.running ? 'running' : d.paused ? 'paused' : 'idle'}`;
    if (n.type === 'project') return `${n.label}\n${d.roundNum && d.roundNum !== 'Round: N/A' ? d.roundNum + '\n' : ''}${window.Queued.pendingText(d, OwnerInbox.waitingFor((S.data && S.data.handoffs) || [], d.name))}\nStatus: ${d.running ? 'running' : d.paused ? 'paused' : 'idle'}`;
    return 'Colin (you): writes the pending changes and tests the builds.';
  }
  function showTip(ev, text) {
    S.tip.textContent = text; S.tip.hidden = false;
    S.tip.style.left = Math.min(ev.clientX + 14, window.innerWidth - 360) + 'px';
    S.tip.style.top = Math.min(ev.clientY + 14, window.innerHeight - 100) + 'px';
  }
  const hideTip = () => { S.tip.hidden = true; };

  function applyDim() {
    const sts = S.steps || [], st = sts[0] || null, keep = new Set();
    if (st) { for (const x of sts) { keep.add(x.from); keep.add(x.to); } }
    else if (S.sel) { keep.add(S.sel); if (S.also) keep.add(S.also); for (const e of S.data.edges) { if (e.from === S.sel) keep.add(e.to); if (e.to === S.sel) keep.add(e.from); } }
    const on = !!(st || S.sel);
    for (const [id, el] of S.nodeEls) {
      el.classList.toggle('dim', on && !keep.has(id)); el.classList.toggle('sel', id === S.sel);
      el.classList.toggle('pulse', sts.some((x) => x.live && id === x.from));
      // V1.2.15: Run until done look (auto ring) or waiting-for-you state on the project node and the mode trail.
      const au = sts.filter((x) => x.auto && (id === x.from || id === x.to || id === x.autoNode));
      const look = au.some((x) => x.auto === 'wait') ? 'wait' : au.length ? 'auto' : '';
      el.classList.toggle('autoRun', look === 'auto'); el.classList.toggle('autoWait', look === 'wait');
      // V1.2.19: the Assistant glows while anything runs and carries the Auto tag with the "Round N of 8" counter; modes glow while they work.
      const live = sts.filter((x) => !x.queued);
      el.classList.toggle('hubGlow', id === 'Assistant' && live.length > 0);
      el.classList.toggle('autoAll', id === 'Assistant' && !!(window.AutoAllUI && AutoAllUI.active()));   // V1.2.35: orange while the top-bar Auto run works
      el.classList.toggle('modeWork', !!(S.nodeById.get(id) || {}).mode && live.some((x) => x.from === id || x.to === id));
      const tagged = id === 'Assistant' ? sts.find((x) => x.auto === 'wait') || sts.find((x) => x.auto) : null;
      if (tagged && !el.autoTag) {
        const n = S.nodeById.get(id), r = radius(n);
        el.autoTag = mk('text', { class: 'autoTag', y: -r - 8 }, el);
      }
      if (el.autoTag) { el.autoTag.textContent = tagged ? (tagged.auto === 'wait' ? 'Waiting for you' : `Auto${tagged.prog ? ' · ' + tagged.prog : ''}`) : ''; el.autoTag.classList.toggle('wait', !!tagged && tagged.auto === 'wait'); }
    }
    // Idle (no step, no selection): lightly highlight the Open handoff lines only.
    const idle = !st && !S.sel && S.data.edges.some((e) => e.kind === 'message');
    for (const e of S.data.edges) {
      const off = st ? !sts.some((x) => e.from === x.from && e.to === x.to) : !!S.sel && e.from !== S.sel && e.to !== S.sel;
      const cl = S.edgeEls.get(e.id).g.classList;
      cl.toggle('dim', off);
      cl.toggle('glow', idle && e.kind === 'message');
      cl.toggle('soft', idle && e.kind !== 'message');
    }
    placeLabels();
  }

  const LESSON = { to: 'Vault Librarian', back: 'Project Manager', color: '#B388FF' };
  const openH = () => ((S.data && S.data.handoffs) || []).filter((h) => (window.HQueue ? HQueue.open(h) : h.status === 'open'));   // V1.2.56-6: same rule as the Overview
  // Open lessons to the Vault Librarian from any role (only roles that exist as nodes).
  const lessonFroms = () => [...new Set(openH().filter((h) => h.tag === 'lesson' && h.to === LESSON.to && h.from !== LESSON.to).map((h) => h.from))].filter((f) => S.nodeById && S.nodeById.has(f));
  const lessonCount = () => openH().filter((h) => h.tag === 'lesson' && h.to === LESSON.to).length;
  const changeBack = () => openH().some((h) => h.tag === 'change' && h.from === LESSON.to && h.to === LESSON.back);
  // "lesson" / "change" labels on the lines while those handoffs are Open.
  // A lesson is "active" only while a live step touches the Vault Librarian (it is really running); otherwise it is only waiting.
  const lessonActive = () => (S.steps || []).some((st) => st.from === LESSON.to || st.to === LESSON.to);
  function updateLessonLabel() {
    // V1.2.19: the labels sit on the line into the Assistant (sender to Assistant); a lesson sent by the Assistant itself uses its line to the Vault Librarian.
    const active = lessonActive(), pairs = lessonFroms().map((f) => (f === 'Assistant' ? ['Assistant', LESSON.to, 'lesson'] : [f, 'Assistant', 'lesson']));
    if (changeBack()) pairs.push([LESSON.to, 'Assistant', 'change']);
    for (const [f, t, txt] of pairs) {
      const el = S.edgeEls.get('m:' + f + '>' + t);
      if (!el) continue;
      const key = 'lessonLbl_' + txt, waiting = txt === 'lesson' && !active;
      if (!el[key]) { el[key] = mk('text', { class: 'lessonlbl' }, el.g); }
      el[key].textContent = waiting ? 'lesson waiting' : txt;
      el.g.classList.toggle('lessonWait', waiting);
      const g = geom({ from: f, to: t });
      el[key].setAttribute('x', g.mid.x); el[key].setAttribute('y', g.mid.y - 12);
    }
    // Waiting lessons: a small purple count badge on the Vault Librarian node (hidden while it is filing them).
    const nel = S.nodeEls && S.nodeEls.get(LESSON.to), cnt = lessonCount();
    if (nel) {
      if (!nel.lessonBadge) {
        const n = S.nodeById.get(LESSON.to), r = radius(n);
        nel.lessonBadge = mk('g', { transform: `translate(${r * 0.8} ${-r * 0.8})` }, nel);
        mk('circle', { r: 10, class: 'lessonWaitBadge' }, nel.lessonBadge);
        nel.lessonBadgeTxt = mk('text', { class: 'lessonWaitBadgeTxt', y: 4 }, nel.lessonBadge);
      }
      nel.lessonBadgeTxt.textContent = String(cnt);
      nel.lessonBadge.style.display = cnt > 0 && !active ? '' : 'none';
    }
  }
  // Walkthrough / live step: an animated dot with an arrowhead moves along the step's edge.
  // If no direct edge exists a temporary curved line is drawn between the two nodes.
  // One moving dot per running project, in that project's color; dots on the same edge sit side by side.
  function buildFx() {
    S.fx.replaceChildren(); S.fxItems = []; S.fxPaths = [];
    const valid = (S.steps || []).filter((st) => S.nodeById.has(st.from) && S.nodeById.has(st.to));
    const total = new Map(), seen = new Map();
    for (const st of valid) { const k = st.from + '>' + st.to; total.set(k, (total.get(k) || 0) + 1); }
    for (const st of valid) {
      const k = st.from + '>' + st.to, i = seen.get(k) || 0, n = total.get(k); seen.set(k, i + 1);
      const e = S.data.edges.find((x) => x.from === st.from && x.to === st.to) || { from: st.from, to: st.to };
      const col = st.color || S.cfg.COLORS.active;
      const path = mk('path', { class: 'fxpath', d: geom(e).d }, S.fx);
      path.style.stroke = col;
      // R5z36: a queued project waits for the role: dotted, dim, no moving arrows, with a small "queued" badge.
      if (st.queued) {
        path.classList.add('fxqueued');
        const mid = path.getPointAtLength(path.getTotalLength() / 2);
        const lbl = mk('text', { class: 'queuelbl', x: mid.x, y: mid.y - 10 + i * 14 }, S.fx);
        lbl.textContent = 'queued'; lbl.style.fill = col;
        S.fxPaths.push({ path, e, it: null, lbl });
        continue;
      }
      // R5z35: arrow count and speed follow the effort level (sparse Low, dense High); all share one path.
      const dn = window.Density.densityFor(st.level), len = path.getTotalLength(), all = [];
      for (let j = 0; j < dn.count; j++) {
        const dot = mk('g', {}, S.fx);
        mk('circle', { r: 6, fill: col }, dot); mk('path', { d: 'M-2.5 -3.5 L3.5 0 L-2.5 3.5 Z', fill: '#fff' }, dot);
        const it = { path, dot, len, off: (i - (n - 1) / 2) * 14, ph: j / dn.count + i * 0.15, ms: S.cfg.DOT_MS / dn.speed };
        S.fxItems.push(it); all.push(it);
      }
      S.fxPaths.push({ path, e, it: all[0], all });
    }
    // Lessons: slower purple dots ONLY while the Vault Librarian is really running; waiting lessons are a dashed line + badge, no dots.
    for (const f of S.nodeById.has(LESSON.to) && lessonActive() ? lessonFroms() : []) {
      for (const [a, b] of hubLegs([{ from: f, to: LESSON.to }]).map((x) => [x.from, x.to])) {
        const e = S.data.edges.find((x) => x.from === a && x.to === b) || { from: a, to: b };
        const path = mk('path', { class: 'fxpath', d: geom(e).d }, S.fx);
        path.style.stroke = LESSON.color;
        const dot = mk('g', {}, S.fx);
        mk('circle', { r: 5, fill: LESSON.color }, dot);
        S.fxItems.push({ path, dot, len: path.getTotalLength(), off: 0, ph: 0.4, ms: S.cfg.DOT_MS * 2 });
        S.fxPaths.push({ path, e, it: S.fxItems[S.fxItems.length - 1] });
      }
    }
    // A change from the Vault Librarian back to the Project Manager: a thin purple line with the label "change".
    if (changeBack() && S.nodeById.has(LESSON.to) && S.nodeById.has(LESSON.back)) {
      for (const x of hubLegs([{ from: LESSON.to, to: LESSON.back }])) {
        const path = mk('path', { class: 'fxpath', d: geom({ from: x.from, to: x.to }).d }, S.fx);
        path.style.stroke = LESSON.color; path.style.strokeWidth = '1.5';
        S.fxPaths.push({ path, e: { from: x.from, to: x.to }, it: null });
      }
    }
  }

  // ---- Springy physics: nodes wobble around their tidy home spots, lines follow as springs. ----
  // ONE requestAnimationFrame loop: fixed 1/60 s physics steps (accumulator), then lines, nodes and dots from the same frame.
  const FIXED_MS = 1000 / 60;
  function redrawLive() {
    const ps = S.data.nodes.map((m) => pos(m.id));
    const cy = ps.reduce((s, q) => s + q.y, 0) / (ps.length || 1);
    for (const n of S.data.nodes) updateNode(n, cy);
    for (const e of S.data.edges) updateEdge(e);
    placeLabels();
    paintTrail();
    for (const x of S.fxPaths) { x.path.setAttribute('d', geom(x.e).d); if (x.lbl) { const m = x.path.getPointAtLength(x.path.getTotalLength() / 2); x.lbl.setAttribute('x', m.x); x.lbl.setAttribute('y', m.y - 10); } if (x.it) { const L = x.path.getTotalLength(); for (const t of x.all || [x.it]) t.len = L; } }
  }
  function buildSim() {
    if (!S.data || !window.Physics) return;
    const nodes = S.data.nodes.map((n) => { const h = S.over[n.id] || S.def[n.id] || { x: 0, y: 0 }; return { id: n.id, x: h.x, y: h.y }; });
    S.sim = Physics.createSim(nodes, S.data.edges.map((e) => ({ from: e.from, to: e.to })));
    for (const n of S.sim.list) { const q = S.live[n.id]; if (q) { n.x = q.x; n.y = q.y; } }
    S.live = {}; for (const n of S.sim.list) S.live[n.id] = n;
  }
  function loop(now) {
    S.raf = 0;
    if (document.hidden) return;
    const sim = simOn(), hasFx = !!(S.fxItems && S.fxItems.length);
    if (!sim && !hasFx) return;
    S.raf = requestAnimationFrame(loop);
    if (sim) {
      S.acc = Math.min(100, (S.acc || 0) + (now - S.last));
      if (forces()) { while (S.acc >= FIXED_MS) { Physics.step(S.sim, 0.5); S.acc -= FIXED_MS; } } else S.acc = 0; // Static: no forces, nodes stay put
      redrawLive();
    }
    S.last = now;
    if (hasFx) {
      const tn = reduced() ? S.t0 : now; // reduced motion: a steady, non-moving set at the same density
      for (const it of S.fxItems) {
        const L = it.len, dist = (((tn - S.t0) / (it.ms || S.cfg.DOT_MS) + it.ph) % 1) * L;
        const p = it.path.getPointAtLength(dist), q = it.path.getPointAtLength(Math.min(L, dist + 2));
        const ang = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
        it.dot.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${ang}) translate(0 ${it.off})`);
      }
    }
  }
  function startSim() {
    if (S.raf || document.hidden) return;
    if (!simOn() && !(S.fxItems && S.fxItems.length)) return;
    S.last = performance.now(); S.acc = 0; S.raf = requestAnimationFrame(loop);
  }
  // Icon-only graph control (reorganize); the icon follows the current state.
  function paintIcons() {
    const r = document.getElementById('reorg');
    const sv = (b) => `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">${b}</svg>`;
    const fo = document.getElementById('follow');
    if (fo) {
      fo.classList.toggle('on', !!S.follow); fo.setAttribute('aria-pressed', S.follow ? 'true' : 'false');
      // Video camera (body, lens, viewfinder) with a small figure in front; slashed and dimmed when off.
      fo.innerHTML = sv('<rect x="1.5" y="4" width="11" height="8" rx="1.5"/><path d="M12.5 7l5-2.5v7L12.5 9"/><circle cx="7" cy="8" r="2"/><circle cx="4" cy="16" r="1.1"/><path d="M4 17.3v1.2"/>' + (S.follow ? '' : '<path d="M2 2l16 16" stroke-width="2"/>'));
      fo.style.opacity = S.follow ? '' : '.6';
    }
    const mo = document.getElementById('motion');
    if (mo) {
      const st = S.mode === 'static';
      mo.setAttribute('aria-pressed', st ? 'true' : 'false'); mo.classList.toggle('on', st);
      mo.title = st ? 'Static: nodes stay put' : 'Fluid: nodes drift';
      // Fluid: wavy lines; Static: a pin.
      mo.innerHTML = st ? sv('<path d="M10 2.5a4.5 4.5 0 0 1 4.5 4.5c0 3-4.5 6.5-4.5 6.5S5.5 10 5.5 7A4.5 4.5 0 0 1 10 2.5z"/><circle cx="10" cy="7" r="1.5"/><path d="M10 13.5v4"/>') : sv('<path d="M2 6c2-2.5 4-2.5 6 0s4 2.5 6 0 3-2 4-1"/><path d="M2 11c2-2.5 4-2.5 6 0s4 2.5 6 0 3-2 4-1"/><path d="M2 16c2-2.5 4-2.5 6 0s4 2.5 6 0 3-2 4-1"/>');
    }
    const j = document.getElementById('jump');
    if (j) { j.innerHTML = sv('<circle cx="10" cy="10" r="6"/><circle cx="10" cy="10" r="1.6"/><path d="M10 1.5v4M10 14.5v4M1.5 10h4M14.5 10h4"/>'); paintJump(); }
    if (r) r.innerHTML = sv('<rect x="3" y="3" width="6" height="6"/><rect x="11" y="3" width="6" height="6"/><rect x="3" y="11" width="6" height="6"/><rect x="11" y="11" width="6" height="6"/>');
  }
  // Reorganize: tidy homes again, forget dragged spots, glide back (about 0.8 s), then fit.
  function reorganize() {
    if (!S.data) return;
    const rb = document.getElementById('reorg');
    if (rb) { rb.classList.add('on'); setTimeout(() => rb.classList.remove('on'), 200); }
    S.over = {};
    if (S.cb.onPositions) S.cb.onPositions({});
    layout();
    if (simOn() && !forces()) { // Static: glide to the tidy spots in ~0.8 s, then stop
      const from = S.sim.list.map((n) => ({ n, x: n.x, y: n.y }));
      const t0 = performance.now(), tk = ++S.glide;
      for (const n of S.sim.list) { const h = S.def[n.id]; if (h) { n.hx = h.x; n.hy = h.y; n.vx = 0; n.vy = 0; n.pinned = false; } }
      for (const l of S.sim.links) l.rest = Math.hypot(l.a.hx - l.b.hx, l.a.hy - l.b.hy);
      const stepG = (now) => {
        if (tk !== S.glide) return;
        const t = Math.min(1, (now - t0) / 800), e = 1 - Math.pow(1 - t, 3);
        for (const f of from) { const h = S.def[f.n.id]; if (h) { f.n.x = f.x + (h.x - f.x) * e; f.n.y = f.y + (h.y - f.y) * e; } }
        redrawLive();
        if (t < 1) requestAnimationFrame(stepG); else fit();
      };
      requestAnimationFrame(stepG);
    } else if (simOn()) {
      const o = S.sim.o, k = o.homeK;
      for (const n of S.sim.list) { const h = S.def[n.id]; if (h) { n.hx = h.x; n.hy = h.y; n.pinned = false; } }
      for (const l of S.sim.links) l.rest = Math.hypot(l.a.hx - l.b.hx, l.a.hy - l.b.hy);
      o.homeK = 0.14; startSim();
      setTimeout(() => { o.homeK = k; fit(); }, 800);
    } else {
      S.live = {};
      redrawLive(); fit();
    }
  }

  function applyStep() {
    noteModes(); paintTrail(); paintNowText();
    if (S.fx) { buildFx(); updateLessonLabel(); }
    if (!S.fx || !S.fxItems.length) {
      if (S.fx) S.fx.style.display = 'none';
      S.steps = (S.steps || []).filter((st) => S.nodeById.has(st.from) && S.nodeById.has(st.to)); S.step = S.steps[0] || null;
      applyDim(); return;
    }
    S.fx.style.display = '';
    applyDim();
    S.t0 = performance.now(); startSim();
  }
  // R5z15: brief colored pulse (4 s) along the sender-to-receiver edge; no extra dots. Does nothing if the two nodes are not linked.
  function pulseEdge(from, to, color) {
    if (!S.data) return;
    // V1.2.19: no direct line between two other nodes; pulse the line from the sender to the Assistant instead.
    const via = from !== 'Assistant' && to !== 'Assistant' ? [from, 'Assistant'] : [from, to];
    const e = S.data.edges.find((x) => (x.from === via[0] && x.to === via[1]) || (x.from === via[1] && x.to === via[0]));
    const el = e && S.edgeEls.get(e.id);
    if (!el) return;
    el.line.style.setProperty('--pulse', color || '#F59E0B');
    el.line.classList.remove('msgPulse'); void el.line.getBoundingClientRect(); el.line.classList.add('msgPulse');
    clearTimeout(el.pulseT); el.pulseT = setTimeout(() => { el.line.classList.remove('msgPulse'); el.line.style.removeProperty('--pulse'); }, 4000);
  }
  // V1.2.19: everything goes through the Assistant. A step between two other nodes becomes two legs (from to Assistant, Assistant to to).
  const HUB = 'Assistant';
  function hubLegs(list) {
    const out = [];
    for (const st of list) {
      if (!st || st.from === HUB || st.to === HUB || st.from === st.to) { out.push(st); continue; }
      out.push({ ...st, to: HUB });
      if (!st.queued) out.push({ ...st, from: HUB, auto: st.auto, prog: st.prog });
    }
    return out;
  }
  // list = [{ from, to, live, color }] (node ids), one per running project; [] clears.
  function setSteps(list) {
    const next = hubLegs(Array.isArray(list) ? list : []);
    const key = (x) => `${x.from}>${x.to}|${x.color || ''}|${x.level || ''}|${x.queued ? 'q' : ''}|${x.auto || ''}`;
    const old = new Set((S.steps || []).map(key));
    const fresh = next.filter((x) => !old.has(key(x)));
    const had = (S.steps || []).length > 0;
    S.steps = next; S.step = S.steps[0] || null; paintJump(); if (S.data) applyStep();
    if (fresh.length) followTo(fresh[fresh.length - 1].from, fresh[fresh.length - 1].to); // most recently changed run
    else if (had && !next.length) followEnd();
  }
  // R5z33: live follow camera. Eases zoom/pan to frame the active pair; a manual wheel, pan or drag cancels the ease only.
  S.follow = (() => { try { return localStorage.getItem('follow') !== '0'; } catch (_) { return true; } })();
  function cancelEase() { if (S.ease) { cancelAnimationFrame(S.ease.raf); S.ease = null; } }
  function easeTo(v) {
    cancelEase();
    if (!v || !Number.isFinite(v.zoom)) return;
    if (reduced()) { S.zoom = v.zoom; S.px = v.px; S.py = v.py; applyView(); return; }
    const a = { zoom: S.zoom, px: S.px, py: S.py }, t0 = performance.now(), dur = 600;
    const e = (S.ease = { raf: 0 });
    const step = (now) => {
      if (S.ease !== e) return;
      const t = Math.min(1, (now - t0) / dur), k = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      S.zoom = a.zoom + (v.zoom - a.zoom) * k; S.px = a.px + (v.px - a.px) * k; S.py = a.py + (v.py - a.py) * k;
      applyView();
      if (t < 1) e.raf = requestAnimationFrame(step); else S.ease = null;
    };
    e.raf = requestAnimationFrame(step);
  }
  // R5z41: after a manual pan/zoom, glide back to the last followed pair 1.5 s after the gesture ends.
  function clearReturn() { if (S.retT) { clearTimeout(S.retT); S.retT = 0; } }
  function scheduleReturn() {
    clearReturn();
    if (!S.follow || !S.followPair || !(S.steps || []).length) return;
    S.retT = setTimeout(() => {
      S.retT = 0;
      if (S.drag) { scheduleReturn(); return; } // pointer still down: never fight it
      if (S.follow && S.followPair && (S.steps || []).length) followTo(S.followPair[0], S.followPair[1]);
    }, 1500);
  }
  function followTo(idA, idB) {
    clearReturn();
    if (!S.follow || !S.data || !S.fitted || !S.nodeById.has(idA)) return;
    S.followPair = [idA, idB];
    let b = idB && idB !== idA && S.nodeById.has(idB) ? idB : null;
    if (!b) { const hub = S.data.nodes.find((n) => n.type === 'hub' && n.id !== idA); b = hub ? hub.id : null; }
    const vp = { w: S.svg.clientWidth || 800, h: S.svg.clientHeight || 600 };
    easeTo(Follow.frameFor(pos(idA), b ? pos(b) : null, vp, S.cfg.GRAPH.fitPad));
  }
  // R5z47: one-shot jump to the active pair; ignores the Follow toggle and leaves it (and its timers) untouched.
  function jumpToCurrent() {
    const st = (S.steps || []).filter((x) => !x.queued).pop() || (S.steps || [])[0];
    if (!st || !S.data || !S.nodeById.has(st.from)) return;
    let b = st.to && st.to !== st.from && S.nodeById.has(st.to) ? st.to : null;
    if (!b) { const hub = S.data.nodes.find((n) => n.type === 'hub' && n.id !== st.from); b = hub ? hub.id : null; }
    const vp = { w: S.svg.clientWidth || 800, h: S.svg.clientHeight || 600 };
    easeTo(Follow.frameFor(pos(st.from), b ? pos(b) : null, vp, S.cfg.GRAPH.fitPad));
  }
  function paintJump() { const j = document.getElementById('jump'); if (j) j.disabled = !(S.steps || []).length; }
  function followEnd() { clearReturn(); S.followPair = null; if (S.follow && S.data) easeTo(fitView()); }
  function setFollow(on) {
    S.follow = !!on;
    try { localStorage.setItem('follow', S.follow ? '1' : '0'); } catch (_) { /* ignore */ }
    if (!S.follow) { cancelEase(); clearReturn(); }
    paintIcons();
  }
  function setStep(step) { setSteps(step ? [step] : []); }

  function render(data, cfg) {
    const prevLessons = S.data ? lessonCount() : -1;
    S.data = data; S.cfg = cfg || S.cfg;
    S.nodeById = new Map(data.nodes.map((n) => [n.id, n]));
    S.edgeById = new Map(data.edges.map((e) => [e.id, e]));
    S.over = data.positions || S.over;
    if (S.sel && !S.nodeById.has(S.sel)) S.sel = null;
    // V1.2.56-6: same `99+` cap as the Overview rows.
    const cnt99 = (n) => (window.HQueue ? HQueue.badgeText(n) : String(n));
    const badgeText = (e) => `${e.kind === 'message' ? (S.cfg.COLORS.tag[e.tag] || S.cfg.COLORS.tag.other).letter || '' : ''}${cnt99(e.count)}`;
    const sig = JSON.stringify([data.nodes.map((n) => [n.id, n.type, n.label, n.color]), data.edges.map((e) => [e.id, e.from, e.to, e.kind, e.tag || '', e.count ? 1 : 0])]);
    if (S.root && sig === S.sig) { // same nodes and edges: update text, badges and bubbles in place, no SVG rebuild
      for (const e of data.edges) { const el = S.edgeEls.get(e.id); if (el && el.badgeTxt) el.badgeTxt.textContent = badgeText(e); }
      updateBubbles(); updateLessonLabel(); applyStep();
      if (!simOn()) redrawLive();
      if (prevLessons > lessonCount()) {
        const el = S.nodeEls.get(LESSON.to);
        if (el) { el.classList.add('lessonpulse'); setTimeout(() => el.classList.remove('lessonpulse'), 1800); }
      }
      return;
    }
    S.sig = sig;
    layout(); assignSlots(); buildSim();
    while (S.svg.firstChild) S.svg.removeChild(S.svg.firstChild);
    S.nodeEls.clear(); S.edgeEls.clear();
    const defs = mk('defs', {}, S.svg);
    const markers = Object.entries(S.cfg.COLORS.edge).map(([kind, color]) => ['arrow-' + kind, color])
      .concat(Object.entries(S.cfg.COLORS.tag).map(([t, d]) => ['arrow-msg-' + t, d.color]));
    for (const [id, color] of markers) {
      const m = mk('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 12, markerHeight: 12, orient: 'auto', markerUnits: 'userSpaceOnUse' }, defs);
      mk('path', { d: 'M0 0L10 5L0 10z', fill: color }, m);
    }
    if (window.NodeArt) NodeArt.defs(defs); // R6b: the one shared glow filter
    S.root = mk('g', {}, S.svg);
    const gEdges = mk('g', {}, S.root);
    S.trailEl = mk('path', { class: 'trailPath', style: 'display:none' }, S.root);
    const gNodes = mk('g', {}, S.root);
    let gi = 0;
    for (const e of data.edges) {
      const g = mk('g', { class: 'edge' }, gEdges);
      const td = e.kind === 'message' ? (S.cfg.COLORS.tag[e.tag] || S.cfg.COLORS.tag.other) : null; // open handoffs are colored by type
      const color = td ? td.color : S.cfg.COLORS.edge[e.kind];
      const grad = window.NodeArt ? NodeArt.gradient(defs, 'lg' + (gi++), color) : null; // R6b: faint gradient line
      const line = mk('path', { class: 'line', stroke: grad ? `url(#${grad.id})` : color, 'marker-end': td ? `url(#arrow-msg-${S.cfg.COLORS.tag[e.tag] ? e.tag : 'other'})` : `url(#arrow-${e.kind})`, 'stroke-opacity': e.kind === 'message' ? 1 : 0.75 }, g);
      if (e.kind === 'message') line.setAttribute('stroke-dasharray', '7 5');
      const hit = mk('path', { class: 'hit' }, g);
      let badge = null, badgeTxt = null;
      if (e.count) {
        badge = mk('g', { class: 'badge' }, g);
        mk('rect', { x: -17, y: -11, width: 34, height: 22, rx: 11, fill: color }, badge);
        badgeTxt = mk('text', { y: 5 }, badge); badgeTxt.textContent = `${td ? td.letter : ''}${cnt99(e.count)}`;
      }
      hit.addEventListener('mousemove', (ev) => { const cur = S.edgeById.get(e.id); showTip(ev, cur ? cur.label : e.label); if (S.hoverEdge !== e.id) { S.hoverEdge = e.id; placeLabels(); } });
      hit.addEventListener('mouseleave', () => { hideTip(); S.hoverEdge = null; placeLabels(); });
      S.edgeEls.set(e.id, { g, line, hit, badge, badgeTxt, grad });
    }
    for (const n of data.nodes) {
      const r = radius(n);
      const g = mk('g', { class: 'node', 'data-id': n.id }, gNodes);
      if (n.type === 'project') mk('rect', { class: 'shape', x: -r, y: -r, width: r * 2, height: r * 2, rx: 8, fill: n.color }, g);
      else mk('circle', { class: 'shape', r, fill: n.color }, g);
      if (window.NodeArt) NodeArt.badge(g, n, r); // R6b: role badge inside the ring (same radius)
      g.stackBg = mk('rect', { class: 'stackBg', rx: 8 }, g); // V1.2.39: dark rounded block behind the label stack
      g.labelEl = mk('text', { y: r + 18 }, g); g.labelEl.textContent = n.label;
      if (n.type === 'assistant') g.nowEl = mk('text', { class: 'nowTxt' }, g);
      g.addEventListener('mousemove', (ev) => { if (!S.drag) showTip(ev, nodeTip(S.nodeById.get(n.id) || n)); });
      g.addEventListener('mouseleave', hideTip);
      S.nodeEls.set(n.id, g);
    }
    S.fx = mk('g', { class: 'fx' }, S.root);
    S.fxItems = [];
    S.fx.style.display = 'none';
    for (const n of data.nodes) updateNode(n);
    for (const e of data.edges) updateEdge(e);
    updateBubbles();
    updateLessonLabel();
    applyStep();
    if (prevLessons > lessonCount()) { // a lesson moved to Done: one brief pulse on the Vault Librarian
      const el = S.nodeEls.get(LESSON.to);
      if (el) { el.classList.add('lessonpulse'); setTimeout(() => el.classList.remove('lessonpulse'), 1800); }
    }
    if (!S.fitted) { fit(); S.fitted = true; } else applyView();
    startSim();
  }

  function fit() {
    if (!S.data) return;
    cancelEase();
    const v = fitView();
    S.zoom = v.zoom; S.px = v.px; S.py = v.py;
    applyView();
  }
  function fitView() {
    const ps = S.data.nodes.map((n) => pos(n.id));
    const pad = S.cfg.GRAPH.fitPad;
    const x0 = Math.min(...ps.map((p) => p.x)) - pad, x1 = Math.max(...ps.map((p) => p.x)) + pad;
    const y0 = Math.min(...ps.map((p) => p.y)) - pad, y1 = Math.max(...ps.map((p) => p.y)) + pad;
    const w = S.svg.clientWidth || 800, h = S.svg.clientHeight || 600;
    const zoom = Math.min(w / (x1 - x0), h / (y1 - y0), 1.5);
    return { zoom, px: w / 2 - ((x0 + x1) / 2) * zoom, py: h / 2 - ((y0 + y1) / 2) * zoom };
  }

  // After a panel resize: keep the zoom, refit only if the graph is no longer on screen.
  function keepVisible() {
    if (!S.data || !S.fitted) return;
    const ps = S.data.nodes.map((n) => pos(n.id));
    const w = S.svg.clientWidth, h = S.svg.clientHeight;
    const cx = (Math.min(...ps.map((p) => p.x)) + Math.max(...ps.map((p) => p.x))) / 2 * S.zoom + S.px;
    const cy = (Math.min(...ps.map((p) => p.y)) + Math.max(...ps.map((p) => p.y))) / 2 * S.zoom + S.py;
    if (cx < 0 || cx > w || cy < 0 || cy > h) fit();
  }

  function select(id, also) {
    S.sel = id && S.nodeById.has(id) ? id : null;
    S.also = S.sel && also && S.nodeById.has(also) ? also : null;
    applyDim();
    if (S.cb.onSelect) S.cb.onSelect(S.sel);
  }

  function init(svg, tip, cb) {
    S.svg = svg; S.tip = tip; S.cb = cb || {};
    paintIcons();
    let rz = 0, d_pid = 0;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.data && S.fitted) fit(); }, 150); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (S.raf) cancelAnimationFrame(S.raf); S.raf = 0; } else startSim(); });
    svg.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      const nodeEl = ev.target.closest && ev.target.closest('.node');
      const id = nodeEl && nodeEl.getAttribute('data-id');
      const p = id ? pos(id) : null;
      S.drag = { id, sx: ev.clientX, sy: ev.clientY, ox: p ? p.x : S.px, oy: p ? p.y : S.py, moved: false };
      d_pid = ev.pointerId; hideTip();
    });
    svg.addEventListener('pointermove', (ev) => {
      const d = S.drag; if (!d) return;
      const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      if (!d.moved) { try { svg.setPointerCapture(d_pid); } catch (_) { /* ignore */ } } // capture only once a real drag starts, so plain clicks reach their targets
      d.moved = true;
      if (d.id) cancelEase();
      if (d.id && simOn() && !forces()) { // Static: the node follows the cursor exactly; nothing else moves
        const n = S.sim.byId.get(d.id);
        if (n) { S.glide++; n.x = d.ox + dx / S.zoom; n.y = d.oy + dy / S.zoom; n.vx = 0; n.vy = 0; d.pinned = true; d.stat = true; redrawLive(); }
      } else if (d.id && simOn()) { // springy drag: the node follows the cursor, neighbours get pulled through the springs
        Physics.pin(S.sim, d.id, d.ox + dx / S.zoom, d.oy + dy / S.zoom); d.pinned = true;
        startSim();
      } else if (d.id) {
        S.over[d.id] = { x: Math.round(d.ox + dx / S.zoom), y: Math.round(d.oy + dy / S.zoom) };
        updateNode(S.nodeById.get(d.id));
        for (const e of S.data.edges) if (e.from === d.id || e.to === d.id) updateEdge(e);
        if ((S.steps || []).some((x) => x.from === d.id || x.to === d.id)) buildFx();
      } else { cancelEase(); S.px = d.ox + dx; S.py = d.oy + dy; svg.classList.add('panning'); applyView(); }
    });
    const end = () => {
      const d = S.drag; S.drag = null; svg.classList.remove('panning');
      if (!d) return;
      if (d.moved && !d.id) scheduleReturn();
      if (!d.moved) {
        select(d.id || null);
        if (S.cb.onNodeClick) {
          const el = d.id && S.svg.querySelector(`.node[data-id="${CSS.escape(d.id)}"]`);
          S.cb.onNodeClick(d.id || null, el ? el.getBoundingClientRect() : null);
        }
      } else if (d.pinned) { // the node stays where it was dropped: its home moves there
        const n = S.sim.byId.get(d.id);
        if (n) {
          n.hx = n.x; n.hy = n.y; n.vx = 0; n.vy = 0; if (!d.stat) Physics.unpin(S.sim, d.id);
          for (const l of S.sim.links) if (l.a === n || l.b === n) l.rest = Math.hypot(l.a.hx - l.b.hx, l.a.hy - l.b.hy);
          S.over[d.id] = { x: Math.round(n.x), y: Math.round(n.y) };
          if (S.cb.onPositions) S.cb.onPositions(S.over);
        }
      }
      else if (d.id && S.cb.onPositions) S.cb.onPositions(S.over);
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', (ev) => {
      ev.preventDefault(); cancelEase(); scheduleReturn(); // restarts the 1.5 s timer on every wheel event
      const g = S.cfg ? S.cfg.GRAPH : { minZoom: 0.2, maxZoom: 3 };
      const rect = svg.getBoundingClientRect(), mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
      const z = Math.min(g.maxZoom, Math.max(g.minZoom, S.zoom * Math.exp(-ev.deltaY * 0.0015)));
      S.px = mx - ((mx - S.px) * z) / S.zoom; S.py = my - ((my - S.py) * z) / S.zoom; S.zoom = z;
      applyView();
    }, { passive: false });
  }

  function toggleMode() {
    S.mode = window.MotionMode.nextMode(S.mode);
    try { localStorage.setItem('motion', S.mode); } catch (_) { /* ignore */ }
    S.glide++;
    if (S.sim) for (const n of S.sim.list) { n.vx = 0; n.vy = 0; if (!n.pinned) { n.hx = n.x; n.hy = n.y; } } // keep nodes where they are when forces change
    if (S.sim) for (const l of S.sim.links) l.rest = Math.hypot(l.a.hx - l.b.hx, l.a.hy - l.b.hy);
    paintIcons(); startSim();
  }
  return { init, render, fit, reorganize, toggleMode, followTo, jumpToCurrent, setFollow, isFollow: () => S.follow, keepVisible, select, setStep, setSteps, pulseEdge, selected: () => S.sel };
})();
