// V1.3.5 (R7d): data for the Overview inbox and Activity tickers. Pure: shapes what loadVault(), `overview:updates`
// and `runlog:list` return. Decisions reuse src/core/ownerinbox.js (the same items as the old Owner Inbox).
import { OwnerInbox } from '../core';
import { NEUTRAL_COLOR, projectColor } from '../tokens';
import type { HandoffLine, RunLogEntry, UpdateItem } from '../api';

export type RowKind = 'decision' | 'update';
export type StatusKind = 'pass' | 'note' | 'needs' | 'fail';

export interface InboxRow {
  key: string; kind: RowKind; from: string; initials: string; subject: string; project: string; color: string;
  when: string; sort: string; unread: boolean; body: string; ask?: string | null; reason?: string | null; decision?: string;
  handoff?: HandoffLine; update?: UpdateItem; report?: { project: string; file: string } | null;
}

export const initials = (name: string) => {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase();
};
const words = (s: string, n: number) => { const w = String(s || '').trim().split(/\s+/).filter(Boolean); return w.length > n ? w.slice(0, n).join(' ') + '…' : w.join(' '); };
const colorOf = (project: string) => (project ? projectColor(project).base : NEUTRAL_COLOR.base);

/** The project a handoff is about: the longest known project name found in its text (or its from/to). */
export function projectIn(text: string, names: string[]): string {
  const t = String(text || '');
  return names.filter(Boolean).sort((a, b) => b.length - a.length).find((n) => t.includes(n)) || '';
}
/** Same rule as DebugFix.reportRef (src/core/debugfix.js): a handoff that names a Round Report of a known project. */
export function reportRef(text: string, names: string[]): { project: string; file: string } | null {
  const m = /Round Report (\d{4}-\d{2}-\d{2} \d{4})/.exec(String(text || ''));
  const p = m ? projectIn(text, names) : '';
  return m && p ? { project: p, file: `Round Report ${m[1]}.md` } : null;
}

/** "05:05" today, "Dec 18" otherwise. */
export function stampWhen(stamp: string, now = Date.now()): string {
  const d = new Date(String(stamp || '').replace(' ', 'T'));
  if (isNaN(+d)) return '';
  const n = new Date(now);
  if (d.toDateString() === n.toDateString()) return d.toTimeString().slice(0, 5);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function decisionRows(handoffs: HandoffLine[] | undefined, names: string[], read: Set<string>, now = Date.now()): InboxRow[] {
  const { items } = OwnerInbox.ownerItems<HandoffLine>(handoffs || []);
  return items.map((it, i) => {
    const x = it.handoff, key = OwnerInbox.keyOf(x);
    const project = projectIn(`${x.text} ${x.from} ${x.to}`, names);
    return {
      key, kind: 'decision' as const, from: x.from, initials: initials(x.from),
      subject: it.title ? words(it.title, 10) : words(it.summary, 10), project, color: colorOf(project),
      when: OwnerInbox.ageText(x.date, now), sort: `${x.date} ${String(1e6 - i).padStart(7, '0')}`, unread: !read.has(key),
      body: it.summary || it.details, ask: it.ask, reason: it.reason, decision: it.decision, handoff: x, report: reportRef(`${x.text || ''} ${x.summary || ''}`, names),
    };
  }).sort((a, b) => (a.sort < b.sort ? 1 : -1));
}

export function updateRows(items: UpdateItem[], now = Date.now()): InboxRow[] {
  return items.map((u) => ({
    key: 'u:' + u.key, kind: 'update' as const, from: 'Round run', initials: 'RR',
    subject: words(`${u.round ? u.round + ': ' : ''}${resultWord(u)}`, 12), project: u.project, color: colorOf(u.project),
    when: stampWhen(u.stamp, now), sort: u.stamp, unread: false, body: [u.plain, u.result ? 'Result: ' + u.result : ''].filter(Boolean).join('\n'),
    update: u, report: { project: u.project, file: u.file },
  }));
}
function resultWord(u: UpdateItem): string {
  const r = String(u.result || '');
  if (/^OK/i.test(r)) return 'finished OK';
  if (/NEEDS YOU|parked/i.test(r)) return 'finished, an item is parked';
  if (/^STOPPED/i.test(r)) return 'stopped';
  if (/^WARN/i.test(r)) return 'finished with a note';
  return r ? 'did not finish' : 'finished';
}

/** Run result -> icon kind (the "Pass/fail status icons" set) and its words. */
export function runStatus(e: { result: string; summary?: string }): { kind: StatusKind; label: string } {
  const r = String(e.result || '').toUpperCase(), s = String(e.summary || '');
  if (/NEEDS YOU|\bparked\b/i.test(`${r} ${s}`)) return { kind: 'needs', label: 'Needs you' };
  if (r === 'OK') return { kind: 'pass', label: 'Passed' };
  if (r === 'WARN') return { kind: 'note', label: 'Passed with a note' };
  if (r === 'FAILED') return { kind: 'fail', label: 'Failed' };
  return { kind: 'note', label: 'Result not recorded' };
}

/** Handoffs newest first (same date: later lines in the file are newer), as HistHandoffs orders them. */
export function newestHandoffs(hs: HandoffLine[] | undefined): HandoffLine[] {
  return (hs || []).map((x, i) => ({ x, i })).sort((a, b) => (a.x.date < b.x.date ? 1 : a.x.date > b.x.date ? -1 : b.i - a.i)).map((r) => r.x);
}
export function handoffStatus(x: HandoffLine): string {
  const t = String(x.text || '');
  if (x.status === 'open' && x.needsColin) return 'needs you';
  if (/Declined by Colin/i.test(t)) return 'declined';
  if (/APPROVED by Colin/i.test(t)) return 'approved';
  return x.status === 'done' ? 'done' : 'open';
}

export interface RunRow extends RunLogEntry { project: string; pct: number | null }
export const runKey = (r: { project: string; stamp: string; version: string }) => `${r.project}|${r.stamp}|${r.version}`;
