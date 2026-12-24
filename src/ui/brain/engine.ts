// V1.3.14: canvas engine of the Roles & Skills brain (port of the mockup's drawing, interaction and thinking loop).
// Orbit by drag, pan with shift / right / middle drag, wheel zoom at the pointer, double-click reset, slow idle spin.
import type { BrainRole, BrainSkill } from '../api';
import { Avatars } from '../core';

// Role icon for the canvas: the real avatar SVG drawn as an image (cached); null until loaded or for an unknown role, then the initials show.
const roleImgs = new Map<string, HTMLImageElement | null>();
function roleImg(role: string): HTMLImageElement | null {
  let im = roleImgs.get(role);
  if (im === undefined) {
    im = null;
    try {
      if (!Avatars) throw new Error('no avatars');
      const svg = Avatars.get(role, 96);
      if (svg.getAttribute('data-avatar') !== 'unknown') {
        if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
        im = img;
      }
    } catch { im = null; }
    roleImgs.set(role, im);
  }
  return im && im.complete && im.naturalWidth > 0 ? im : null;
}
import { BrainGL } from './brainGL';
import type { BrainStyle } from './brainStyle';
import { buildExternal, buildInternal, hitNode, primaryRoles, project, related, unitPx, type BEdge, type BNode, type Cam, type Scene, type V3 } from './scene';

export type Mode = 'internal' | 'external';
export interface RingInfo { w: number; parts: { color: string; share: number }[] }
/** One thinking step: the task, the skill picked and why; `role` overrides the skill's main role (live runs). */
export interface ThinkStep { task: string; skill: string; role?: string; color?: string }
export interface EngineOpts {
  reduce: () => boolean;
  ring: (role: string) => RingInfo | null;
  onSelect: (id: string) => void;
  onHover: (n: BNode | null, x: number, y: number) => void;
  nextStep: (mode: Mode) => ThinkStep | null;
  /** V1.3.19: true while a run is active; the idle spin, orb breathing and pulses only play then. */
  active: () => boolean;
}

const FONT = '"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif', OR = '#D97757';
const FACES: [number[], V3][] = [[[0, 1, 2, 3], [0, 0, -1]], [[4, 5, 6, 7], [0, 0, 1]], [[0, 1, 5, 4], [0, -1, 0]], [[3, 2, 6, 7], [0, 1, 0]], [[0, 3, 7, 4], [-1, 0, 0]], [[1, 2, 6, 5], [1, 0, 0]]];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
interface Pulse { e: BEdge; t0: number; dur: number; cb: () => void }

export class BrainEngine {
  mode: Mode = 'internal';
  sc: Record<Mode, Scene>;
  cam: Cam = { yaw: 0.5, pitch: 0.16, S: 1, px: 0, py: 0, W: 0, H: 0, yo: 0 };
  sel: string | null = null;
  hov: string | null = null;
  play = true;
  /** V1.5.121: the running project's colour, used for everything the run lights up. */
  private hi = OR;
  private live = false;
  /** V1.5.108: how the 3D brain under the nodes is drawn. */
  style: BrainStyle = 'wire';
  private gl: BrainGL;
  private roles: BrainRole[] = [];
  private loaded = false;
  private cx: CanvasRenderingContext2D;
  private last = 0;
  private gen = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private raf = 0;
  private pulses: Pulse[] = [];
  private drag: { x: number; y: number; pan: boolean; moved: number } | null = null;
  private ro: ResizeObserver;
  /** V1.5.127-1: the host changed size; the next frame resizes and redraws together (never a cleared, blank canvas). */
  private resized = false;
  /** What was last drawn, and when: an unchanged still scene is not drawn again. */
  private key = '';
  private drawn = 0;
  private off: (() => void)[] = [];

  constructor(private cv: HTMLCanvasElement, private host: HTMLElement, private o: EngineOpts) {
    this.cx = cv.getContext('2d')!;
    this.sc = { internal: buildInternal([], []), external: buildExternal([], []) };
    this.gl = new BrainGL(host);
    this.ro = new ResizeObserver(() => { this.resized = true; });
    this.ro.observe(host);
    this.size();
    this.bind();
    this.resetView();
    this.raf = requestAnimationFrame(this.frame);
    this.timer = setTimeout(this.step, 500);
  }

  setData(roles: BrainRole[], skills: BrainSkill[]) {
    this.roles = roles;
    this.sc = { internal: buildInternal(roles, skills), external: buildExternal(roles, skills) };
    this.pulses = []; this.key = '';
    if (!this.loaded) { this.loaded = true; this.resetView(); }   // later reloads keep the view where Colin left it
    this.restart(300);
  }
  setMode(m: Mode) {
    if (this.mode === m) return;
    this.mode = m; this.hov = null; this.pulses = [];
    this.clearAct();
    this.resetView(); this.restart(500);
  }
  setSel(id: string | null) { this.sel = id; this.last = performance.now(); }
  setHov(id: string | null) { this.hov = id; }
  setPlay(on: boolean) { this.play = on; if (on) this.restart(0); else { this.gen++; clearTimeout(this.timer); this.pulses = []; this.clearAct(); } }
  /** Follow the current step again (a new step, the run ended, a mode change). */
  restart(ms: number) { this.gen++; clearTimeout(this.timer); this.timer = setTimeout(this.step, ms); }
  modeOf(id: string): Mode { return this.sc.external.map[id] ? 'external' : 'internal'; }
  has(id: string) { return !!(this.sc.internal.map[id] || this.sc.external.map[id]); }

  resetView = () => {
    const s = this.sc[this.mode];
    Object.assign(this.cam, { yaw: this.mode === 'internal' ? 0.5 : 0.7, pitch: 0.16, S: s.fit || 1, yo: s.yoff || 0, px: 0, py: 0 });
    this.last = performance.now();
  };

  destroy() {
    cancelAnimationFrame(this.raf); clearTimeout(this.timer); this.gen++;
    this.ro.disconnect(); this.off.forEach((f) => f()); this.gl.destroy();
  }

  private size() {
    const r = this.host.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    this.cam.W = r.width; this.cam.H = r.height;
    this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d);
    this.cx.setTransform(d, 0, 0, d, 0, 0);
    this.gl.resize(r.width, r.height);
  }

  private on<K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, opt?: AddEventListenerOptions) {
    this.cv.addEventListener(t, f as EventListener, opt);
    this.off.push(() => this.cv.removeEventListener(t, f as EventListener, opt));
  }

  private bind() {
    const cv = this.cv, c = this.cam;
    this.on('contextmenu', (e) => e.preventDefault());
    this.on('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 2 || e.button === 1, moved: 0 };
      cv.classList.add('drag'); this.last = performance.now();
    });
    this.on('pointermove', (e) => {
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      this.last = performance.now();
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        this.drag.moved += Math.abs(dx) + Math.abs(dy); this.drag.x = e.clientX; this.drag.y = e.clientY;
        if (this.drag.pan) { c.px += dx; c.py += dy; } else { c.yaw += dx * 0.008; c.pitch = Math.max(-1.2, Math.min(1.2, c.pitch + dy * 0.006)); }
        this.o.onHover(null, 0, 0);
        return;
      }
      const n = hitNode(this.sc[this.mode], c, x, y);
      this.hov = n ? n.id : null; cv.style.cursor = n ? 'pointer' : 'grab';
      this.o.onHover(n, x, y);
    });
    this.on('pointerup', (e) => {
      const was = this.drag; this.drag = null; cv.classList.remove('drag');
      if (was && was.moved < 5) {
        const r = cv.getBoundingClientRect(), n = hitNode(this.sc[this.mode], c, e.clientX - r.left, e.clientY - r.top);
        if (n) this.o.onSelect(n.id); else if (this.sel) this.o.onSelect(this.sel);
      }
    });
    this.on('pointerleave', () => { this.hov = null; this.o.onHover(null, 0, 0); });
    this.on('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), mx = e.clientX - r.left - c.W / 2 - c.px, my = e.clientY - r.top - c.H / 2 - c.py;
      const s2 = Math.max(0.55 * (this.sc[this.mode].fit || 1), Math.min(2.6, c.S * Math.exp(-e.deltaY * 0.0015)));
      c.px -= mx * (s2 / c.S - 1); c.py -= my * (s2 / c.S - 1); c.S = s2; this.last = performance.now();
    }, { passive: false });
    this.on('dblclick', () => this.resetView());
  }

  // ---- drawing ----
  private frame = (t: number) => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.resized) { this.resized = false; this.size(); this.key = ''; }
    if (this.gl.settle(t)) this.key = '';
    const c = this.cam, cx = this.cx;
    if (!c.W || !c.H) return;
    if (this.o.active() && !this.o.reduce() && !this.drag && performance.now() - this.last > 2200) c.yaw += 0.0016;
    const sc = this.sc[this.mode];
    // Nothing moving and nothing changed: keep the picture. The half-second redraw picks up late avatars and usage rings.
    const moving = this.pulses.length > 0 || (!this.o.reduce() && (this.o.active() || sc.nodes.some((n) => n.act)));
    const key = [c.yaw, c.pitch, c.S, c.px, c.py, c.yo, c.W, c.H, this.mode, this.style, this.sel, this.hov, this.hi, this.o.reduce(), this.o.active()].join();
    if (!moving && key === this.key && t - this.drawn < 500) return;
    this.key = key; this.drawn = t;
    cx.clearRect(0, 0, c.W, c.H);
    const gl = cx.createRadialGradient(c.W / 2 + c.px, c.H / 2 + c.py, 10, c.W / 2 + c.px, c.H / 2 + c.py, unitPx(c) * 1.7 * c.S);
    gl.addColorStop(0, 'rgba(255,255,255,.07)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = gl; cx.fillRect(0, 0, c.W, c.H);
    const inside = this.mode === 'internal';
    this.gl.draw(c, 1 / (sc.fit || 1), this.style, inside, this.o.active(), this.o.reduce(), t, this.live ? this.hi : undefined);
    if (!inside || !this.gl.ok) this.drawLines(sc.lines, inside ? 0.12 : 0.2);   // the old outline only without WebGL
    const rel = related(sc, this.sel);
    for (const n of sc.nodes) n.q = project(c, n.p);
    for (const e of sc.edges) this.drawEdge(e, rel);
    [...sc.nodes].sort((a, b) => a.q!.z - b.q!.z).forEach((n) => {
      const al = n.type === 'core' ? 1 : Math.max(0.3, Math.min(1, 0.62 + n.q!.z * 0.45));
      if (n.type === 'unit' || n.type === 'blade') this.drawBox(n, al, rel); else this.drawSphere(n, al, rel);
    });
    this.pulses = this.pulses.filter((p) => {
      const k = Math.min(1, (t - p.t0) / p.dur), q = project(c, p.e.at(k));
      cx.save(); cx.shadowColor = this.hi; cx.shadowBlur = 18; cx.fillStyle = this.hi; cx.beginPath(); cx.arc(q.x, q.y, 5.5, 0, 7); cx.fill(); cx.restore();
      if (k >= 1) { p.cb(); return false; }
      return true;
    });
  };

  private drawLines(L: V3[][], al: number) {
    const cx = this.cx; cx.lineWidth = 1;
    for (const l of L) {
      cx.beginPath(); let zs = 0;
      l.forEach((p, i) => { const q = project(this.cam, p); zs += q.z; if (i) cx.lineTo(q.x, q.y); else cx.moveTo(q.x, q.y); });
      const z = zs / l.length;
      cx.strokeStyle = `rgba(255,255,255,${(al * (0.55 + 0.45 * Math.max(-1, Math.min(1, z)))).toFixed(3)})`; cx.stroke();
    }
  }

  private drawEdge(e: BEdge, rel: Set<string> | null) {
    const cx = this.cx, act = e.act, on = !rel || (rel.has(e.a.id) && rel.has(e.b.id) && (e.a.id === this.sel || e.b.id === this.sel));
    const n = e.c ? 16 : 2; cx.beginPath();
    for (let i = 0; i <= n; i++) { const q = project(this.cam, e.at(i / n)); if (i) cx.lineTo(q.x, q.y); else cx.moveTo(q.x, q.y); }
    cx.lineWidth = act ? 2.4 : rel && on ? 1.8 : 1.2;
    cx.strokeStyle = act ? this.hi : rel ? (on ? 'rgba(255,255,255,.75)' : 'rgba(255,255,255,.04)') : e.sec ? 'rgba(255,255,255,.06)' : 'rgba(255,255,255,.16)';
    if (act) { cx.shadowColor = this.hi; cx.shadowBlur = 12; }
    cx.stroke(); cx.shadowBlur = 0;
  }

  private drawSphere(n: BNode, al: number, rel: Set<string> | null) {
    const cx = this.cx, q = n.q!, r = Math.max(3, n.r * q.s), x = q.x, y = q.y, now = performance.now();
    const act = n.act || this.hov === n.id || this.sel === n.id;
    cx.globalAlpha = al * (rel && !rel.has(n.id) ? 0.22 : 1);
    if (n.act) {
      const g = cx.createRadialGradient(x, y, r * 0.4, x, y, r * (2.6 + 0.4 * Math.sin(now / 260)));
      g.addColorStop(0, this.hi + '99'); g.addColorStop(1, this.hi + '00');
      cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r * 3, 0, 7); cx.fill();
    }
    const hot = n.act || n.type === 'core', C = n.act ? rgb(this.hi) : n.type === 'core' ? rgb(OR) : n.type === 'role' ? [196, 208, 240] : [178, 190, 222];   // V1.5.102: all roles share one neutral gray in the brain
    const ph = (n.name.length * 1.7) % 6.28, br = 1 + (this.o.active() ? 0.06 * Math.sin(now / 700 + ph) : 0), rc = (a: number) => `rgba(${C.join(',')},${a})`;
    cx.save(); cx.globalCompositeOperation = 'lighter';
    const hr = r * (n.type === 'role' ? 3.6 : 3.1) * br, hg = cx.createRadialGradient(x, y, r * 0.3, x, y, hr);
    hg.addColorStop(0, rc(hot ? 0.55 : 0.42)); hg.addColorStop(0.35, rc(hot ? 0.2 : 0.14)); hg.addColorStop(1, rc(0));
    cx.fillStyle = hg; cx.beginPath(); cx.arc(x, y, hr, 0, 7); cx.fill(); cx.restore();
    const og = cx.createRadialGradient(x - r * 0.32, y - r * 0.36, r * 0.04, x, y, r);
    og.addColorStop(0, 'rgba(255,255,255,1)'); og.addColorStop(0.28, rc(0.95));
    og.addColorStop(0.78, `rgba(${C.map((v) => Math.round(v * 0.55)).join(',')},.82)`); og.addColorStop(1, `rgba(${C.map((v) => Math.round(v * 0.4)).join(',')},.6)`);
    cx.fillStyle = og; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill();
    cx.lineWidth = act && !n.act ? 2 : 1; cx.strokeStyle = act ? '#fff' : rc(0.55); cx.stroke();
    if (n.type === 'role') {
      const ring = this.o.ring(n.name), rr = r + 5;
      cx.lineWidth = 3.2; cx.lineCap = 'round';
      cx.strokeStyle = 'rgba(255,255,255,.08)'; cx.beginPath(); cx.arc(x, y, rr, 0, 7); cx.stroke();
      if (ring && ring.w > 0) {
        let a = -Math.PI / 2;
        for (const p of ring.parts) { const s = ring.w * p.share * Math.PI * 2; if (s <= 0) continue; cx.strokeStyle = p.color; cx.beginPath(); cx.arc(x, y, rr, a, a + s); cx.stroke(); a += s; }
      }
      cx.lineCap = 'butt';
    }
    if (n.type === 'role' || n.type === 'core') {
      const ic = roleImg(n.type === 'role' ? n.name : 'assistant'), isz = r * 1.5;   // V1.5.133: the centre has the Assistant's icon
      if (ic) { cx.drawImage(ic, x - isz / 2, y - isz / 2, isz, isz); cx.textAlign = 'center'; }
      else { cx.fillStyle = '#fff'; cx.font = `600 ${Math.max(9, r * 0.7)}px ${FONT}`; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(n.m || '', x, y + 1); }
      cx.font = `12px ${FONT}`; cx.fillStyle = 'rgba(232,234,240,.92)'; cx.textBaseline = 'top'; cx.fillText(n.name, x, y + r + (n.type === 'role' ? 10 : 6));
      if (n.reg && n.type === 'role') { cx.font = `10px ${FONT}`; cx.fillStyle = 'rgba(154,163,178,.8)'; cx.fillText(n.reg, x, y + r + 24); }
    } else if ((this.hov === n.id || this.sel === n.id) && !n.act) this.label(n.name, x + r + 7, y);
    if (n.act && n.type !== 'core') this.callout(n.type === 'role' ? 'Using: ' + n.name : n.name, x, y - r - (n.type === 'role' ? 22 : 15));
    cx.globalAlpha = 1;
  }

  private label(text: string, x: number, y: number) {
    const cx = this.cx;
    cx.font = `11.5px ${FONT}`; cx.textAlign = 'left'; cx.textBaseline = 'middle'; cx.lineWidth = 3; cx.strokeStyle = '#0B0D12';
    cx.strokeText(text, x, y); cx.fillStyle = '#fff'; cx.fillText(text, x, y);
  }

  private callout(text: string, x: number, y: number) {
    const cx = this.cx; cx.save(); cx.globalAlpha = 1; cx.font = `600 12px ${FONT}`;
    const w = cx.measureText(text).width + 18, h = 23;
    cx.shadowColor = this.hi; cx.shadowBlur = 16; cx.fillStyle = this.hi; cx.beginPath();
    if (cx.roundRect) cx.roundRect(x - w / 2, y - h / 2, w, h, 11.5); else cx.rect(x - w / 2, y - h / 2, w, h);
    cx.fill(); cx.shadowBlur = 0; cx.fillStyle = '#0B0D12'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(text, x, y + 1); cx.restore();
  }

  private drawBox(n: BNode, al: number, rel: Set<string> | null) {
    const cx = this.cx, c = this.cam, [sx, sy, sz] = n.size!, hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const V = ([[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz], [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] as V3[]).map((v) => project(c, [n.p[0] + v[0], n.p[1] + v[1], n.p[2] + v[2]]));
    const act = n.act || this.hov === n.id || this.sel === n.id, isU = n.type === 'unit';
    const fs = FACES.map(([ix, nm]) => ({ ix, nm, z: ix.reduce((s, i) => s + V[i].z, 0) / 4 })).sort((p, q) => p.z - q.z);
    cx.globalAlpha = al * (rel && !rel.has(n.id) ? 0.25 : 1);
    if (n.act) { cx.shadowColor = this.hi; cx.shadowBlur = 24; }
    const cy = Math.cos(c.yaw), sy2 = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    for (const f of fs) {
      const nx = f.nm[0] * cy + f.nm[2] * sy2, nz = -f.nm[0] * sy2 + f.nm[2] * cy, ny = f.nm[1] * cp - nz * sp, nzz = f.nm[1] * sp + nz * cp;
      if (nzz < -0.02 && !isU) continue;
      const lum = 0.5 + 0.5 * (nx * -0.3 + ny * 0.7 + nzz * 0.6), base = n.act ? rgb(this.hi) : isU ? [44, 48, 60] : [70, 76, 94];
      cx.beginPath(); f.ix.forEach((i, k) => (k ? cx.lineTo(V[i].x, V[i].y) : cx.moveTo(V[i].x, V[i].y))); cx.closePath();
      cx.fillStyle = `rgba(${base.map((v) => Math.round(v * (0.55 + 0.7 * lum))).join(',')},${isU ? 0.88 : 0.96})`; cx.fill();
      cx.lineWidth = 1; cx.strokeStyle = act ? '#fff' : 'rgba(255,255,255,.22)'; cx.stroke();
    }
    cx.shadowBlur = 0;
    const q = project(c, n.p);
    if (isU) {
      const L = project(c, [n.p[0] - sx / 2 - 0.1, n.p[1], n.p[2] + sz / 2]);
      cx.font = `12px ${FONT}`; cx.fillStyle = 'rgba(232,234,240,.92)'; cx.textAlign = 'right'; cx.textBaseline = 'middle'; cx.fillText(n.name, L.x, L.y);
      for (let i = 0; i < 3; i++) {
        const p = project(c, [n.p[0] - sx / 2 + 0.08 + i * 0.07, n.p[1] + sy / 2 - 0.07, n.p[2] + sz / 2]);
        cx.fillStyle = n.act && i === 0 ? this.hi : 'rgba(255,255,255,.55)'; cx.beginPath(); cx.arc(p.x, p.y, Math.max(1.5, 0.02 * p.s), 0, 7); cx.fill();
      }
    } else if ((this.hov === n.id || this.sel === n.id) && !n.act) this.label(n.name, q.x + Math.max(14, 0.2 * q.s), q.y);
    if (n.act) this.callout(isU ? 'Plugin: ' + n.name : n.name, q.x, q.y - Math.max(22, 0.3 * q.s));
    cx.globalAlpha = 1;
  }

  // ---- thinking loop: Assistant -> role (or plugin) -> skill, one card at a time ----
  private clearAct() { for (const s of [this.sc.internal, this.sc.external]) { s.nodes.forEach((n) => { n.act = false; }); s.edges.forEach((e) => { e.act = false; }); } }
  private pulse(e: BEdge, dur: number, cb: () => void, gen: number) { this.pulses.push({ e, t0: performance.now(), dur, cb: () => { if (gen === this.gen) cb(); } }); }

  private step = () => {
    const gen = ++this.gen; clearTimeout(this.timer); this.clearAct(); this.pulses = []; this.live = false;
    if (!this.play) return;
    const st = this.o.nextStep(this.mode);
    if (!st) return;   // nothing running: no pulse, nothing lit; restart() is called when a step arrives
    this.hi = st.color || OR; this.live = true;
    const sc = this.sc[this.mode], ext = this.mode === 'external', rm = this.o.reduce(), core = sc.map.core;
    const S = sc.map['s:' + st.skill] || null;
    const rn = st.role || (S?.skill ? primaryRoles(S.skill, this.roles)[0] : '');
    const mid = ext ? (S ? sc.edges.find((e) => e.b.id === S.id)?.a : undefined) : sc.map['r:' + rn];
    if (!mid) return;
    const E1 = sc.edges.find((e) => e.a.id === 'core' && e.b.id === mid.id), E2 = S ? sc.edges.find((e) => e.a.id === mid.id && e.b.id === S.id) : undefined;
    core.act = true;
    // The highlights stay as long as the step does; only the pulse repeats.
    const light = () => { this.key = ''; mid.act = true; if (E1) E1.act = true; if (S) S.act = true; if (E2) E2.act = true; };
    if (rm) { light(); return; }
    const travel = () => {
      if (gen !== this.gen) return;
      const done = () => { light(); this.timer = setTimeout(travel, 2400); };
      const second = () => { mid.act = true; if (E2) this.pulse(E2, 550, done, gen); else done(); };
      if (E1) this.pulse(E1, 750, second, gen); else second();
    };
    travel();
  };
}
