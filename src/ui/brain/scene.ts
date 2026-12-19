// V1.3.14: pure 3D maths of the Roles & Skills brain, ported from notes/mockup/R7 Mockup (brain 3D).html.
// Own perspective projection (no 3D library). Internal scene: the Assistant core, roles as regions of a brain,
// vault skills around their main role. External scene: a server rack, each plugin a slab, each plugin skill a blade.
import type { BrainRole, BrainSkill } from '../api';

export type V3 = [number, number, number];
export interface Cam { yaw: number; pitch: number; S: number; px: number; py: number; W: number; H: number; yo: number }
export interface Proj { x: number; y: number; k: number; z: number; s: number }
export type NodeType = 'core' | 'role' | 'skill' | 'unit' | 'blade';
export interface BNode {
  id: string; type: NodeType; name: string; p: V3; r: number; m?: string; size?: V3; reg?: string;
  role?: BrainRole; skill?: BrainSkill; d?: string; rs?: string[]; act?: boolean; q?: Proj;
}
export interface BEdge { a: BNode; b: BNode; sec: boolean; act: boolean; c?: V3; at: (t: number) => V3 }
export interface Scene { nodes: BNode[]; edges: BEdge[]; map: Record<string, BNode>; lines: V3[][]; fit: number; yoff: number }

export const initials = (n: string) => n.split(' ').map((w) => w[0] || '').join('').slice(0, 2);
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const mid = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const hash = (s: string, m: number, k: number) => { let h = 0; for (const c of s) h = (h * m + c.charCodeAt(0)) % k; return h; };

/** Roles that use a skill, main role first (stable per skill name). */
export function primaryRoles(k: BrainSkill, roles: BrainRole[]): string[] {
  let rs = k.by.split(/,\s*/).map((x) => x.trim()).filter(Boolean);
  if (rs.length === 1 && /any role|all roles/i.test(rs[0])) rs = ['Project Manager', 'Builder', 'Vault Librarian'];
  rs = rs.filter((r) => roles.some((x) => x.n === r));
  if (!rs.length) rs = [roles.some((x) => x.n === 'Project Manager') ? 'Project Manager' : (roles[0]?.n || 'Assistant')];
  const r0 = hash(k.n, 31, 997) % rs.length;
  return rs.slice(r0).concat(rs.slice(0, r0));
}

export const unitPx = (c: Cam) => Math.min(c.W, c.H * 1.3) * 0.35;
export function project(c: Cam, p: V3): Proj {
  const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), x1 = p[0] * cy + p[2] * sy, z1 = -p[0] * sy + p[2] * cy;
  const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), y0 = p[1] + c.yo, y1 = y0 * cp - z1 * sp, z2 = y0 * sp + z1 * cp;
  const f = 3.6, k = f / (f - z2), u = unitPx(c) * c.S;
  return { x: c.W / 2 + c.px + x1 * k * u, y: c.H / 2 + c.py - y1 * k * u, k, z: z2, s: k * u };
}

function edge(a: BNode, b: BNode, sec: boolean, off?: V3): BEdge {
  const e: BEdge = { a, b, sec, act: false, at: (t) => [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t, a.p[2] + (b.p[2] - a.p[2]) * t] };
  if (off) {
    const m = mid(a.p, b.p), c: V3 = [m[0] + off[0], m[1] + off[1], m[2] + off[2]];
    e.c = c;
    e.at = (t) => { const u = 1 - t; return [0, 1, 2].map((i) => u * u * a.p[i] + 2 * u * t * c[i] + t * t * b.p[i]) as V3; };
  }
  return e;
}

function ellipsoid(c: V3, r: V3, lat: number, lon: number, wob: number): V3[][] {
  const w = (th: number, ph: number) => 1 + wob * Math.sin(5 * th + 3 * ph) * Math.cos(2 * ph + th);
  const pt = (th: number, ph: number): V3 => {
    const m = w(th, ph); let y = Math.cos(th) * r[1] * m; if (y < 0) y *= 0.82;
    return [c[0] + r[0] * m * Math.sin(th) * Math.cos(ph), c[1] + y, c[2] + r[2] * m * Math.sin(th) * Math.sin(ph)];
  };
  const L: V3[][] = [];
  for (let i = 1; i < lat; i++) { const th = (Math.PI * i) / lat, l: V3[] = []; for (let j = 0; j <= 44; j++) l.push(pt(th, (2 * Math.PI * j) / 44)); L.push(l); }
  for (let j = 0; j < lon; j++) { const ph = (2 * Math.PI * j) / lon, l: V3[] = []; for (let i = 0; i <= 30; i++) l.push(pt((Math.PI * i) / 30, ph)); L.push(l); }
  return L;
}

// Where each known role sits in the brain, and the region name shown under it.
const RP: Record<string, [number, number, number, string]> = {
  'Project Manager': [-0.72, 0.3, 0.3, 'Planning'], 'Spec Writer': [-0.5, -0.12, 0.42, 'Language'], Builder: [-0.08, 0.56, 0.26, 'Action'],
  'QA Reviewer': [0.38, 0.46, -0.3, 'Checking'], 'Art Director': [0.84, 0.1, 0.1, 'Vision'], Researcher: [-0.2, -0.44, 0.28, 'Knowledge'],
  'Vault Librarian': [0.18, -0.28, -0.3, 'Memory'], Debugger: [0.7, -0.58, 0.02, 'Error correction'], 'Production Director': [0.24, -0.9, 0, 'Output'],
};

function scene(): Scene { return { nodes: [], edges: [], map: {}, lines: [], fit: 1, yoff: 0 }; }
const reg = (sc: Scene, n: BNode) => { sc.nodes.push(n); sc.map[n.id] = n; return n; };

/** Internal brain: grows with more roles (the shell scales by the cube root of the role count). */
export function buildInternal(roles: BrainRole[], skills: BrainSkill[]): Scene {
  const sc = scene();
  const kk = Math.cbrt(Math.max(9, roles.length) / 9);
  sc.fit = 1 / kk; sc.yoff = 0.17 * kk;
  sc.lines = ellipsoid([0, 0, 0], [1.15 * kk, 0.78 * kk, 0.82 * kk], 9, 14, 0.055).concat(ellipsoid([0.72 * kk, -0.52 * kk, 0], [0.36 * kk, 0.22 * kk, 0.32 * kk], 5, 8, 0.05));
  for (let a = 0; a < 8; a++) { const l: V3[] = []; for (let y = -0.6; y >= -1.15; y -= 0.11) l.push([(0.22 + 0.1 * Math.cos(a * 0.785)) * kk, y * kk, 0.1 * kk * Math.sin(a * 0.785)]); sc.lines.push(l); }
  const core = reg(sc, { id: 'core', type: 'core', name: 'Assistant', p: [0.04, 0.02, 0], r: 0.13, m: 'A' });
  const unk = roles.filter((r) => !RP[r.n]);
  for (const r of roles) {
    let q: [number, number, number, string];
    const known = RP[r.n];
    if (known) q = [known[0] * kk, known[1] * kk, known[2] * kk, known[3]];
    else {
      const i = unk.indexOf(r), m = unk.length, ph = Math.acos(1 - (2 * (i + 0.5)) / m), th = i * 2.39996;
      q = [Math.sin(ph) * Math.cos(th) * 0.7 * kk, Math.cos(ph) * 0.45 * kk, Math.sin(ph) * Math.sin(th) * 0.6 * kk, 'New role'];
    }
    const n = reg(sc, { id: 'r:' + r.n, type: 'role', name: r.n, p: [q[0], q[1], q[2]], r: 0.095, m: initials(r.n), role: r, reg: q[3] });
    sc.edges.push(edge(core, n, false, [0, 0.14 * (q[1] > 0 ? 1 : -1), 0.18]));
  }
  const groups: Record<string, { k: BrainSkill; rs: string[] }[]> = {};
  for (const k of skills.filter((x) => x.src !== 'Plugin')) { const rs = primaryRoles(k, roles), pid = 'r:' + rs[0]; (groups[pid] = groups[pid] || []).push({ k, rs }); }
  for (const [pid, arr] of Object.entries(groups)) {
    const p = sc.map[pid] || sc.map['r:Project Manager'] || core, m = arr.length;
    arr.forEach(({ k, rs }, j) => {
      const phi = Math.acos(1 - (2 * (j + 0.5)) / m), th = j * 2.39996, R = 0.27 + 0.07 * (j % 2);
      const d: V3 = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
      const n = reg(sc, { id: 's:' + k.n, type: 'skill', name: k.n, p: add(p.p, mul(d, R)), r: 0.04, skill: k, rs });
      sc.edges.push(edge(p, n, false));
      for (const rn of rs.slice(1)) { const o = sc.map['r:' + rn]; if (o) sc.edges.push(edge(o, n, true)); }
    });
  }
  return sc;
}

export const RACK = { PER: 6, SLOTS: 8 };
/** External rack: 6 plugin bays per rack, 8 skill slots per plugin; new racks appear as plugins are added. */
export function buildExternal(roles: BrainRole[], skills: BrainSkill[]): Scene {
  const sc = scene();
  const { PER, SLOTS } = RACK, UW = 1.4, UH = 0.34, UD = 0.78, STEP = 0.46, RW = 1.56, RD = 0.95, RH = PER * STEP + 0.2, GAP = 0.45, SP = 0.168;
  const unitName = (n: string) => (n.includes(':') ? n.split(':')[0] : /^docx/.test(n) ? 'document skills' : n);
  const G: Record<string, BrainSkill[]> = {};
  for (const k of skills.filter((x) => x.src === 'Plugin')) (G[unitName(k.n)] = G[unitName(k.n)] || []).push(k);
  const names = Object.keys(G), nR = Math.max(1, Math.ceil(names.length / PER)), totW = nR * RW + (nR - 1) * GAP;
  const core = reg(sc, { id: 'core', type: 'core', name: 'Assistant', p: [-(totW / 2) - 0.85, 0.1, 0], r: 0.22, m: 'A' });
  const rect = (x: number, y: number, z: number, w: number, h: number): V3[] => [[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], [x - w / 2, y - h / 2, z]];
  for (let r = 0; r < nR; r++) {
    const ox = -totW / 2 + RW / 2 + r * (RW + GAP), hw = RW / 2, hh = RH / 2, hd = RD / 2;
    const C: V3[] = [[ox - hw, -hh, -hd], [ox + hw, -hh, -hd], [ox + hw, hh, -hd], [ox - hw, hh, -hd], [ox - hw, -hh, hd], [ox + hw, -hh, hd], [ox + hw, hh, hd], [ox - hw, hh, hd]];
    for (const [p, q] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) sc.lines.push([C[p], C[q]]);
    for (let y = -hh + 0.12; y < hh; y += 0.18) { sc.lines.push([[ox - hw, y, hd], [ox - hw + 0.06, y, hd]]); sc.lines.push([[ox + hw - 0.06, y, hd], [ox + hw, y, hd]]); }
    for (let sl = 0; sl < PER; sl++) {
      const idx = r * PER + sl, y = hh - 0.1 - STEP / 2 - sl * STEP;
      if (idx >= names.length) { sc.lines.push(rect(ox, y, hd - 0.04, UW, UH)); continue; }
      const u = names[idx], ks = G[u];
      const un = reg(sc, { id: 'u:' + u, type: 'unit', name: u, p: [ox, y, 0], size: [UW, UH, UD], d: `Plugin package: ${Math.min(ks.length, SLOTS)} of ${SLOTS} skill slots used`, r: 0.2 });
      sc.edges.push(edge(core, un, false, [-0.2, 0.12 * (sl % 2 ? 1 : -1), 0.5]));
      for (let j = 0; j < SLOTS; j++) {
        const x = ox - UW / 2 + 0.1 + j * SP;
        if (j < ks.length) {
          const k = ks[j], n = reg(sc, { id: 's:' + k.n, type: 'blade', name: k.n, p: [x, y, 0.5], size: [0.13, 0.22, 0.34], skill: k, rs: primaryRoles(k, roles), r: 0.17 });
          sc.edges.push(edge(un, n, false));
        } else sc.lines.push(rect(x, y, UD / 2 + 0.005, 0.1, 0.16));
      }
    }
  }
  sc.fit = Math.min(0.52, 1.25 / Math.max(1.6, totW)); sc.yoff = 0;
  return sc;
}

/** Topmost node under a canvas point (nodes must have `q` from the last frame). */
export function hitNode(sc: Scene, c: Cam, x: number, y: number): BNode | null {
  for (const n of sc.nodes) if (!n.q) n.q = project(c, n.p);
  const ns = [...sc.nodes].sort((a, b) => b.q!.z - a.q!.z);
  for (const n of ns) {
    const q = n.q!, dx = x - q.x, dy = y - q.y;
    if (n.type === 'unit') { if (Math.abs(dx) < (n.size![0] / 2) * q.s && Math.abs(dy) < (n.size![1] / 2) * q.s + 6) return n; continue; }
    const rad = (n.type === 'blade' ? 0.2 : n.r) * q.s + 5;
    if (dx * dx + dy * dy < rad * rad) return n;
  }
  return null;
}

/** The ids linked to the selected node (itself and its direct neighbours). */
export function related(sc: Scene, sel: string | null): Set<string> | null {
  if (!sel) return null;
  const s = new Set([sel]);
  for (const e of sc.edges) if (e.a.id === sel || e.b.id === sel) { s.add(e.a.id); s.add(e.b.id); }
  return s;
}

/** selfTest-style check of the maths; returns failure strings (run from the browser console or a harness). */
export function selfTest(): string[] {
  const f: string[] = [];
  const cam: Cam = { yaw: 0, pitch: 0, S: 1, px: 0, py: 0, W: 400, H: 300, yo: 0 };
  const o = project(cam, [0, 0, 0]);
  if (Math.abs(o.x - 200) > 1e-9 || Math.abs(o.y - 150) > 1e-9 || o.k !== 1) f.push('origin should project to the centre');
  if (project(cam, [0, 0, 1]).s <= o.s) f.push('nearer points should look bigger');
  const roles: BrainRole[] = ['Project Manager', 'Builder', 'Brand New'].map((n) => ({ n, kind: 'Mode', d: '', me: '', sk: '', rules: [], hands: [] }));
  const skills: BrainSkill[] = [{ n: 'Run a Round', src: 'Vault', d: '', by: 'Builder', steps: [] }, { n: 'superpowers:x', src: 'Plugin', d: '', by: 'Any role', steps: [] }];
  const a = buildInternal(roles, skills);
  if (!a.map['r:Brand New'] || a.map['r:Brand New'].reg !== 'New role' || !a.map['s:Run a Round'] || a.map['s:superpowers:x']) f.push('internal scene nodes');
  const b = buildExternal(roles, skills);
  if (!b.map['u:superpowers'] || !b.map['s:superpowers:x'] || b.map['s:Run a Round']) f.push('external scene nodes');
  if (primaryRoles(skills[1], roles).length !== 2) f.push('any role maps to the modes that exist');
  const rel = related(a, 'r:Builder');
  if (!rel || !rel.has('core') || !rel.has('s:Run a Round')) f.push('related set');
  return f;
}
