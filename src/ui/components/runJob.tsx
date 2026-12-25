// V1.6.15-1: what the Run button does once pressed (moved out of RunDock.tsx), shared with the Agents tab's Start button:
// the High confirm, one round or General task, or one task of a role.
import type { ReactNode } from 'react';
import { api } from '../api';
import { UsageLog } from '../core';
import { queueRole, VAULT_ROLE } from '../projects/taskRole';
import type { Project, VaultData } from '../graph/model';

interface Res { ok?: boolean; error?: string }
interface Deps {
  data: VaultData | null;
  levelOf: (p: Project) => string;
  isRunning: (p: Project) => boolean;
  confirm: (title: string, body: ReactNode, ok: string) => Promise<boolean>;
  toast: (msg: string) => void;
  markStarted: (name: string, level: string) => void;
  markEnded: (name: string) => void;
}

export function runJob({ data, levelOf, isRunning, confirm, toast, markStarted, markEnded }: Deps) {
  const sugHigh = (p: Project) => !!(p.suggested && p.suggested.level === 'high');
  async function highOk(p: Project) {
    if (levelOf(p) !== 'high') return true;
    const pts = data?.usagePoints || [];
    const warn = UsageLog.highWarning(pts[pts.length - 1] || null, Date.now());
    if (warn) return confirm('Run on High?', <><p className="g-warn">{warn}</p><p>{p.name}: High uses more of your usage. Continue?</p></>, 'Run on High');
    if (sugHigh(p)) return true;
    return confirm('Run on High?', <p>{p.name}: High uses more of your usage (stronger models, more effort). Continue?</p>, 'Run on High');
  }

  async function startOne(p: Project) {
    if (isRunning(p)) return;
    const level = levelOf(p);
    markStarted(p.name, level);
    const r = (await api.runStart({ project: p.name, dryRun: false, level })) as Res | null;
    if (!r || !r.ok) { markEnded(p.name); toast(`Could not start ${p.name}: ${(r && r.error) || 'no answer'}`); return; }
    toast(`Run round started: ${p.name}`);
  }

  // V1.5.64: one task of a role (queue it, then the normal one-task run with that role). Same gate and High confirm as every run.
  async function runRoleOnce(p: Project & { label: string; taskRole: string }) {
    if (isRunning(p)) return;
    const level = levelOf(p);
    markStarted(p.name, level);
    const q = await queueRole(p.taskRole);
    if (!q.ok) { markEnded(p.name); toast(q.error || 'Could not queue it'); return; }
    const r = (await api.runStart({ project: p.name, dryRun: false, level, kinds: [], role: p.taskRole, ...(p.taskRole === VAULT_ROLE ? { queue: 'vault' } : {}) })) as Res | null;
    if (!r || !r.ok) { markEnded(p.name); toast(`Could not start ${p.label}: ${(r && r.error) || 'no answer'}`); return; }
    toast(`${p.label} started`);
  }

  return { highOk, startOne, runRoleOnce };
}
