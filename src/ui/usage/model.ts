// V1.3.2 (R7c): pure usage maths for the Overview. Input is `usage:overview` (Usage Log points, the status-line
// reading, saved resets, round -> project). Per-project numbers are an ESTIMATE: each rise in the bar is given to the
// project of the round named on that log line (lines without a known round go to "Other").
import type { UsageOverview, UsagePoint } from '../api';
import { NOT_ASSIGNED, UNCLEAR, windowIds } from './windows';
import { TASK_IDS } from './categories';

/** Rises with no known project (V1.5.17: was "Other"). */
export const OTHER = NOT_ASSIGNED;
export const H = 3600e3;
export const FIVE = 5 * H;
export const WEEK = 7 * 24 * H;
export const STALE_MS = 10 * 60e3;

export interface StackPoint { t: number; total: number; parts: Record<string, number>; est: boolean; live: boolean }
export interface Range {
  start: number; end: number; reset: number | null;
  pts: StackPoint[];
  /** Value now (0 when the window reset after the last reading); null when there is no reading at all. */
  current: StackPoint | null;
  burn: number; projected: number | null;
}
export interface RoundBar { id: string; project: string; pct: number; t: number }
export interface UsageView {
  empty: boolean; names: string[];
  five: Range; week: Range;
  /** V1.5.110-2: the 5 rounds of the last 7 days that used the most, highest first. */
  rounds: RoundBar[];
  last: { at: number; est: boolean; live: boolean } | null;
}

interface Pt extends UsagePoint { live: boolean; who: string }

/** Next reset after `now`, rolling a past reset forward by whole spans. */
export function nextReset(r: number | null | undefined, span: number, now: number): number | null {
  if (r == null || !Number.isFinite(r)) return null;
  let x = r;
  if (x <= now) x += (Math.floor((now - x) / span) + 1) * span;
  return x;
}

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

// The weekly bar moves in whole percents, so a tick is split by the 5-hour rise each project made since the last tick
// (not given whole to whichever run happened to log it).
function tickShares(pts: Pt[], reset: number | null): Map<Pt, Record<string, number>> {
  const ids = windowIds(pts, reset), out = new Map<Pt, Record<string, number>>();
  let acc: Record<string, number> = {}, week: number | null = null;
  pts.forEach((p, i) => {
    const d = Math.max(0, i === 0 || ids[i] !== ids[i - 1] ? p.five : p.five - pts[i - 1].five);
    acc[p.who] = (acc[p.who] || 0) + d;
    if (i > 0 && p.t - pts[i - 1].t > FIVE) {   // hours with no reading: nobody can say who used that, so it is not assigned
      out.set(p, { [OTHER]: 1 });
      acc = {};
    } else if (week == null || p.weekly > week) {
      const all = sum(acc);
      if (all > 0) out.set(p, Object.fromEntries(Object.entries(acc).map(([n, x]) => [n, x / all])));
      acc = {};
    }
    week = p.weekly;
  });
  return out;
}

function stack(pts: Pt[], key: 'five' | 'weekly', start: number, end: number, shares?: Map<Pt, Record<string, number>>): StackPoint[] {
  const out: StackPoint[] = [];
  let parts: Record<string, number> = {};
  for (const p of pts) {
    if (p.t < start || p.t > end) continue;
    const v = p[key], s = sum(parts);
    if (v >= s) {
      const split = shares?.get(p) || { [p.who]: 1 };
      parts = { ...parts };
      for (const [n, x] of Object.entries(split)) parts[n] = (parts[n] || 0) + (v - s) * x;
    }
    else { const k = s > 0 ? v / s : 0; parts = Object.fromEntries(Object.entries(parts).map(([n, x]) => [n, x * k])); }
    out.push({ t: p.t, total: v, parts, est: p.est, live: p.live });
  }
  return out;
}

function range(all: Pt[], key: 'five' | 'weekly', span: number, resetRaw: number | null, now: number): Range {
  const reset = nextReset(resetRaw, span, now);
  const end = reset ?? now, start = end - span;
  const pts = stack(all, key, start, end, key === 'weekly' ? tickShares(all, null) : undefined);
  // Known window start: the bar is 0% there, so the chart starts from a 0 point.
  if (reset != null && pts.length && pts[0].t > start) pts.unshift({ t: start, total: 0, parts: {}, est: true, live: false });
  const last = pts.length ? pts[pts.length - 1] : null;
  const hadReading = all.length > 0;
  const current = last ? last : hadReading ? { t: now, total: 0, parts: {}, est: true, live: false } : null;
  let burn = 0;
  if (last && reset != null) burn = last.total / Math.max(0.05, (last.t - start) / H);
  else if (pts.length >= 2) { const f = pts[0]; burn = Math.max(0, (last!.total - f.total) / Math.max(0.05, (last!.t - f.t) / H)); }
  const projected = reset != null && current ? current.total + burn * Math.max(0, (end - current.t) / H) : null;
  return { start, end, reset, pts, current, burn, projected };
}

/** Rise of the 5-hour bar on each line that names a round, summed per round (and project); the newest `max` rounds. V1.5.17: windows start at the logged resets (see windows.ts). */
export function roundBars(points: UsagePoint[], projOf: (label: string, p?: UsagePoint) => string, max = 8, reset: number | null = null, since = 0): { rounds: RoundBar[]; avg: number } {
  const by = new Map<string, RoundBar>();
  const ids = windowIds(points, reset);
  points.forEach((p, i) => {
    const id = p.label || TASK_IDS[p.project || ''];
    if (!id || p.t < since) return;
    const d = Math.max(0, i === 0 || ids[i] !== ids[i - 1] ? p.five : p.five - points[i - 1].five);
    const proj = projOf(p.label, p), key = `${id}|${proj}`;
    const r = by.get(key) || { id, project: proj, pct: 0, t: p.t };
    r.pct += d; r.t = p.t;
    by.set(key, r);
  });
  const rounds = [...by.values()].sort((a, b) => a.t - b.t).slice(-max);
  const avg = rounds.length ? rounds.reduce((a, r) => a + r.pct, 0) / rounds.length : 0;
  return { rounds, avg };
}

const FIRST = ['Network Dashboard', 'Clip N Farm'];

export function buildView(res: UsageOverview, now: number, liveProject: string | null): UsageView {
  const projOf = (label: string, p?: UsagePoint) => (p && p.project) || (label && res.roundProject[label]) || OTHER;
  const log = (res.points || []).slice().sort((a, b) => a.t - b.t);
  const all: Pt[] = log.map((p) => ({ ...p, live: false, who: projOf(p.label, p) }));
  const lv = res.live, prev = all.length ? all[all.length - 1] : null;
  if (lv && (!prev || lv.at > prev.t)) {
    const five = lv.five ?? prev?.five, weekly = lv.weekly ?? prev?.weekly;
    if (five != null && weekly != null) all.push({ t: lv.at, est: false, five, weekly, label: '', live: true, who: liveProject || OTHER });
  }
  const five = range(all, 'five', FIVE, lv?.fiveResets ?? res.resets.five, now);
  const week = range(all, 'weekly', WEEK, lv?.weekResets ?? res.resets.week, now);
  const used = new Set<string>([...five.pts, ...week.pts].flatMap((p) => Object.keys(p.parts)));
  const rest = (res.projects || []).filter((n) => !FIRST.includes(n)).sort();
  const names = [...FIRST.filter((n) => (res.projects || []).includes(n) || used.has(n)), ...rest, ...Object.keys(TASK_IDS).filter((n) => used.has(n)), ...(used.has(UNCLEAR) ? [UNCLEAR] : []), ...(used.has(OTHER) ? [OTHER] : [])];
  const rounds = roundBars(log, projOf, 100000, lv?.fiveResets ?? res.resets.five, now - WEEK).rounds.sort((a, b) => b.pct - a.pct).slice(0, 5);
  const l = all.length ? all[all.length - 1] : null;
  return { empty: !all.length, names, five, week, rounds, last: l ? { at: l.t, est: l.est, live: l.live } : null };
}

/** "1h 54m", "3d 4h", "12m", "under 1m". */
export function fmtDur(ms: number): string {
  const m = Math.floor(ms / 60e3);
  if (m < 1) return 'under 1m';
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${mm}m` : `${mm}m`;
}

export function fmtAgo(ms: number): { n: string; unit: string } {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return { n: String(s), unit: 's ago' };
  if (s < 3600) return { n: String(Math.floor(s / 60)), unit: 'min ago' };
  if (s < 86400) return { n: String(Math.floor(s / 3600)), unit: 'h ago' };
  return { n: String(Math.floor(s / 86400)), unit: 'd ago' };
}

/** Visible total of a point with some projects hidden. */
export const visible = (p: StackPoint | null, hidden: Set<string>) =>
  p ? Object.entries(p.parts).reduce((a, [n, v]) => a + (hidden.has(n) ? 0 : v), 0) : 0;
