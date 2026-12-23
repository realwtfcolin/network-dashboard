// V1.5.108: the 3D brain itself (three.js) on its own canvas under the node canvas, in two styles: Wireframe and Neural.
// It uses the same camera as engine.ts, so nodes and brain turn together. Movement, pulses and glow only while a run is active;
// when nothing changes, nothing is drawn. Without WebGL `ok` is false and the engine keeps its old simple outline.
import { BufferAttribute, BufferGeometry, Camera, Group, LineSegments, Mesh as TMesh, MeshBasicMaterial, Points, Scene as TScene, ShaderMaterial, Vector3, WebGLRenderer } from 'three';
import { pos as posB64, idx as idxB64 } from '../../../assets/anatomical-human-brain.glb?geometry';
import { foldLines, network, prepare, type Mesh, type Net } from './brainGeo';
import { LEVELS, nextLevel, pointsFor, type BrainStyle } from './brainStyle';
import { unitPx, type Cam } from './scene';

const EYE = 3.6, NEAR = 0.05, FAR = 40, PULSES = 140;   // EYE is the viewing distance used by project() in scene.ts
let cache: { mesh: Mesh; lines: Float32Array } | null = null;
function model() {
  if (!cache) {
    const raw = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
    const mesh = prepare(new Float32Array(raw(posB64)), new Uint32Array(raw(idxB64)));
    cache = { mesh, lines: foldLines(mesh) };
  }
  return cache;
}

function token(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseInt((/^#[0-9a-f]{6}$/i.test(v) ? v : fallback).slice(1), 16);
  return new Vector3((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
}

const VERT = `
uniform float uK, uSize; varying float vZ, vX, vRim;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vZ = (mv.z + ${EYE.toFixed(1)}) / uK; vX = position.x;
  vRim = 1.0 - abs(normalize(normalMatrix * normal).z);
  gl_PointSize = uSize * ${EYE.toFixed(1)} / max(0.3, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
// uBack / uFront: strength at the far and near side. uBand: the slow activity band (Wireframe, during a run).
const FRAG = `
uniform vec3 uText, uWork; uniform float uBack, uFront, uRun, uBand, uTint, uRimAmt, uSoft; varying float vZ, vX, vRim;
void main() {
  float d = smoothstep(-0.9, 0.9, vZ);
  float band = 1.0 - smoothstep(0.03, 0.1, abs(vX - uBand));
  vec3 c = mix(uText, uWork, max(max(band, uTint), uRun * 0.25 * d));
  float a = mix(uBack, uFront, d) * (1.0 + uRun * 0.45) + uRimAmt * pow(vRim, 3.0);
  if (uSoft > 0.5) a *= 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));   // round soft halo (points only)
  gl_FragColor = vec4(c, clamp(mix(a, max(a, uFront * 1.7), band), 0.0, 1.0));
}`;

export class BrainGL {
  ok = false;
  private el: HTMLCanvasElement;
  private r: any = null;
  private scene: any; private cam: any; private tilt: any; private turn: any; private wire: any; private neural: any;
  private mats: any[] = [];
  private pulseGeo: any = null; private headGeo: any = null; private pulseGroup: any = null; private rimGlow: any = null; private halo: any = null;
  private net: Net | null = null;
  private pulses: { l: number; fw: boolean; t: number; sp: number }[] = [];
  private level = 0;
  private W = 0; private H = 0;
  private sized = false; private due = 0;
  private key = '';
  private last = 0; private slow = 0; private frames = 0;
  private lost = (e: Event) => { e.preventDefault(); this.ok = false; this.el.style.display = 'none'; };

  constructor(host: HTMLElement) {
    this.el = document.createElement('canvas');   // its own element per engine: a used context can not be opened again
    this.el.className = 'br-gl'; this.el.setAttribute('aria-hidden', 'true');
    try {
      const opt = { alpha: true, antialias: true, depth: true, premultipliedAlpha: true };
      const context = this.el.getContext('webgl2', opt);
      if (!context) return;
      this.r = new WebGLRenderer({ canvas: this.el, context, ...opt });
      this.r.setClearColor(0x000000, 0);
      this.build();
      this.el.addEventListener('webglcontextlost', this.lost);
      host.prepend(this.el);
      this.ok = true;
    } catch (e) { console.warn('3D brain not available, using the simple outline', e); this.r?.dispose(); this.r = null; }
  }

  private mat(back: number, front: number, o: { depthTest?: boolean; size?: number; tint?: number; rim?: number; soft?: boolean } = {}) {
    const m = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: !!o.depthTest,
      uniforms: { uText: { value: token('--text', '#E6E9EF') }, uWork: { value: token('--working', '#D97757') }, uBack: { value: back }, uFront: { value: front },
        uRun: { value: 0 }, uBand: { value: 99 }, uTint: { value: o.tint || 0 }, uRimAmt: { value: o.rim || 0 }, uK: { value: 1 }, uSize: { value: o.size || 1 }, uSoft: { value: o.soft ? 1 : 0 } },
    });
    m.userData.size = o.size || 1;
    this.mats.push(m);
    return m;
  }
  private geo(p: Float32Array, n?: Float32Array, t?: Uint32Array) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p, 3));
    g.setAttribute('normal', new BufferAttribute(n || new Float32Array(p.length).fill(1), 3));
    if (t) g.setIndex(new BufferAttribute(t, 1));
    return g;
  }
  private put(parent: any, o: any, order: number) { o.frustumCulled = false; o.renderOrder = order; parent.add(o); return o; }

  private build() {
    const { mesh, lines } = model();
    this.scene = new TScene(); this.cam = new Camera(); this.cam.position.z = EYE;
    this.tilt = new Group(); this.turn = new Group(); this.wire = new Group(); this.neural = new Group();
    this.scene.add(this.tilt); this.tilt.add(this.turn); this.turn.add(this.wire, this.neural);
    // Wireframe: an invisible solid hides the far lines, a faint fill, the far lines very soft, the near ones clear.
    const body = this.geo(mesh.v, mesh.n, mesh.t), fold = this.geo(lines);
    this.put(this.wire, new TMesh(body, new MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2, side: 2 })), 0);
    this.put(this.wire, new TMesh(body, this.mat(0.035, 0.035, { depthTest: true, rim: 0.1 })), 1);
    this.rimGlow = this.put(this.wire, new TMesh(body, this.mat(0, 0, { depthTest: true, rim: 0.4, tint: 1 })), 1);   // warm edge, only during a run
    this.put(this.wire, new LineSegments(fold, this.mat(0.05, 0.08)), 2);
    this.put(this.wire, new LineSegments(fold, this.mat(0.2, 0.55, { depthTest: true })), 3);
  }

  /** (Re)build the Neural points when the wanted number changes. */
  private setNet(count: number) {
    if (this.net && this.net.p.length === count * 3) return;
    this.neural.traverse((o: any) => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); this.mats = this.mats.filter((m) => m !== o.material); } });
    this.neural.clear();
    const net = this.net = network(model().mesh, count), seg = new Float32Array(net.links.length * 3);
    net.links.forEach((p, i) => seg.set(net.p.subarray(p * 3, p * 3 + 3), i * 3));
    this.put(this.neural, new LineSegments(this.geo(seg), this.mat(0.04, 0.2)), 1);
    this.put(this.neural, new Points(this.geo(net.p), this.mat(0.18, 0.8, { size: 2 })), 2);
    this.pulseGroup = this.put(this.neural, new Group(), 3);
    this.pulseGeo = this.geo(new Float32Array(PULSES * 6)); this.headGeo = this.geo(new Float32Array(PULSES * 3));
    this.put(this.pulseGroup, new LineSegments(this.pulseGeo, this.mat(0.35, 0.95, { tint: 1 })), 3);
    this.put(this.pulseGroup, new Points(this.headGeo, this.mat(0.4, 1, { tint: 1, size: 4 })), 4);
    this.halo = this.put(this.pulseGroup, new Points(this.headGeo, this.mat(0.15, 0.45, { tint: 1, size: 16, soft: true })), 5);
    this.pulses = Array.from({ length: PULSES }, () => ({ l: Math.floor(Math.random() * net.links.length / 2), fw: Math.random() < 0.5, t: Math.random(), sp: 0.5 + Math.random() * 0.8 }));
  }

  /** Pulses run along a link, then hop to the next one; with reduced motion the same links are simply tinted. */
  private movePulses(dt: number, still: boolean) {
    const n = this.net!, trail = this.pulseGeo.attributes.position, head = this.headGeo.attributes.position;
    this.pulses.forEach((q, i) => {
      if (!still) q.t += dt * q.sp * 1.8;
      if (q.t >= 1) {
        const end = n.links[q.l * 2 + (q.fw ? 1 : 0)], next = n.adj[end].filter((x) => x !== q.l);
        if (next.length) { q.l = next[Math.floor(Math.random() * next.length)]; q.fw = n.links[q.l * 2] === end; } else q.fw = !q.fw;
        q.t = 0;
      }
      const a = n.links[q.l * 2 + (q.fw ? 0 : 1)] * 3, b = n.links[q.l * 2 + (q.fw ? 1 : 0)] * 3, t1 = still ? 1 : q.t, t0 = still ? 0 : Math.max(0, t1 - 0.45);
      for (let k = 0; k < 3; k++) {
        const s = n.p[a + k], d = n.p[b + k] - s;
        trail.array[i * 6 + k] = s + d * t0; trail.array[i * 6 + 3 + k] = s + d * t1; head.array[i * 3 + k] = s + d * t1;
      }
    });
    trail.needsUpdate = true; head.needsUpdate = true;
  }

  /** V1.5.129-1: a new buffer costs ~8 ms, so while the size keeps changing the old one is stretched by CSS (the
   *  projection follows W and H, so nodes and brain stay aligned) and settle() makes the new one once it rests. */
  resize(W: number, H: number) {
    this.W = W; this.H = H; this.key = '';
    if (!this.ok || !W || !H) return;
    if (!this.sized) this.alloc(); else this.due = performance.now() + 150;
  }

  /** True when the delayed buffer was just made (it is blank: draw in the same frame). */
  settle(now: number) {
    if (!this.ok || !this.due || now < this.due || !this.W || !this.H) return false;
    this.alloc(); return true;
  }

  private alloc() {
    this.due = 0; this.sized = true; this.key = '';
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, LEVELS[this.level].dpr));
    this.r.setSize(this.W, this.H, false);
  }

  /** Draw one frame if anything changed. `k` is the scene's growth factor (more roles, bigger brain). */
  draw(c: Cam, k: number, style: BrainStyle, show: boolean, run: boolean, reduce: boolean, now: number, color?: string) {
    if (!this.ok) return;
    this.el.style.display = show ? '' : 'none';
    if (!show || !this.W || !this.H) { this.last = 0; return; }
    const moving = run && !reduce;
    const key = [c.yaw, c.pitch, c.S, c.px, c.py, c.yo, k, style, run, reduce, this.level, color].join();
    if (!moving && key === this.key) { this.last = 0; return; }
    this.key = key;
    const ms = this.last ? now - this.last : 0; this.last = now;
    const glow = run && LEVELS[this.level].glow; this.rimGlow.visible = glow;

    this.wire.visible = style === 'wire'; this.neural.visible = style === 'neural';
    if (style === 'neural') { this.setNet(pointsFor(this.level, this.W, this.H)); this.pulseGroup.visible = run; this.halo.visible = glow; if (run) this.movePulses(Math.min(0.05, ms / 1000), reduce); }
    this.tilt.rotation.x = c.pitch; this.turn.rotation.y = c.yaw; this.turn.position.y = c.yo; this.turn.scale.setScalar(k);
    const f = EYE * unitPx(c) * c.S, band = moving && style === 'wire' ? -1.3 + ((now / 1000 * 0.3) % 1) * 2.6 : 99;
    this.cam.projectionMatrix.set(2 * f / this.W, 0, -2 * c.px / this.W, 0, 0, 2 * f / this.H, 2 * c.py / this.H, 0,
      0, 0, (FAR + NEAR) / (NEAR - FAR), 2 * FAR * NEAR / (NEAR - FAR), 0, 0, -1, 0);
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
    const hi = token('--working', '#D97757');   // V1.5.121: the running project's colour when a step is shown
    if (color) { const n = parseInt(color.slice(1), 16); hi.set((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); }
    for (const m of this.mats) { const u = m.uniforms; u.uWork.value = hi; u.uRun.value = run ? 1 : 0; u.uBand.value = band; u.uK.value = k; u.uSize.value = m.userData.size * this.r.getPixelRatio(); }
    this.r.render(this.scene, this.cam);

    // measure only steady movement; a long gap is a hidden window, not a slow one
    if (moving && ms > 0 && ms < 250) {
      this.slow += ms; this.frames++;
      if (this.frames >= 60) { const lv = nextLevel(this.level, this.slow / this.frames); this.slow = 0; this.frames = 0; if (lv !== this.level) { this.level = lv; this.due = 1; } }
    }
  }

  destroy() {
    this.ok = false;
    this.el.removeEventListener('webglcontextlost', this.lost);
    this.scene?.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.r?.dispose(); this.r?.forceContextLoss(); this.r = null;
    this.el.remove();
  }
}
