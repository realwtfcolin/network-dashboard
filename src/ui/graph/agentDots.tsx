// V1.6.14: the agents on the graph: one small robot circle per agent, from the same board as the Agents tab (agents:board).
// Idle ones sit evenly around the Assistant; a busy one glides to its role's node and orbits it. The Stage loop places them.
import { useEffect, useState, type CSSProperties } from 'react';
import { Bot } from 'lucide-react';
import { api } from '../api';
import { agentAccent } from '../agents/AgentCard';
import type { Board } from '../agents/model';
import { onVaultChange } from './useLive';

export interface Dot { name: string; n: number; role: string | null }   // role null: standby
export interface Spot { x: number; y: number; r: number }

const POLL_MS = 5000;   // as the Agents tab: the live logs do not raise vault:changed
const GLIDE_MS = 900;
const ORBIT_MS = 9000;
const GAP = 19;         // from the node's edge to the circle's centre
const HOME = 'Assistant';

/** `beat` changes when a run step does, so a move shows at once. */
export function useAgentDots(beat: unknown): Dot[] {
  const [json, setJson] = useState('[]');
  const [dots, setDots] = useState<Dot[]>([]);
  useEffect(() => {
    let on = true;
    const load = async () => {
      const b = (await api.agentsBoard().catch(() => null)) as (Board & { ok?: boolean }) | null;
      if (!on || !b?.ok) return;
      const cards = [...b.running, ...b.review];
      setJson(JSON.stringify(b.agents.map((a): Dot => {
        const c = a.key ? cards.find((x) => x.key === a.key) : undefined;
        return { name: a.name, n: a.n, role: c ? c.role || HOME : null };
      })));
    };
    void load();
    const t = setInterval(() => { void load(); }, POLL_MS);
    const off = onVaultChange(() => { void load(); }, load);
    return () => { on = false; clearInterval(t); off(); };
  }, [beat]);
  useEffect(() => { setDots(JSON.parse(json) as Dot[]); }, [json]);
  return dots;
}

interface Mem { tag: string; t0: number; fx: number; fy: number; x: number; y: number }

/** Where each circle is this frame. `spot` finds a node by its label (the Assistant when a role has no node). */
export function createPlacer() {
  const mem = new Map<string, Mem>();
  return (dots: Dot[], spot: (label: string) => Spot | null, now: number, reduce: boolean) => {
    const out = new Map<string, Mem>();
    const home = spot(HOME);
    if (!home) return out;
    const where = dots.map((d) => (d.role && spot(d.role) ? d.role : HOME));
    const groups = dots.map((d, i) => `${where[i]}|${d.role ? 'run' : 'idle'}`);
    const first = !mem.size;
    dots.forEach((d, i) => {
      const group = groups[i], at = groups.slice(0, i).filter((g) => g === group).length, of = groups.filter((g) => g === group).length;
      const c = spot(where[i]) || home;
      // Busy circles on the Assistant take a wider ring, clear of the idle ones.
      const rad = c.r + GAP + (d.role && where[i] === HOME ? 26 : 0);
      const turn = d.role && !reduce ? now / ORBIT_MS : 0;
      // An even count of idle circles is turned half a step, so none sits on the node's label below.
      const a = (turn + at / of) * 2 * Math.PI - Math.PI / 2 + (!d.role && of % 2 === 0 ? Math.PI / of : 0);
      const tx = c.x + Math.cos(a) * rad, ty = c.y + Math.sin(a) * rad;
      const tag = `${group}|${at}/${of}`;
      let m = mem.get(d.name);
      if (!m) { m = { tag: first || !d.role ? tag : '', t0: 0, fx: home.x, fy: home.y, x: home.x, y: home.y }; mem.set(d.name, m); }
      if (m.tag !== tag) { m.tag = tag; m.t0 = now; m.fx = m.x; m.fy = m.y; }
      const t = reduce || !m.t0 ? 1 : Math.min(1, (now - m.t0) / GLIDE_MS), k = t * t * (3 - 2 * t);
      m.x = m.fx + (tx - m.fx) * k;
      m.y = m.fy + (ty - m.fy) * k;
      out.set(d.name, m);
    });
    return out;
  };
}

export function AgentDot({ dot, register }: { dot: Dot; register: (el: HTMLDivElement | null) => void }) {
  const label = `${dot.name}, ${dot.role ? `working as ${dot.role}` : 'standby'}`;
  return (
    <div ref={register} className="g-agent" style={agentAccent(dot.name) as CSSProperties} role="img" aria-label={label}>
      <span><Bot size={15} aria-hidden="true" /><b>{dot.n}</b></span>
    </div>
  );
}
