// V1.5.108: turns the brain model into what the two styles draw. Pure maths, import-free (the build's self-test runs it in Node).
// Wireframe = contour lines around the folds (not the triangle mesh); Neural = points sampled on the surface plus short links.
export interface Mesh { v: Float32Array; t: Uint32Array; n: Float32Array }
export interface Net { p: Float32Array; links: Uint16Array; adj: number[][] }

function rng(a: number) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Join vertices that share a place (texture seams split them), so the folds have no gaps. */
function weld(pos: Float32Array, idx: Uint32Array): { v: Float32Array; t: Uint32Array } {
  const seen = new Map<string, number>(), map = new Uint32Array(pos.length / 3), v: number[] = [], t: number[] = [];
  for (let i = 0; i < map.length; i++) {
    const k = [0, 1, 2].map((c) => Math.round(pos[i * 3 + c] * 1e5)).join();
    let j = seen.get(k);
    if (j === undefined) { j = v.length / 3; seen.set(k, j); v.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); }
    map[i] = j;
  }
  for (let i = 0; i < idx.length; i += 3) { const a = map[idx[i]], b = map[idx[i + 1]], c = map[idx[i + 2]]; if (a !== b && b !== c && a !== c) t.push(a, b, c); }
  return { v: Float32Array.from(v), t: Uint32Array.from(t) };
}

/** Turn and size the model for the scene: front of the brain at -x (where Planning sits), 2.3 long, centred on 0.
 *  The model's long axis is z; the cerebellum and stem tell which end is the back (the low part sits behind the middle). */
function orient(v: Float32Array): Float32Array {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  v.forEach((x, i) => { const k = i % 3; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; });
  const c = lo.map((x, k) => (x + hi[k]) / 2), low = lo[1] + (hi[1] - lo[1]) * 0.3;
  let z = 0;
  for (let i = 0; i < v.length; i += 3) if (v[i + 1] < low) z += v[i + 2] - c[2];
  const back = z >= 0 ? 1 : -1, s = 2.3 / (hi[2] - lo[2]), o = new Float32Array(v.length);
  for (let i = 0; i < v.length; i += 3) { o[i] = (v[i + 2] - c[2]) * s * back; o[i + 1] = (v[i + 1] - c[1]) * s; o[i + 2] = -(v[i] - c[0]) * s * back; }
  return o;
}

function normals(v: Float32Array, t: Uint32Array): Float32Array {
  const n = new Float32Array(v.length); let vol = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
    vol += v[a] * x + v[a + 1] * y + v[a + 2] * z;
    for (const k of [a, b, c]) { n[k] += x; n[k + 1] += y; n[k + 2] += z; }
  }
  const sg = vol < 0 ? -1 : 1;   // always point outwards
  for (let i = 0; i < n.length; i += 3) { const l = (Math.hypot(n[i], n[i + 1], n[i + 2]) || 1) * sg; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

export function prepare(pos: Float32Array, idx: Uint32Array): Mesh {
  const w = weld(pos, idx), v = orient(w.v);
  return { v, t: w.t, n: normals(v, w.t) };
}

/** How deep in a groove each vertex sits (above 0 = groove, below 0 = ridge), lightly smoothed. */
function foldField(m: Mesh): Float32Array {
  const N = m.v.length / 3, nb: Set<number>[] = Array.from({ length: N }, () => new Set<number>());
  for (let i = 0; i < m.t.length; i += 3) { const a = m.t[i], b = m.t[i + 1], c = m.t[i + 2]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  let f = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let s = 0, len = 0;
    for (const j of nb[i]) {
      const x = m.v[j * 3] - m.v[i * 3], y = m.v[j * 3 + 1] - m.v[i * 3 + 1], z = m.v[j * 3 + 2] - m.v[i * 3 + 2];
      s += x * m.n[i * 3] + y * m.n[i * 3 + 1] + z * m.n[i * 3 + 2]; len += Math.hypot(x, y, z);
    }
    f[i] = len ? s / len : 0;
  }
  for (let r = 0; r < 3; r++) {
    const g = new Float32Array(N);
    for (let i = 0; i < N; i++) { let s = f[i]; for (const j of nb[i]) s += f[j]; g[i] = s / (nb[i].size + 1); }
    f = g;
  }
  return f;
}

/** Fold lines as segment pairs (xyz xyz ...): the outline of every groove; specks shorter than `minRun` pieces are dropped. */
export function foldLines(m: Mesh, minRun = 10): Float32Array {
  const f = foldField(m), N = f.length, iso = Float32Array.from(f).sort()[Math.floor(N * 0.6)];
  const up = new Map<number, number>();
  const root = (k: number): number => { let r = k; while (up.get(r)! !== r) r = up.get(r)!; while (k !== r) { const nx = up.get(k)!; up.set(k, r); k = nx; } return r; };
  const segs: { k: number; p: number[] }[] = [];
  for (let i = 0; i < m.t.length; i += 3) {
    const keys: number[] = [], p: number[] = [];
    for (let e = 0; e < 3; e++) {
      const x = m.t[i + e], y = m.t[i + ((e + 1) % 3)];
      if (f[x] > iso === f[y] > iso) continue;
      const a = Math.min(x, y), b = Math.max(x, y), u = (iso - f[a]) / (f[b] - f[a]), k = a * N + b;
      keys.push(k); if (!up.has(k)) up.set(k, k);
      for (let c = 0; c < 3; c++) p.push(m.v[a * 3 + c] + (m.v[b * 3 + c] - m.v[a * 3 + c]) * u);
    }
    if (keys.length === 2) { segs.push({ k: keys[0], p }); up.set(root(keys[0]), root(keys[1])); }
  }
  const size = new Map<number, number>();
  for (const s of segs) { const r = root(s.k); size.set(r, (size.get(r) || 0) + 1); }
  return Float32Array.from(segs.filter((s) => size.get(root(s.k))! >= minRun).flatMap((s) => s.p));
}

/** `count` points spread evenly over the surface, each linked to up to 4 near ones. Same seed, same picture. */
export function network(m: Mesh, count: number, seed = 68): Net {
  const T = m.t.length / 3, sum = new Float64Array(T), r = rng(seed), p = new Float32Array(count * 3);
  let area = 0;
  for (let i = 0; i < T; i++) {
    const [a, b, c] = [0, 1, 2].map((k) => m.t[i * 3 + k] * 3), v = m.v;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2; sum[i] = area;
  }
  for (let i = 0; i < count; i++) {
    const want = ((i + r()) / count) * area; let lo = 0, hi = T - 1;
    while (lo < hi) { const h = (lo + hi) >> 1; if (sum[h] < want) lo = h + 1; else hi = h; }
    let x = r(), y = r(); if (x + y > 1) { x = 1 - x; y = 1 - y; }
    const [a, b, c] = [0, 1, 2].map((k) => m.t[lo * 3 + k] * 3);
    for (let k = 0; k < 3; k++) p[i * 3 + k] = m.v[a + k] + (m.v[b + k] - m.v[a + k]) * x + (m.v[c + k] - m.v[a + k]) * y;
  }
  const r2 = (area / count) * 2.4, L: number[] = [], adj: number[][] = Array.from({ length: count }, () => []);
  for (let i = 0; i < count; i++) for (let j = i + 1; j < count && adj[i].length < 4; j++) {
    if (adj[j].length >= 4) continue;
    const x = p[i * 3] - p[j * 3], y = p[i * 3 + 1] - p[j * 3 + 1], z = p[i * 3 + 2] - p[j * 3 + 2];
    if (x * x + y * y + z * z < r2) { adj[i].push(L.length / 2); adj[j].push(L.length / 2); L.push(i, j); }
  }
  return { p, links: Uint16Array.from(L), adj };
}

/** Checks a real model gives a usable picture; returns failure strings. */
export function checkModel(m: Mesh): string[] {
  const f: string[] = [], lines = foldLines(m).length / 6, net = network(m, 1000);
  let low = 0, x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < m.v.length; i += 3) { x0 = Math.min(x0, m.v[i]); x1 = Math.max(x1, m.v[i]); if (m.v[i + 1] < -0.5) low += m.v[i]; }
  if (Math.abs(x1 - x0 - 2.3) > 0.01) f.push('the brain must be 2.3 long, front to back');
  if (low <= 0) f.push('the back (cerebellum, stem) must point to +x');
  if (lines < 1500 || lines > 30000) f.push(`fold lines out of range: ${lines}`);
  if (net.links.length / 2 < 1000 || net.adj.some((a) => a.length > 4)) f.push(`neural links out of range: ${net.links.length / 2}`);
  if ([...net.p].some((x) => !Number.isFinite(x))) f.push('neural points must be real numbers');
  return f;
}
