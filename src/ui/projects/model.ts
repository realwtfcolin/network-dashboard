// V1.3.8: pure data for the Projects cards. Usage per project is an ESTIMATE (same rule as the Overview: each rise in
// the bar goes to the project of the round named on that log line), shown in percent, never dollars.
import { PALETTE_ORDER, palette, projectAssignments, type ProjectColor } from '../tokens';
import { buildView, FIVE, roundBars } from '../usage/model';
import { runStatus, type StatusKind } from '../overview/model';
import type { UsageOverview } from '../api';
import type { Project } from '../graph/model';

export type PProject = Project & {
  pauseText?: string | null; waiting?: number; queuedNew?: number;
  gitVer?: { version?: string; changed?: number; dirty?: boolean } | null;
  gh?: { hasRemote: boolean; ahead: number; repoUrl: string } | null; dir?: string;
  lastReportInfo?: { result?: string; round?: string; time?: string } | null;
};

export interface UsageNums { week: number | null; avgFive: number | null }

/** Weekly share and average per 5-hour window (only windows where the project used something), per project. */
export function usageByProject(res: UsageOverview | null, now: number, live: string | null): Map<string, UsageNums> {
  const out = new Map<string, UsageNums>();
  if (!res) return out;
  const v = buildView(res, now, live);
  const parts = v.week.current ? v.week.current.parts : {};
  const projOf = (label: string) => (label && res.roundProject[label]) || '';
  const { rounds } = roundBars((res.points || []).slice().sort((a, b) => a.t - b.t), projOf, Infinity);
  const win = new Map<string, Map<number, number>>();
  for (const r of rounds) {
    if (!r.project) continue;
    const m = win.get(r.project) || new Map<number, number>();
    const k = Math.floor(r.t / FIVE);
    m.set(k, (m.get(k) || 0) + r.pct);
    win.set(r.project, m);
  }
  for (const n of new Set([...Object.keys(parts), ...win.keys(), ...(res.projects || [])])) {
    const w = win.get(n);
    const avg = w && w.size ? [...w.values()].reduce((a, b) => a + b, 0) / w.size : null;
    out.set(n, { week: parts[n] != null ? parts[n] : v.week.current ? 0 : null, avgFive: avg });
  }
  return out;
}

export const pct = (n: number | null | undefined) => (n == null ? '—' : `~${Math.round(n)}%`);

export function versionOf(p: PProject): string {
  const v = p.gitVer && p.gitVer.version;
  return v && v !== 'N/A' ? v : '';
}

/** "V1.3.8: title", or "V1.3.7 (finished)" when no round is queued. */
export function roundLine(p: PProject): string {
  if (p.general) return p.waiting ? `${p.waiting} task${p.waiting === 1 ? '' : 's'} waiting` : 'No task waiting';
  const r = p.currentRound && !/^none$/i.test(p.currentRound) ? p.currentRound : '';
  if (r) return p.roundTitle ? `${r}: ${p.roundTitle}` : r;
  const last = p.lastReportInfo && p.lastReportInfo.round;
  return last ? `${last} (finished)` : 'None queued';
}

export function reportOf(p: PProject): { kind: StatusKind; label: string } | null {
  const info = p.lastReportInfo;
  if (!info || !info.result) return null;
  const m = /^(OK|WARN|FAILED|NEEDS YOU|STOPPED)/i.exec(String(info.result).trim());
  const s = runStatus({ result: m ? m[1].toUpperCase() : '', summary: info.result });
  return { kind: s.kind, label: `${info.round ? info.round + ': ' : ''}${s.label} · ${info.result}` };
}

export type StatusWord = 'Idle' | 'Running' | 'Paused' | 'Needs you';
export function statusOf(p: PProject, mine: boolean): StatusWord {
  if (p.running || mine) return 'Running';
  if (p.paused) return 'Paused';
  const r = reportOf(p);
  return r && r.kind === 'needs' ? 'Needs you' : 'Idle';
}

/** The color a new project would get: the next unused palette color (projectColor's rule), without assigning it. */
export function nextColor(): ProjectColor {
  const used = new Set(Object.values(projectAssignments()));
  const k = PALETTE_ORDER.find((x) => !used.has(x)) ?? PALETTE_ORDER[used.size % PALETTE_ORDER.length];
  return palette[k];
}
