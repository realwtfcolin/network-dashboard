// V1.5.23: which projects have a latest report that needs Colin (needs you or failed) and has not been opened yet.
// "Seen" is the report's file name per project in localStorage; a newer needs-you report has a new file name and marks again.
import { useMemo, useSyncExternalStore } from 'react';
import handledMod from '../../core/handled.js';
import { api, isRemote, type HandoffLine } from '../api';
import { OwnerInbox } from '../core';
import { onVaultChange } from '../graph/useLive';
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

// V1.5.67-2: the one handled / read state (rules in src/core/handled.js). Marks live in the settings file (handled:list /
// handled:mark, local window only); localStorage keeps a copy so the remote tab and a slow start still work. An old
// "seen" key (V1.5.23) loads as a read mark with no time.
export type Mark = { key: string; how: 'read' | 'handled'; at: number; text?: string };
const H = handledMod as unknown as {
  mark(list: Mark[], key: string, how: string, at?: number, text?: string): Mark[]; normalize(list: unknown): Mark[]; label(m: Mark | null, now?: number): string;
};
const MARKS_KEY = 'nd-handled-marks';
let marks: Mark[] | null = null;
let keys: Set<string> = new Set();
let version = 0;
const subs = new Set<() => void>();
const publish = () => { keys = new Set((marks || []).map((m) => m.key)); version++; subs.forEach((f) => f()); };
function load(): Mark[] {
  if (marks) return marks;
  let list: Mark[] = [];
  try { list = H.normalize(JSON.parse(localStorage.getItem(MARKS_KEY) || '[]')); } catch { /* start empty */ }
  try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); if (Array.isArray(a)) for (const x of a.slice(-CAP)) if (!list.some((m) => m.key === String(x))) list = H.mark(list, String(x), 'read', 0); } catch { /* none */ }
  marks = list; keys = new Set(list.map((m) => m.key));
  if (!isRemote) { void reloadMarks(); onVaultChange(() => void reloadMarks(), reloadMarks); }   // also re-read on vault changes and Refresh
  return marks;
}
const save = () => { try { localStorage.setItem(MARKS_KEY, JSON.stringify(marks || [])); } catch { /* kept in memory only */ } };
/** Fetch the marks from the settings file and merge them in (the file wins on a clash). */
export async function reloadMarks(): Promise<void> {
  if (isRemote) return;
  try {
    const r = (await api.handledList()) as { ok?: boolean; marks?: Mark[] } | null;
    if (!r || !r.ok || !Array.isArray(r.marks)) return;
    let list = load();
    for (const m of r.marks) list = H.mark(list, m.key, m.how, m.at, m.text);
    marks = list; save(); publish();
  } catch { /* keep what we have */ }
}
/** Mark one item key read or handled (call after the action itself worked). Handled beats read. */
export function markKey(key: string, how: 'read' | 'handled' = 'read', text?: string) {
  if (!key) return;
  const before = load(), next = H.mark(before, key, how, Date.now(), text);
  if (next === before) return;
  const old = before.find((m) => m.key === key);
  if (old && old.how === how) return;
  if (old && old.how === 'handled' && how === 'read') return;
  marks = next; save(); publish();
  if (!isRemote) void api.handledMark(key, how, text).catch(() => undefined);
}
export const markSeen = (project: string, file: string, how: 'read' | 'handled' = 'read') => { if (file) markKey(seenKey(project, file), how); };
/** The mark of one report, or null; and the words for it ("Handled 14:05"). */
export const markOf = (list: ReadonlyMap<string, Mark>, project: string, file: string): Mark | null => list.get(seenKey(project, file)) || null;
export const markLabel = (m: Mark | null) => H.label(m);
/** Resolved state of a handoff: the same key the Inbox marks ("Mark done" / Archive). Every screen asks this. */
export const handoffKey = (x: HandoffLine) => 'h|' + OwnerInbox.keyOf(x);
export const isDone = (list: ReadonlyMap<string, Mark>, x: HandoffLine) => list.get(handoffKey(x))?.how === 'handled';
/** The seen keys; the component re-renders when an item is marked. */
export function useSeen(): ReadonlySet<string> {
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version);
  load();
  return keys;
}
/** The marks by key (for the "Handled" / "Read" check on a card and for hiding handled Inbox items). */
export function useMarks(): ReadonlyMap<string, Mark> {
  const v = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version);
  return useMemo(() => new Map(load().map((m) => [m.key, m] as [string, Mark])), [v]);   // eslint-disable-line react-hooks/exhaustive-deps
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
