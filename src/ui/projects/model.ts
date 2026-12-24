// V1.3.8: pure data for the Projects cards. Usage per project is an ESTIMATE (same rule as the Overview: each rise in
// the bar goes to the project of the round named on that log line), shown in percent, never dollars.
import { PALETTE_ORDER, palette, projectAssignments, type ProjectColor } from '../tokens';
import { buildView, WEEK } from '../usage/model';
import { avgPerWindow, NOT_ASSIGNED, windowShares } from '../usage/windows';
import { runStatus, type StatusKind } from '../overview/model';
import type { UsageOverview } from '../api';
import type { Project } from '../graph/model';

/** V1.5.149: what a Round Report says (core/inboxmessage.js reportFacts). */
export interface RoundFacts { tag: string; changed: string; checked: string[]; left: string; parked: string; cost: string; minutes: string }

export type PProject = Project & {
  pauseText?: string | null; waiting?: number; ownWaiting?: number; vaultWaiting?: number; queuedNew?: number;
  gitVer?: { version?: string; changed?: number; dirty?: boolean } | null;
  gh?: { hasRemote: boolean; ahead: number; repoUrl: string } | null; dir?: string;
  lastReportInfo?: { result?: string; round?: string; time?: string; name?: string; facts?: RoundFacts } | null;
  /** V1.5.30: "V1.3.4 R5" labels from src/core/roundlabel.js ('' for old R-names) and the last round's title */
  roundTag?: string; lastRoundTag?: string; lastRoundTitle?: string;
};

export interface UsageNums {
  week: number | null; avgFive: number | null;
  /** real 5-hour windows in the last 7 days, and how many of them have no real reading (est.) */
  windows: number; est: number;
  /** average per window of the rises that no project could be given (the same for every card) */
  notAssigned: number | null;
}

/** Weekly share and average per 5-hour window (divided by ALL real windows in the last 7 days), per project. */
export function usageByProject(res: UsageOverview | null, now: number, live: string | null): Map<string, UsageNums> {
  const out = new Map<string, UsageNums>();
  if (!res) return out;
  const v = buildView(res, now, live);
  const parts = v.week.current ? v.week.current.parts : {};
  const sh = windowShares((res.points || []).slice().sort((a, b) => a.t - b.t), (p) => p.project || (p.label && res.roundProject[p.label]) || '', now - WEEK, res.live?.fiveResets ?? res.resets.five);
  const na = avgPerWindow(sh, NOT_ASSIGNED);
  for (const n of new Set([...Object.keys(parts), ...Object.keys(sh.sums), ...(res.projects || [])])) {
    out.set(n, { week: parts[n] != null ? parts[n] : v.week.current ? 0 : null, avgFive: avgPerWindow(sh, n), windows: sh.windows, est: sh.est, notAssigned: na });
  }
  return out;
}

/** Tooltip of the card bars, e.g. "Avg 18% per window over 6 windows, 4 of them est." */
export function usageTip(u: UsageNums | undefined): string {
  if (!u) return 'No usage data yet';
  const avg = u.avgFive == null ? 'Avg: no window yet' : `Avg ${Math.round(u.avgFive)}% per window over ${u.windows} window${u.windows === 1 ? '' : 's'}, ${u.est} of them est.`;
  return `Usage this week ${pct(u.week)} (estimate). ${avg}.${u.notAssigned != null ? ` Not assigned to a project: about ${Math.round(u.notAssigned)}% per window.` : ''}`;
}

export const pct = (n: number | null | undefined) => (n == null ? '—' : `~${Math.round(n)}%`);

export function versionOf(p: PProject): string {
  const v = p.gitVer && p.gitVer.version;
  return v && v !== 'N/A' ? v : '';
}

/** V1.5.30: "V1.3.8 R5: title", or "V1.3.7 R4 (finished)" when no round is queued. Old R-names are never shown. */
export function roundLine(p: PProject): string {
  if (p.general) { const n = p.ownWaiting ?? p.waiting; return n ? `${n} task${n === 1 ? '' : 's'} waiting` : 'No task waiting'; }   // V1.5.58: own tasks only
  const queued = !!p.currentRound && !/^none$/i.test(p.currentRound);
  if (queued) return [p.roundTag, p.roundTitle].filter(Boolean).join(': ') || 'Round queued';
  return p.lastRoundTag ? `${p.lastRoundTag} (finished)` : 'None queued';
}

/** The latest report of a project: icon kind, tooltip, status word, title, "V1.x.x R<n>" and file name (for the Open button).
 *  V1.5.30: no description; old R-names are dropped. */
export function reportOf(p: PProject): { kind: StatusKind; label: string; word: string; title: string; round: string; file: string } | null {
  const info = p.lastReportInfo;
  if (!info || !info.result) return null;
  const m = /^(OK|WARN|FAILED|NEEDS YOU|STOPPED)/i.exec(String(info.result).trim());
  const s = runStatus({ result: m ? m[1].toUpperCase() : '', summary: info.result });
  const round = p.lastRoundTag || '', title = p.lastRoundTitle || '';
  return { kind: s.kind, label: [round, title].filter(Boolean).join(': ') + (round || title ? ' · ' : '') + s.label, word: s.label, title, round, file: info.name || '' };
}

export type StatusWord = 'Idle' | 'Running' | 'Paused' | 'Needs you';
export function statusOf(p: PProject, mine: boolean, cleared = false): StatusWord {
  if (p.running || mine) return 'Running';
  if (p.paused) return 'Paused';
  const r = reportOf(p);
  return r && r.kind === 'needs' && !cleared ? 'Needs you' : 'Idle';   // cleared: read or marked done
}

/** The color a new project would get: the next unused palette color (projectColor's rule), without assigning it. */
export function nextColor(): ProjectColor {
  const used = new Set(Object.values(projectAssignments()));
  const k = PALETTE_ORDER.find((x) => !used.has(x)) ?? PALETTE_ORDER[used.size % PALETTE_ORDER.length];
  return palette[k];
}
