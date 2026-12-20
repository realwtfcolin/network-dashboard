// V1.5.23: which projects have a latest report that needs Colin (needs you or failed) and has not been opened yet.
// "Seen" is the report's file name per project in localStorage; a newer needs-you report has a new file name and marks again.
import { useSyncExternalStore } from 'react';
import { reportOf, type PProject } from './model';

const KEY = 'nd-seen-reports';
const CAP = 200;
export const seenKey = (project: string, file: string) => `${project}|${file}`;

export interface Attention { count: number; projects: Map<string, 'needs' | 'fail'>; anyFail: boolean }

/** Latest reports of kind needs or fail that are not in `seen`. General tasks and projects without a report never count. */
export function attentionOf(projects: PProject[] | null | undefined, seen: ReadonlySet<string>): Attention {
  const out: Attention = { count: 0, projects: new Map(), anyFail: false };
  for (const p of projects || []) {
    if (p.general) continue;
    const r = reportOf(p);
    if (!r || (r.kind !== 'needs' && r.kind !== 'fail')) continue;
    if (r.file && seen.has(seenKey(p.name, r.file))) continue;
    out.projects.set(p.name, r.kind);
    out.count++;
    if (r.kind === 'fail') out.anyFail = true;
  }
  return out;
}

/** The sidebar badge text: nothing at 0, the number up to 9, then 9+. */
export const badgeText = (n: number) => (n <= 0 ? '' : n > 9 ? '9+' : String(n));

let seen: Set<string> | null = null;
let version = 0;
const subs = new Set<() => void>();
function load(): Set<string> {
  if (seen) return seen;
  seen = new Set();
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); if (Array.isArray(a)) for (const x of a) seen.add(String(x)); } catch { /* start empty */ }
  return seen;
}
export function markSeen(project: string, file: string) {
  if (!file) return;
  const s = load(), k = seenKey(project, file);
  if (s.has(k)) return;
  s.add(k);
  const keep = [...s].slice(-CAP);
  seen = new Set(keep);
  try { localStorage.setItem(KEY, JSON.stringify(keep)); } catch { /* kept in memory only */ }
  version++;
  subs.forEach((f) => f());
}
/** The seen set; the component re-renders when a report is opened. */
export function useSeen(): ReadonlySet<string> {
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version);
  return load();
}

/** Returns failures (same convention as the other ui selfTests). */
export function selfTest(): string[] {
  const f: string[] = [];
  const P = (name: string, result: string, file = 'Round Report 2026-12-20 0100.md', extra: Partial<PProject> = {}) =>
    ({ name, id: 'p:' + name, lastReportInfo: { result, round: 'V1', name: file }, ...extra }) as unknown as PProject;
  const none = new Set<string>();
  const list = [P('A', 'OK. fine'), P('B', 'NEEDS YOU: pick'), P('C', 'FAILED: build'), P('D', 'WARN: note'), { name: 'General tasks', id: 'g', general: true } as unknown as PProject, { name: 'E', id: 'p:E', lastReportInfo: null } as unknown as PProject];
  const a = attentionOf(list, none);
  if (a.count !== 2 || !a.projects.has('B') || !a.projects.has('C') || !a.anyFail) f.push('counts only needs and fail');
  const b = attentionOf(list, new Set([seenKey('B', 'Round Report 2026-12-20 0100.md')]));
  if (b.count !== 1 || b.projects.has('B')) f.push('a seen report is ignored');
  const c = attentionOf([P('B', 'NEEDS YOU: again', 'Round Report 2026-12-20 0200.md')], new Set([seenKey('B', 'Round Report 2026-12-20 0100.md')]));
  if (c.count !== 1) f.push('a newer needs-you report marks again');
  if (attentionOf([{ name: 'General tasks', id: 'g', general: true, lastReportInfo: { result: 'FAILED', round: 'x', name: 'f.md' } } as unknown as PProject], none).count !== 0) f.push('General tasks never count');
  if (attentionOf([], none).count !== 0 || attentionOf(null, none).count !== 0) f.push('empty input is 0');
  if (badgeText(0) !== '' || badgeText(5) !== '5' || badgeText(9) !== '9' || badgeText(10) !== '9+' || badgeText(40) !== '9+') f.push('badge text caps at 9+');
  return f;
}
