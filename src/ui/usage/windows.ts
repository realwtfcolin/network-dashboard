// V1.5.17: real 5-hour windows and per-project shares (pure). A window starts where the log shows a reset (the bar
// drops, or 5 hours pass with no line), not at fixed slots from the epoch. Rises with no project stay "Not assigned",
// so the project parts plus Not assigned always equal the total rise; the average divides by ALL windows in the period.
import type { UsagePoint } from '../api';

export const NOT_ASSIGNED = 'Not assigned';
export const UNCLEAR = 'Unclear';
const FIVE_MS = 5 * 3600e3;
const DROP = 2; // a smaller dip is a rounded or replaced estimate, not a reset

/** Window number of each point (points sorted by time). Without any reset in the log: slots anchored at the known reset, else the epoch. */
export function windowIds(pts: UsagePoint[], reset: number | null = null): number[] {
  const ids: number[] = [];
  let id = 0, cut = false;
  pts.forEach((p, i) => {
    const prev = i > 0 ? pts[i - 1] : null;
    if (prev && (p.t - prev.t > FIVE_MS || p.five < prev.five - DROP)) { id++; cut = true; }
    ids.push(id);
  });
  if (cut || !pts.length) return ids;
  const a = reset != null && Number.isFinite(reset) ? reset : 0;
  return pts.map((p) => Math.floor((p.t - a) / FIVE_MS));
}

export interface Shares { windows: number; est: number; sums: Record<string, number>; total: number }

/** Rise of the 5-hour bar since `since`, per project (`projOf` '' = Not assigned); windows counted once each, `est` = windows with no real reading. */
export function windowShares(pts: UsagePoint[], projOf: (p: UsagePoint) => string, since: number, reset: number | null = null): Shares {
  const ids = windowIds(pts, reset);
  const real = new Map<number, boolean>();
  const sums: Record<string, number> = {};
  let total = 0;
  pts.forEach((p, i) => {
    if (p.t < since) return;
    const fresh = i === 0 || ids[i] !== ids[i - 1];
    const d = Math.max(0, fresh ? p.five : p.five - pts[i - 1].five);
    real.set(ids[i], !!real.get(ids[i]) || !p.est);
    const who = projOf(p) || NOT_ASSIGNED;
    sums[who] = (sums[who] || 0) + d;
    total += d;
  });
  return { windows: real.size, est: [...real.values()].filter((r) => !r).length, sums, total };
}

/** Average rise per window for one project; null when the log has no window in the period. */
export const avgPerWindow = (s: Shares, name: string): number | null => (s.windows ? (s.sums[name] || 0) / s.windows : null);

export function selfTest(): string[] {
  const f: string[] = [];
  const H = 3600e3, B = 1000 * FIVE_MS; // B: an epoch slot boundary
  const pt = (t: number, five: number, label = '', project = '', est = false): UsagePoint & { project: string } => ({ t, est, five, weekly: 0, label, project });
  // a window straddling an epoch boundary counts once
  const a = [pt(B - 10 * 60e3, 5), pt(B + 10 * 60e3, 12)];
  const s1 = windowShares(a, () => 'X', 0, B + 2 * H);
  if (s1.windows !== 1) f.push('straddle counts once: ' + s1.windows);
  if (new Set(windowIds(a, null)).size !== 2) f.push('epoch fallback when no reset is known');
  // a drop or a gap starts a new window
  const b = [pt(0, 40), pt(H, 60), pt(2 * H, 3), pt(9 * H, 10)];
  const ids = windowIds(b, null);
  if (ids[0] !== ids[1] || ids[2] === ids[1] || ids[3] === ids[2]) f.push('reset and gap split windows: ' + ids.join(','));
  // two projects sharing a round id are not mixed (the project on the line wins)
  const c = [pt(0, 10, 'V1.0.1', 'A'), pt(H, 30, 'V1.0.1', 'B')];
  const s2 = windowShares(c, (p) => (p as { project?: string }).project || '', 0, null);
  if (s2.sums.A !== 10 || s2.sums.B !== 20) f.push('shared round id mixed: ' + JSON.stringify(s2.sums));
  // unlabeled rises land in Not assigned; parts plus Not assigned equal the total
  const d = [pt(0, 10, 'V1.0.1', 'A'), pt(H, 25), pt(2 * H, 30, 'V1.0.2', 'B')];
  const s3 = windowShares(d, (p) => (p as { project?: string }).project || '', 0, null);
  if (s3.sums[NOT_ASSIGNED] !== 15) f.push('unlabeled in Not assigned: ' + JSON.stringify(s3.sums));
  if (Math.abs(Object.values(s3.sums).reduce((x, y) => x + y, 0) - s3.total) > 1e-9 || s3.total !== 30) f.push('parts plus Not assigned = total');
  // the average divides by all windows (A used 1 of 2 windows)
  const e = [pt(0, 20, 'V1', 'A'), pt(H, 40, 'V1', 'A', true), pt(7 * H, 10, 'V2', 'B', true)];
  const s4 = windowShares(e, (p) => (p as { project?: string }).project || '', 0, null);
  if (s4.windows !== 2 || s4.est !== 1 || avgPerWindow(s4, 'A') !== 20 || avgPerWindow(s4, 'B') !== 5) f.push('average over all windows: ' + JSON.stringify(s4));
  if (avgPerWindow(windowShares([], () => '', 0), 'A') !== null) f.push('no windows gives null');
  return f;
}
