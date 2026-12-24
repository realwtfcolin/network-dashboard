// V1.5.34: the owner Inbox (Gmail-style). Items come only from the live vault data: Owner Inbox decisions and blockers
// (src/core/ownerinbox.js isDecision / ownerItems) and one item per project whose latest round failed or needs Colin.
// Finished rounds, passed or note-only reports and follow-up checks (ui:build, screenshots) are never items.
// Star, read, snoozed-until and archived live in localStorage per item key (no new store), with try/catch.
import { useSyncExternalStore } from 'react';
import { OwnerInbox } from '../core';
import { NEUTRAL_COLOR, projectColor } from '../tokens';
import type { HandoffLine, WindowReport } from '../api';
import { reportOf, type PProject } from '../projects/model';
import { projectIn, reportRef } from '../overview/model';
import { liveIn, snapFolder, sortTime, type OrgState } from './inboxorg';
import messageMod from '../../core/inboxmessage.js';

/** V1.5.147: the one message model of every item (built in src/core/inboxmessage.js). Bodies are markdown. */
export interface Mail {
  from: string; to: string; project: string; title: string;
  dayOnly: boolean;   // a handoff line has a date but no time
  happened: string; need: string; details: string;
  attachments: { images: string[]; files: string[]; report: { project: string; file: string } | null };
  reply: { action: 'approve' | 'decline' | 'text'; text: string } | null;
}
export const Message = messageMod as unknown as {
  fromHandoff(x: HandoffLine, o: { project: string; blocked: boolean; report: Mail['attachments']['report'] }): Mail;
  fromRound(r: { project: string; round: string; fail: boolean; text: string; file: string }): Mail;
  fromUsage(title: string, summary: string): Mail;
  whenText(t: number, dayOnly: boolean): string;
  plain(s: string): string;
};

export type Label = 'Decision' | 'Blocked' | 'Failed' | 'Needs you' | 'Report';
// V1.5.84: also Deleted (trash) and Colin's own folders (`f:<id>`); the rules for which item shows where are in inboxorg.ts
export type Folder = string;
export const FOLDERS: Folder[] = ['Inbox', 'Starred', 'Snoozed', 'Archive'];

export interface InboxItem {
  key: string; label: Label; sender: string; project: string; color: string;
  subject: string; snippet: string; mail: Mail;
  time: number; error: boolean; decide: boolean; command: string;
  handoff?: HandoffLine; report?: { project: string; file: string } | null;
  usage?: WindowReport;   // V1.5.115: a 5-hour window report (label Report)
}
/** What is kept of a handled item, so Archive can still list it after the vault drops it. */
export interface Snap { subject: string; sender: string; project: string; label: Label; time: number }
export interface ItemState extends OrgState { star?: boolean; read?: boolean; snooze?: number; arch?: number; snap?: Snap }   // + trash, folder, gone (inboxorg.ts)
export type StateMap = Record<string, ItemState>;

const ARCHIVE_CAP = 200;
const firstWords = (s: string, n: number) => { const w = String(s || '').trim().split(/\s+/).filter(Boolean); return w.length > n ? w.slice(0, n).join(' ') + '…' : w.join(' '); };
const colorOf = (project: string) => (project ? projectColor(project).base : NEUTRAL_COLOR.base);
const dayMs = (d: string) => { const t = Date.parse(String(d || '') + 'T12:00:00'); return isNaN(t) ? 0 : t; };
/** "Round Report 2026-12-20 0130.md" -> its time in ms (0 when the name has no stamp). */
export function fileTime(file: string): number {
  const m = /(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})/.exec(String(file || ''));
  if (!m) return 0;
  const t = Date.parse(`${m[1]}T${m[2]}:${m[3]}:00`);
  return isNaN(t) ? 0 : t;
}
/** The first `command` in backticks, for "Do it" (copied, never run). */
export const commandIn = (text: string) => (/`([^`\n]{2,200})`/.exec(String(text || '')) || [])[1] || '';

/** Every item that needs Colin now, newest first. `names` are the known project names. */
export function buildItems(handoffs: HandoffLine[] | undefined, projects: PProject[] | undefined, names: string[]): InboxItem[] {
  const out: InboxItem[] = [];
  const seen = new Set<string>();   // V1.5.107-3: one card per parked item, even with two lines about it
  for (const it of OwnerInbox.ownerItems<HandoffLine>(handoffs || []).items) {
    const x = it.handoff, a: NonNullable<HandoffLine['ask']> = x.ask || {};
    const decide = !!(a.ask || a.title);
    const project = projectIn(`${x.text} ${x.from} ${x.to}`, names);
    const parked = (/parked/i.test(x.text) && /V\d+\.\d+\.\d+-\d+/.exec(x.text)?.[0]) || '';
    if (parked) { if (seen.has(parked)) continue; seen.add(parked); }
    const report = reportRef(`${x.text || ''} ${x.summary || ''}`, names), mail = Message.fromHandoff(x, { project, blocked: !decide, report });
    out.push({
      key: 'h|' + OwnerInbox.keyOf(x), label: decide ? 'Decision' : 'Blocked', sender: mail.from, project, color: colorOf(project),
      subject: mail.title, snippet: firstWords(Message.plain(mail.happened), 24), mail,
      time: dayMs(x.date), error: !decide, decide, command: commandIn(`${it.ask || ''} ${x.text || ''}`), handoff: x, report,
    });
  }
  for (const p of projects || []) {
    if (p.general) continue;
    const r = reportOf(p);
    if (!r || (r.kind !== 'needs' && r.kind !== 'fail') || !r.file) continue;
    const info: NonNullable<PProject['lastReportInfo']> = p.lastReportInfo || {};
    const plain = String(info.result || '').replace(/^\s*(FAILED|NEEDS YOU|STOPPED)\s*[:.-]?\s*/i, '').trim() || r.word;
    const fail = r.kind === 'fail', mail = Message.fromRound({ project: p.name, round: r.round || '', fail, text: plain, file: r.file });
    out.push({
      key: `r|${p.name}|${r.file}`, label: fail ? 'Failed' : 'Needs you', sender: mail.from, project: p.name, color: colorOf(p.name),
      subject: mail.title, snippet: firstWords(Message.plain(mail.happened), 24), mail,
      time: fileTime(r.file), error: fail, decide: false, command: commandIn(plain), report: mail.attachments.report,
    });
  }
  return out.sort((a, b) => b.time - a.time);
}

/** V1.5.67: the key of an item in the one handled/read state: `project|file` for a round report (the same key the project
 *  card uses), else the item key itself (a handoff). A newer report has a new file name, so it flags again. */
export const itemMarkKey = (i: { key: string; report?: { project: string; file: string } | null }) =>
  i.key.startsWith('r|') && i.report ? `${i.report.project}|${i.report.file}` : i.key;

/** A handoff line has only a date: its row and message never show a time (true for kept snapshots too). */
export const dayOnlyKey = (key: string) => key.startsWith('h|');
/** Age at the right of a row: "2h", "Yesterday", "Dec 18"; "Today" when only the date is known. */
export function ageOf(t: number, now = Date.now(), dayOnly = false): string {
  if (!t) return '';
  const d = new Date(t), n = new Date(now);
  if (d.toDateString() === n.toDateString()) { if (dayOnly) return 'Today'; const h = Math.floor((now - t) / 3600000); return h >= 1 ? `${h}h` : 'now'; }
  const y = new Date(now - 86400000);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export const isSnoozed = (s: ItemState | undefined, now: number) => !!s && !!s.snooze && s.snooze > now;
export interface Row { item: InboxItem | null; key: string; snap: Snap; st: ItemState }

/** The rows of one folder. Live items show in Inbox, Starred and Snoozed; Archive lists handled items (kept as snapshots). */
export function folderRows(items: InboxItem[], state: StateMap, folder: Folder, now = Date.now()): Row[] {
  const snapOf = (i: InboxItem): Snap => ({ subject: i.subject, sender: i.sender, project: i.project, label: i.label, time: i.time });
  // V1.5.84: Archive, Deleted and Colin's folders list snapshots (the item may be gone from the vault); the rest list live items. One rule: inboxorg.liveIn.
  if (snapFolder(folder)) {
    return Object.entries(state).filter(([, s]) => s.snap && liveIn(s, folder, now)).sort((a, b) => sortTime(b[1], folder) - sortTime(a[1], folder)).slice(0, folder === 'Archive' ? ARCHIVE_CAP : 500)
      .map(([key, s]) => ({ key, st: s, snap: s.snap!, item: items.find((i) => i.key === key) || null }));
  }
  return items.filter((i) => liveIn(state[i.key], folder, now)).map((i) => ({ key: i.key, item: i, st: state[i.key] || {}, snap: snapOf(i) }));
}

/** Inbox folder counts: all that need Colin, the unread ones (the nav badge), and whether an unread one blocks work. */
export function counts(items: InboxItem[], state: StateMap, now = Date.now()) {
  const inbox = folderRows(items, state, 'Inbox', now).filter((r) => r.snap.label !== 'Report');   // V1.5.115: a report never needs Colin
  const unread = inbox.filter((r) => !r.st.read);
  return { total: inbox.length, unread: unread.length, error: unread.some((r) => !!r.item && r.item.error) };
}

/** Text search over the visible parts of a row. */
export const matches = (r: Row, q: string) => !q.trim() || `${r.snap.subject} ${r.snap.sender} ${r.snap.project} ${r.snap.label} ${r.item ? r.item.snippet : ''}`.toLowerCase().includes(q.trim().toLowerCase());

/** Tomorrow at 08:00 (the one snooze time). */
export function snoozeUntil(now = Date.now()): number {
  const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0);
  return +d;
}

// ---- state (localStorage, try/catch) ----
const KEY = 'nd-inbox-state';
let state: StateMap | null = null;
let version = 0;
const subs = new Set<() => void>();
function load(): StateMap {
  if (state) return state;
  state = {};
  try { const r = JSON.parse(localStorage.getItem(KEY) || '{}'); if (r && typeof r === 'object') state = r as StateMap; } catch { /* start empty */ }
  return state;
}
/** Pure: apply a change to some keys and trim old archive entries. */
export function applyPatch(s: StateMap, keys: string[], fn: (st: ItemState, key: string) => ItemState): StateMap {
  const next: StateMap = { ...s };
  for (const k of keys) next[k] = fn({ ...(next[k] || {}) }, k);
  const arch = Object.entries(next).filter(([, v]) => v.arch).sort((a, b) => (b[1].arch || 0) - (a[1].arch || 0));
  for (const [k] of arch.slice(ARCHIVE_CAP)) delete next[k];
  return next;
}
export function patchState(keys: string[], fn: (st: ItemState, key: string) => ItemState) {
  state = applyPatch(load(), keys, fn);
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* kept in memory only */ }
  version++;
  subs.forEach((f) => f());
}
export function useInboxState(): StateMap {
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version);
  return load();
}
export const snapOf = (i: InboxItem): Snap => ({ subject: i.subject, sender: i.sender, project: i.project, label: i.label, time: i.time });

/** Returns failures (same convention as the other ui selfTests). */
export function selfTest(): string[] {
  const f: string[] = [];
  const H = (o: Partial<HandoffLine>) => ({ date: '2026-12-20', from: 'Builder', to: 'Colin', type: 'finding', status: 'open', needsColin: true, text: 't', ...o }) as HandoffLine;
  const ask = H({ text: 'Title: Pick an engine Suggested decision: Approve - cheaper. needs Colin', ask: { title: 'Pick an engine', ask: 'pick one', decision: 'Approve' } });
  const fin = H({ text: 'V9 finished; run `npm run ui:build` and screenshots. CURRENT ROUND left at V9 until those checks. needs Colin', ask: { title: 'Round done', ask: 'run ui:build' } });
  const blk = H({ text: 'The build failed and the Builder cannot fix it. needs Colin' });
  const P = (name: string, result: string, file: string) => ({ name, id: 'p:' + name, lastReportInfo: { result, round: 'V1.5.34', name: file } }) as unknown as PProject;
  const projects = [P('Px1', 'OK. fine', 'Round Report 2026-12-20 0100.md'), P('Px2', 'WARN: note only', 'Round Report 2026-12-20 0200.md'),
    P('Px3', 'FAILED: build broke', 'Round Report 2026-12-20 0300.md'), P('Px4', 'NEEDS YOU: pick', 'Round Report 2026-12-20 0400.md'),
    { name: 'General tasks', id: 'g', general: true, lastReportInfo: { result: 'FAILED', name: 'Round Report 2026-12-20 0500.md' } } as unknown as PProject];
  const items = buildItems([ask, fin, blk], projects, ['Px1', 'Px2', 'Px3', 'Px4']);
  if (items.some((i) => /^r\|Px[12]\|/.test(i.key)) || items.some((i) => i.handoff === fin)) f.push('a passed or note-only report or a follow-up check made an item');
  if (items.filter((i) => i.key.startsWith('r|Px3|')).length !== 1 || items.filter((i) => i.key.startsWith('r|Px4|')).length !== 1) f.push('a failed or needs-you round must make exactly one item');
  const a = items.filter((i) => i.handoff === ask);
  if (a.length !== 1 || !a[0].decide || a[0].label !== 'Decision') f.push('an ask handoff must make one Decision item with Approve and Decline');
  if (!items.some((i) => i.handoff === blk && i.label === 'Blocked' && i.error)) f.push('a blocker must be a Blocked item');
  if (items.some((i) => i.sender === 'General tasks')) f.push('General tasks never make a round item');
  if (items.length !== 4) f.push('expected 4 items, got ' + items.length);
  for (let i = 1; i < items.length; i++) if (items[i - 1].time < items[i].time) f.push('items must be newest first');
  const now = Date.parse('2026-12-20T12:00:00');
  let s: StateMap = {};
  const k = items.map((i) => i.key);
  if (counts(items, s, now).unread !== 4) f.push('all start unread');
  s = applyPatch(s, [k[0]], (x) => ({ ...x, read: true }));
  s = applyPatch(s, [k[1]], (x) => ({ ...x, star: true }));
  s = applyPatch(s, [k[2]], (x) => ({ ...x, snooze: now + 3600000 }));
  s = applyPatch(s, [k[3]], (x) => ({ ...x, arch: now, read: true, snap: snapOf(items[3]) }));
  const c = counts(items, s, now);
  if (c.total !== 2 || c.unread !== 1) f.push('counts: archive and snooze leave the Inbox, read leaves the badge');
  if (folderRows(items, s, 'Starred', now).length !== 1 || folderRows(items, s, 'Snoozed', now).length !== 1 || folderRows(items, s, 'Archive', now).length !== 1) f.push('folders');
  if (folderRows(items, s, 'Inbox', now + 7200000).length !== 3) f.push('a snoozed item must come back when the time passes');
  const kept = JSON.parse(JSON.stringify(s)) as StateMap;
  if (!kept[k[1]].star || !kept[k[3]].arch || kept[k[0]].read !== true) f.push('state must survive JSON (localStorage)');
  let big: StateMap = {};
  for (let i = 0; i < 205; i++) big = applyPatch(big, ['x' + i], (x) => ({ ...x, arch: i + 1, snap: { subject: 's', sender: 'x', project: '', label: 'Decision', time: 0 } }));
  const ar = folderRows([], big, 'Archive', now);
  if (ar.length !== 200 || ar[0].key !== 'x204') f.push('Archive keeps the newest 200, newest first');
  if (ageOf(now - 2 * 3600000, now) !== '2h' || ageOf(now - 86400000, now) !== 'Yesterday' || ageOf(Date.parse('2026-12-18T10:00:00'), now) !== 'Dec 18') f.push('ageOf');
  if (ageOf(now, now, true) !== 'Today' || !a[0]?.mail.dayOnly || a[0]?.subject !== 'Pick an engine') f.push('a handoff keeps its date without a time, and its written title');
  if (commandIn('run `npm run ui:build` now') !== 'npm run ui:build') f.push('commandIn');
  return f;
}
