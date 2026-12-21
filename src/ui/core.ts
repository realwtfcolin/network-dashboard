// V1.3.1 (R7b): adapter over the shared pure modules in src/core and the avatar art (all unchanged).
// V1.3.3: they are classic scripts; the `nd-classic-esm` plugin (vite.config.ts) gives each a default
// export in dev and in the build alike, so nothing here reads window.X any more.
import physicsMod from '../core/physics.js';
import densityMod from '../core/density.js';
import loadMod from '../core/load.js';
import layoutMod from '../core/layout.js';
import tidyMod from '../core/tidy.js';
import gateMod from '../core/gate.js';
import usageLogMod from '../core/usagelog.js';
import avatarsMod from '../renderer/art/avatars.js';
import ownerInboxMod from '../core/ownerinbox.js';
import soundRulesMod from '../core/soundrules.js';

export interface SimNode { id: string; hx: number; hy: number; x: number; y: number; vx: number; vy: number; pinned: boolean }
export interface Sim { list: SimNode[]; byId: Map<string, SimNode>; o: Record<string, unknown> }
export interface PhysicsApi {
  createSim(nodes: { id: string; x: number; y: number }[], links: { from: string; to: string }[], opts?: Record<string, unknown>): Sim;
  step(sim: Sim, dt: number): number;
  pin(sim: Sim, id: string, x: number, y: number): void;
  unpin(sim: Sim, id: string): void;
}
export interface DensityApi { densityFor(level: unknown): { count: number; speed: number } }
export interface LoadApi { loadLevel(n: number): { count: number; level: string; label: string; fill: number } }
export interface LayoutApi { GRAPH_MIN: number }
/** V1.5.69: a soft backdrop of the Graph (id 'tasks' | 'projects') in world units. */
export interface GraphArea { id: string; title: string; x: number; y: number; w: number; h: number }
export interface TidyApi {
  tidyLayout(nodes: unknown[], g: unknown, edges: unknown[]): Record<string, { x: number; y: number }>;
  tidyAreas(nodes: unknown[]): GraphArea[];
  fitCam(ns: { x: number; y: number; r: number }[], W: number, H: number, areas?: GraphArea[]): { k: number; tx: number; ty: number };
}
export interface GateCheck { id: string; label: string; level: string; text: string }
export interface GateApi {
  gate(checks: GateCheck[] | null, done: boolean): { unlocked: boolean; line: string; failed: GateCheck[] };
  fromRow(r: unknown): GateCheck;
  gitChecks(facts: unknown): GateCheck[];
}
export interface UsageLogApi { highWarning(latest: unknown, nowMs: number): string }
/** V1.3.5: src/core/ownerinbox.js (the old Owner Inbox grouping, unchanged). */
export interface OwnerItem<H> { from: string; summary: string; ask: string | null; title: string | null; decision: string; reason: string | null; details: string; handoff: H }
export interface OwnerInboxApi {
  ownerItems<H>(handoffs: H[] | null | undefined): { items: OwnerItem<H>[]; count: number };
  keyOf(x: unknown): string;
  ageText(date: string, now?: number): string;
  /** V1.5.28-3: open needs-Colin follow-ups (not decisions) that name a project. */
  checksFor<H>(handoffs: H[] | null | undefined, name: string): H[];
}
export interface AvatarsApi { get(roleId: string, size: number, opts?: { running?: boolean; color?: string } | null): SVGSVGElement }

// A module counts as resolved when it has the function the UI calls first; window.X stays as a fallback.
const w = window as unknown as Record<string, unknown>;
const pick = <T,>(mod: unknown, name: string, key: string): T | undefined => {
  for (const m of [mod, w[name]]) {
    if (m && typeof m === 'object' && key in m) return m as T;
  }
  return undefined;
};
const P = pick<PhysicsApi>(physicsMod, 'Physics', 'createSim');
const D = pick<DensityApi>(densityMod, 'Density', 'densityFor');
const Lo = pick<LoadApi>(loadMod, 'Load', 'loadLevel');
const La = pick<LayoutApi>(layoutMod, 'Layout', 'GRAPH_MIN');
const T = pick<TidyApi>(tidyMod, 'Tidy', 'tidyLayout');
const G = pick<GateApi>(gateMod, 'Gate', 'gate');
const U = pick<UsageLogApi>(usageLogMod, 'UsageLog', 'highWarning');
const A = pick<AvatarsApi>(avatarsMod, 'Avatars', 'get');
const OI = pick<OwnerInboxApi>(ownerInboxMod, 'OwnerInbox', 'keyOf');
/** V1.5.26: src/core/soundrules.js (pure sound rules). */
export interface SoundSpec { f: number; to: number; d: number; g: number; t: OscillatorType; f2?: number; at?: number }
export interface SoundSettings { on: boolean; volume: number; hover: boolean; hoverVolume: number }
export interface SoundRulesApi {
  SPEC: Record<string, SoundSpec>; NAMES: string[]; SELECTOR: string;
  soundFor(el: Element | null, fallback: string): string | null;
  hoverGate(): (key: unknown, now: number, blocked: boolean) => boolean;
  gainFor(name: string, s: SoundSettings, focused: boolean): number;
}
export const SoundRules = pick<SoundRulesApi>(soundRulesMod, 'SoundRules', 'gainFor') as SoundRulesApi;

/** Names of the core modules that did not load (empty when all is well); shown by the view error card. */
export const missingCore: string[] = Object.entries({ Physics: P, Density: D, Load: Lo, Layout: La, Tidy: T, Gate: G, UsageLog: U })
  .filter(([, m]) => !m).map(([n]) => n);

export const Physics = P as PhysicsApi;
export const Density = D as DensityApi;
export const Load = Lo as LoadApi;
export const Layout = La as LayoutApi;
export const Tidy = T as TidyApi;
export const Gate = G as GateApi;
export const UsageLog = U as UsageLogApi;
export const Avatars = A;
/** Fallbacks keep the inbox readable if the module ever fails to resolve. */
export const OwnerInbox: OwnerInboxApi = OI || {
  ownerItems: () => ({ items: [], count: 0 }),
  keyOf: (x) => { const h = x as Record<string, string>; return [h.date, h.from, h.to, h.type, h.text].join('|'); },
  ageText: () => '',
  checksFor: () => [],
};
