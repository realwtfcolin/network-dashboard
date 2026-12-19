// V1.3.10: the look of a parallel-workers run. Turns `fanout:status` into synthetic graph steps (orange pulses from the
// Assistant to each worker's role node, then back for the merge) and a progress ring per role node. Look only.
import type { FanoutStatus } from '../api';
import type { LiveStep, GNode } from '../graph/model';
import type { ProjectColor } from '../tokens';

export const FANOUT_ORANGE: ProjectColor = { key: 'neutral', base: '#FF9F43', glow: 'rgba(255,159,67,0.45)', tint: 'rgba(255,159,67,0.14)', text: '#FFB874' };
export const isFanoutProject = (name: string) => name.startsWith('fanout:');

/** Role node a worker runs on: its own role when the status carries one, else the Researcher node. */
function roleNode(nodes: GNode[], role?: string): string | null {
  const want = (role || 'Researcher').toLowerCase();
  const hit = nodes.find((n) => n.type === 'agent' && (n.id.toLowerCase() === want || n.label.toLowerCase() === want));
  return hit ? hit.id : null;
}

export interface FanoutLook { steps: LiveStep[]; rings: Map<string, number> }
const NONE: FanoutLook = { steps: [], rings: new Map() };

export function fanoutLook(status: FanoutStatus | null, nodes: GNode[], now: number): FanoutLook {
  if (!status || (status.state !== 'running' && status.state !== 'merging') || !nodes.some((n) => n.id === 'Assistant')) return NONE;
  const steps: LiveStep[] = [], rings = new Map<string, number>();
  const merging = status.state === 'merging';
  for (const w of status.workers) {
    const to = roleNode(nodes, (w as { role?: string }).role);
    if (!to) continue;
    const since = w.startedAt || status.startedAt;
    // A ring fills with the share of workers finished; a running worker shows a quarter turn so it never looks idle.
    const done = status.workers.filter((x) => x.status !== 'running').length / Math.max(1, status.workers.length);
    rings.set(to, Math.max(rings.get(to) || 0, w.status === 'running' ? Math.max(0.25, done) : 1));
    if (!merging && w.status === 'running') steps.push({ project: `fanout:${w.n}`, step: 'fanout', round: '', since, from: 'Assistant', to, level: 'auto' });
    if (merging && w.status === 'done') steps.push({ project: `fanout:merge${w.n}`, step: 'fanout', round: '', since: status.merge.startedAt || since, from: to, to: 'Assistant', level: 'auto' });
  }
  void now;
  return { steps, rings };
}
