// V1.3.1 (R7b): the full-canvas graph. React renders the structure; one requestAnimationFrame loop steps the shared
// spring physics (src/core/physics.js) and writes node transforms, edge ends and pulse positions directly (no layout
// reads in the loop, so no thrash). Drag a node and it springs home; wheel zooms; drag the background to pan.
import { useCallback, useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { Density, Physics, Tidy, type GraphArea, type Sim } from '../core';
import type { ProjectColor } from '../tokens';
import { GraphNode } from './GraphNode';
import { AgentDot, createPlacer, type Dot } from './agentDots';
import { taskNodeId, type GEdge, type GNode, type LiveStep } from './model';
import type { RunState } from '../projects/runState';

interface StageProps {
  nodes: GNode[];
  edges: GEdge[];
  areas: GraphArea[];   // V1.5.69: the labelled Tasks and Projects backdrops
  shape: string;
  steps: LiveStep[];
  runs: RunState;   // V1.5.138-1: the shared running state
  colorFor: (project: string) => ProjectColor;
  focus: string | null;
  selected: string | null;
  rings?: Map<string, number>;
  hl?: Map<string, string>;   // V1.5.57-5: node id -> ring colour of the role working now
  reduce: boolean;
  agents: Dot[];   // V1.6.14: the robot circles
  onSelect:(id: string | null, el: HTMLElement | null) => void;
  onHover: (id: string | null, el: HTMLElement | null) => void;
}

interface Pulse { key: string; from: string; to: string; ph: number; ms: number; color: string }
interface Seg { x1: number; y1: number; x2: number; y2: number; cx: number; cy: number }
const PULSE_MS = 2200;
const NEUTRAL_EDGE = 'rgba(255,255,255,.17)';
const markId = (c: string) => 'ah-' + c.replace(/[^a-zA-Z0-9]/g, '');
const pairKey = (a: string, b: string) => `${a}>${b}`;

export function Stage(p: StageProps) {
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const nodeEls = useRef(new Map<string, HTMLDivElement>());
  const lineEls = useRef(new Map<string, SVGPathElement>());
  const pulseEls = useRef(new Map<string, SVGCircleElement>());
  const sim = useRef<Sim | null>(null);
  const agentEls = useRef(new Map<string, HTMLDivElement>());
  const placer = useRef(createPlacer());
  const cam = useRef({ tx: 0, ty: 0, k: 1 });
  const drag = useRef<{ id: string; sx: number; sy: number; moved: boolean } | null>(null);
  const pan = useRef<{ sx: number; sy: number; tx: number; ty: number; moved: boolean } | null>(null);
  // V1.3.7-3: two-finger pinch zoom (touch pointers on the stage background).
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; k: number; tx: number; ty: number; cx: number; cy: number } | null>(null);
  const latest = useRef(p); latest.current = p;
  const radius = useMemo(() => new Map(p.nodes.map((n) => [n.id, n.r])), [p.nodes]);
  const radiusRef = useRef(radius); radiusRef.current = radius;

  // Steps: which edges are lit, which pairs need a temporary line, which nodes work, and the moving pulses.
  const live = useMemo(() => {
    const edgeAt = new Map<string, GEdge>();
    for (const e of p.edges) { edgeAt.set(pairKey(e.from, e.to), e); if (!edgeAt.has(pairKey(e.to, e.from))) edgeAt.set(pairKey(e.to, e.from), e); }
    const lit = new Map<string, string>(), tmp: { key: string; from: string; to: string; color: string }[] = [];
    const work = new Map<string, ProjectColor>(), ripple = new Map<string, string>(), pulses: Pulse[] = [];
    const ids = new Set(p.nodes.map((n) => n.id));
    for (const n of p.nodes) if (p.runs.node(n) && !n.neutral) work.set(n.id, n.color);   // V1.5.138-1
    for (const st of p.steps) {
      if (!ids.has(st.from) || !ids.has(st.to)) continue;
      const c = p.colorFor(st.project);
      const e = edgeAt.get(pairKey(st.from, st.to));
      if (e) lit.set(e.id, c.base); else tmp.push({ key: 'tmp:' + st.project, from: st.from, to: st.to, color: c.base });
      work.set(st.to, c);
      // V1.5.69-3: a General-tasks-lane step lights ONLY its own task node (General tasks, Vault check or Debugging tasks), never the others
      const tid = /^General tasks( debug| vault)?$/.test(st.project) ? taskNodeId(st.round, st.text) : null;
      const pn = tid ? p.nodes.find((n) => n.id === tid) : p.nodes.find((n) => n.project && n.project.name === st.project);
      if (pn) work.set(pn.id, c);
      if (tid) { const ae = edgeAt.get(pairKey('Assistant', tid)); if (ae) lit.set(ae.id, c.base); }
      ripple.set(st.to, `${st.project}:${st.since}`);
      const dn = Density.densityFor(st.level);
      for (let j = 0; j < dn.count; j++) pulses.push({ key: `${st.project}:${j}`, from: st.from, to: st.to, ph: j / dn.count, ms: PULSE_MS / dn.speed, color: c.base });
    }
    return { lit, tmp, work, ripple, pulses };
  }, [p.edges, p.nodes, p.steps, p.colorFor, p.runs.running.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveRef = useRef(live); liveRef.current = live;

  // Focus: the chosen project, Colin, the Assistant and the roles on that project's steps stay bright.
  const keep = useMemo(() => {
    if (!p.focus) return null;
    const k = new Set(['Colin', 'Assistant']);
    for (const n of p.nodes) if (n.project && n.project.name === p.focus) k.add(n.id);
    for (const st of p.steps) if (st.project === p.focus) { k.add(st.from); k.add(st.to); }
    return k;
  }, [p.focus, p.nodes, p.steps]);

  const applyCam = useCallback(() => {
    const c = cam.current, w = world.current;
    if (w) w.style.transform = `translate3d(${c.tx}px,${c.ty}px,0) scale(${c.k})`;
  }, []);

  // Fit the home layout into the stage, leaving room for the floating panels.
  const fit = useCallback(() => {
    const st = stage.current, ns = latest.current.nodes;
    if (!st || !ns.length) return;
    const W = st.clientWidth, H = st.clientHeight;
    cam.current = Tidy.fitCam(ns, W, H, latest.current.areas);   // V1.5.69: one shared fit (src/core/tidy.js), also used by the layout selfTest
    applyCam();
  }, [applyCam]);

  // A new set of nodes or edges rebuilds the sim; nodes that stay keep their place and speed.
  useEffect(() => {
    const old = sim.current;
    const s = Physics.createSim(p.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })), p.edges.map((e) => ({ from: e.from, to: e.to })));
    if (old) for (const n of s.list) { const o = old.byId.get(n.id); if (o) { n.x = o.x; n.y = o.y; n.vx = o.vx; n.vy = o.vy; } }
    sim.current = s;
    fit();
  }, [p.shape]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(st);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = st.getBoundingClientRect(), c = cam.current, mx = e.clientX - r.left, my = e.clientY - r.top;
      const k = Math.max(0.25, Math.min(3, c.k * Math.exp(-e.deltaY * 0.0015)));
      cam.current = { k, tx: mx - (mx - c.tx) * (k / c.k), ty: my - (my - c.ty) * (k / c.k) };
      applyCam();
    };
    st.addEventListener('wheel', wheel, { passive: false });
    return () => { ro.disconnect(); st.removeEventListener('wheel', wheel); };
  }, [fit, applyCam]);

  // The one animation loop.
  useEffect(() => {
    let raf = 0, last = performance.now();
    const seg = (s: Sim, a: string, b: string, tip: number): Seg | null => {
      const A = s.byId.get(a), B = s.byId.get(b);
      if (!A || !B) return null;
      const ra = radiusRef.current.get(a) || 24, rb = radiusRef.current.get(b) || 24;
      const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
      if (len < ra + rb + 8) return null;
      // V1.5.25: hand-off lines (not touching the Assistant) bend toward the centre instead of running as straight chords.
      const hub = s.byId.get('Assistant');
      let cx = (A.x + B.x) / 2, cy = (A.y + B.y) / 2;
      if (a !== 'Assistant' && b !== 'Assistant' && hub) { cx += (hub.x - cx) * 0.4; cy += (hub.y - cy) * 0.4; }
      const da = Math.hypot(cx - A.x, cy - A.y) || 1, db = Math.hypot(B.x - cx, B.y - cy) || 1;
      const ax = (cx - A.x) / da, ay = (cy - A.y) / da, bx = (B.x - cx) / db, by = (B.y - cy) / db;
      return { x1: A.x + ax * (ra + 3), y1: A.y + ay * (ra + 3), x2: B.x - bx * (rb + tip), y2: B.y - by * (rb + tip), cx, cy };
    };
    // Only write what changed: rewriting every line on every frame made panning lag.
    const wrote = new WeakMap<Element, string>();
    const put = (el: SVGPathElement, g: Seg | null) => {
      if (!g) { el.style.visibility = 'hidden'; return; }
      el.style.visibility = '';
      const d = `M${g.x1.toFixed(1)} ${g.y1.toFixed(1)} Q${g.cx.toFixed(1)} ${g.cy.toFixed(1)} ${g.x2.toFixed(1)} ${g.y2.toFixed(1)}`;
      if (wrote.get(el) !== d) { wrote.set(el, d); el.setAttribute('d', d); }
    };
    const frame = (now: number) => {
      const dt = Math.min(64, now - last); last = now;
      const s = sim.current, L = latest.current, lv = liveRef.current;
      if (s) {
        if (!L.reduce) Physics.step(s, dt / 33.33);
        for (const n of s.list) {
          const el = nodeEls.current.get(n.id);
          if (!el) continue;
          const at = `translate3d(${n.x.toFixed(1)}px,${n.y.toFixed(1)}px,0)`;
          if (wrote.get(el) !== at) { wrote.set(el, at); el.style.transform = at; }
        }
        const spot = (label: string) => {
          const nd = L.nodes.find((x) => x.label === label), at = nd && s.byId.get(nd.id);
          return nd && at ? { x: at.x, y: at.y, r: nd.r } : null;
        };
        for (const [name, m] of placer.current(L.agents, spot, now, L.reduce)) {
          const el = agentEls.current.get(name);
          if (!el) continue;
          const to = `translate3d(${m.x.toFixed(1)}px,${m.y.toFixed(1)}px,0)`;
          if (wrote.get(el) !== to) { wrote.set(el, to); el.style.transform = to; }
        }
        for (const e of L.edges) { const el = lineEls.current.get(e.id); if (el) put(el, seg(s, e.from, e.to, 7)); }
        for (const t of lv.tmp) { const el = lineEls.current.get(t.key); if (el) put(el, seg(s, t.from, t.to, 7)); }
        if (!L.reduce) for (const pu of lv.pulses) {
          const el = pulseEls.current.get(pu.key);
          if (!el) continue;
          const g = seg(s, pu.from, pu.to, 9);
          if (!g) { el.style.opacity = '0'; continue; }
          const t = (now / pu.ms + pu.ph) % 1;
          const u = 1 - t;
          el.setAttribute('cx', (u * u * g.x1 + 2 * u * t * g.cx + t * t * g.x2).toFixed(1));
          el.setAttribute('cy', (u * u * g.y1 + 2 * u * t * g.cy + t * t * g.y2).toFixed(1));
          el.style.opacity = Math.sin(Math.PI * t).toFixed(2);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const register = useCallback((id: string, el: HTMLDivElement | null) => {
    if (!el) { nodeEls.current.delete(id); return; }
    nodeEls.current.set(id, el);
    const n = sim.current && sim.current.byId.get(id);
    if (n) el.style.transform = `translate3d(${n.x}px,${n.y}px,0)`;
  }, []);
  const lineRef = (key: string) => (el: SVGPathElement | null) => { if (el) lineEls.current.set(key, el); else lineEls.current.delete(key); };
  const pulseRef = (key: string) => (el: SVGCircleElement | null) => { if (el) pulseEls.current.set(key, el); else pulseEls.current.delete(key); };

  const toWorld = (e: PointerEvent) => {
    const r = stage.current!.getBoundingClientRect(), c = cam.current;
    return { x: (e.clientX - r.left - c.tx) / c.k, y: (e.clientY - r.top - c.ty) / c.k };
  };
  const onNodeDown = useCallback((id: string, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id, sx: e.clientX, sy: e.clientY, moved: false };
  }, []);
  const onNodeHover = useCallback((id: string | null) => {
    if (drag.current && drag.current.moved) return;
    latest.current.onHover(id, id ? nodeEls.current.get(id) || null : null);
  }, []);
  const onPick = useCallback((id: string) => latest.current.onSelect(id, nodeEls.current.get(id) || null), []);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (pts.current.has(e.pointerId)) pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pc = pinch.current;
    if (pc && pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()], r = stage.current!.getBoundingClientRect();
      const k = Math.max(0.25, Math.min(3, pc.k * Math.hypot(a.x - b.x, a.y - b.y) / pc.d));
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      cam.current = { k, tx: mx - (pc.cx - pc.tx) * (k / pc.k), ty: my - (pc.cy - pc.ty) * (k / pc.k) };
      applyCam();
      return;
    }
    const d = drag.current, s = sim.current;
    if (d && s) {
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
      if (!d.moved) { d.moved = true; p.onHover(null, null); }
      const w = toWorld(e);
      Physics.pin(s, d.id, w.x, w.y);
      return;
    }
    const pn = pan.current;
    if (pn) {
      if (!pn.moved && Math.hypot(e.clientX - pn.sx, e.clientY - pn.sy) < 4) return;
      pn.moved = true;
      cam.current = { ...cam.current, tx: pn.tx + e.clientX - pn.sx, ty: pn.ty + e.clientY - pn.sy };
      applyCam();
    }
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    pts.current.delete(e.pointerId);
    if (pinch.current) { if (pts.current.size < 2) { pinch.current = null; pan.current = null; } return; }
    const d = drag.current, s = sim.current;
    drag.current = null;
    if (d) {
      if (!d.moved) { p.onSelect(d.id, nodeEls.current.get(d.id) || null); return; }
      if (!s) return;
      Physics.unpin(s, d.id);
      // Reduce motion: no spring-back flight, the node is simply home again.
      const n = s.byId.get(d.id);
      if (p.reduce && n) { n.x = n.hx; n.y = n.hy; n.vx = 0; n.vy = 0; }
      return;
    }
    const pn = pan.current;
    pan.current = null;
    if (pn && !pn.moved) p.onSelect(null, null);
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()], r = e.currentTarget.getBoundingClientRect(), c = cam.current;
      pan.current = null;
      pinch.current = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), k: c.k, tx: c.tx, ty: c.ty, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top };
      return;
    }
    pan.current = { sx: e.clientX, sy: e.clientY, tx: cam.current.tx, ty: cam.current.ty, moved: false };
  };

  const colors = useMemo(() => [...new Set([...live.lit.values(), ...live.tmp.map((t) => t.color)])], [live]);
  return (
    <div ref={stage} className="g-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onDoubleClick={(e) => { if (e.target === stage.current) fit(); }}>
      <div ref={world} className="g-world">
        {p.areas.map((a) => <div key={a.id} className={`g-area g-area-${a.id}`} style={{ left: a.x, top: a.y, width: a.w, height: a.h }} aria-hidden="true"><span>{a.title}</span></div>)}
        <svg className="g-edges" width="1" height="1" aria-hidden="true">
          <defs>
            {['neutral', ...colors].map((c) => (
              <marker key={c} id={markId(c)} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill={c === 'neutral' ? 'rgba(255,255,255,.35)' : c} />
              </marker>
            ))}
          </defs>
          {p.edges.map((e) => {
            const c = live.lit.get(e.id);
            const dim = !!keep && !(keep.has(e.from) && keep.has(e.to));
            return (
              <path key={e.id} fill="none" ref={lineRef(e.id)} className={`g-edge${c ? ' lit' : ''}${e.kind === 'message' ? ' msg' : ''}${dim ? ' dim' : ''}${keep && !dim ? ' hot' : ''}`}
                stroke={c || NEUTRAL_EDGE} markerEnd={`url(#${markId(c || 'neutral')})`} />
            );
          })}
          {live.tmp.map((t) => (
            <path key={t.key} fill="none" ref={lineRef(t.key)} className="g-edge lit tmp" stroke={t.color} markerEnd={`url(#${markId(t.color)})`} />
          ))}
          {!p.reduce && live.pulses.map((pu) => (
            <circle key={pu.key} ref={pulseRef(pu.key)} className="g-pulse" r={4} fill={pu.color} style={{ opacity: 0, color: pu.color }} />
          ))}
        </svg>
        {p.nodes.map((n) => (
          <GraphNode key={n.id} n={n} work={live.work.get(n.id) || null} dim={!!keep && !keep.has(n.id)} sel={p.selected === n.id}
            ripple={live.ripple.get(n.id) || ''} progress={p.rings ? p.rings.get(n.id) : undefined} hl={p.hl ? p.hl.get(n.id) : undefined} reduce={p.reduce} register={register} onDown={onNodeDown} onHover={onNodeHover} onPick={onPick} />
        ))}
        {p.agents.map((a) => <AgentDot key={a.name} dot={a} register={(el) => { if (el) agentEls.current.set(a.name, el); else agentEls.current.delete(a.name); }} />)}
      </div>
    </div>
  );
}
