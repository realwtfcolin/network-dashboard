// V1.5.96: the task categories a Usage Log line can name (`; project=Name`), written by the run scripts (usage-live.mjs).
import { NEUTRAL_COLOR, projectColor, VAULT_COLOR, DEBUGGER_COLOR } from '../tokens';
import { buildView } from './model';
import type { UsageOverview } from '../api';

/** name -> short id for the round bars (a task line has no round) */
export const TASK_IDS: Record<string, string> = { 'General tasks': 'General', 'Vault check': 'Vault', 'Debugging tasks': 'Debug' };

/** Colour of a category: the task cards keep their own accents and never take a project palette colour. */
export const categoryColor = (n: string) =>
  n === 'Vault check' ? VAULT_COLOR.base : n === 'Debugging tasks' ? DEBUGGER_COLOR.base : n === 'General tasks' ? NEUTRAL_COLOR.base : projectColor(n).base;

export function selfTest(): string[] {
  const f: string[] = [];
  const now = Date.now(), M = 60e3;
  const kinds = ['The Hive', ...Object.keys(TASK_IDS)];
  const res: UsageOverview = {
    ok: true, live: null, resets: { five: null, week: null }, roundProject: {}, projects: ['The Hive'],
    points: kinds.map((project, i) => ({ t: now - (kinds.length - i) * M, est: false, five: (i + 1) * 5, weekly: i + 1, label: i ? '' : 'V1.0.1', project })),
  };
  const v = buildView(res, now, null);
  if (kinds.some((k) => !v.names.includes(k))) f.push('names: ' + v.names.join(','));
  if (v.rounds.map((r) => `${r.id}=${r.project}:${r.pct}`).join('|') !== 'V1.0.1=The Hive:5|General=General tasks:5|Vault=Vault check:5|Debug=Debugging tasks:5') f.push('round bars: ' + JSON.stringify(v.rounds));
  return f;
}
