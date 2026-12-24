// V1.5.84: how an Inbox item is organised: custom folders, Archive, Deleted (trash) and "deleted forever". Pure, no imports, so it is unit-tested on its own.
// Everything here only changes the small per-item state kept in the window's own storage (inboxModel.ts); the files on disk are touched ONLY by `Delete forever`,
// through the one confirmed channel (main-inbox.js, only a Round Report and its (raw) twin, and it is logged in Deleted Log).
export interface OrgState { star?: boolean; read?: boolean; snooze?: number; arch?: number; trash?: number; folder?: string; gone?: number; snap?: unknown }
export const TRASH = 'Deleted';
export const BUILTIN = ['Inbox', 'Starred', 'Snoozed', 'Archive', TRASH];
export const isCustom = (f: string) => f.startsWith('f:');
export const customId = (f: string) => (isCustom(f) ? f.slice(2) : '');
export const asFolder = (id: string) => `f:${id}`;

/** Does an item with this state show in this folder? (Snapshot-only entries use the same rule.) */
export function liveIn(s: OrgState | undefined, folder: string, now: number): boolean {
  if (s && s.gone) return false;
  if (folder === TRASH) return !!s && !!s.trash;
  if (s && s.trash) return false;
  const snoozed = !!s && !!s.snooze && s.snooze > now;
  if (folder === 'Archive') return !!s && !!s.arch;
  if (isCustom(folder)) return !!s && s.folder === customId(folder) && !s.arch;
  if (s && s.arch) return false;
  if (folder === 'Snoozed') return snoozed;
  if (folder === 'Starred') return !!s && !!s.star;
  return !snoozed && !(s && s.folder);   // Inbox
}
/** Labels that never wait on Colin: a usage report, and (V1.5.148) a message he replied to, before and after its answer. */
export const QUIET: readonly string[] = ['Report', 'Waiting', 'Answered'];
/** V1.5.126: the one rule for "still needs Colin", the same as what the Inbox folder lists: not handled (done, archived, allowed, declined,
 *  sent to the Debugger ...), not deleted, filed or snoozed, and not a usage report. `state` is by item key, `marks` by mark key. */
export function stillNeeds<T extends { key: string; label?: string }>(items: T[], markKey: (i: T) => string, marks: ReadonlyMap<string, { how: string }>, state: Record<string, OrgState>, now: number): T[] {
  return items.filter((i) => !QUIET.includes(i.label || '') && marks.get(markKey(i))?.how !== 'handled' && liveIn(state[i.key], 'Inbox', now));
}
/** Folders with their own list of snapshots (the item may be gone from the vault): Archive, Deleted and every custom folder. */
export const snapFolder = (f: string) => f === 'Archive' || f === TRASH || isCustom(f);
/** The time a snapshot entry is sorted by (newest first). */
export const sortTime = (s: OrgState, f: string) => (f === TRASH ? s.trash || 0 : f === 'Archive' ? s.arch || 0 : s.read ? 1 : 0);

export const trashPatch = <T extends OrgState>(s: T, now: number): T => ({ ...s, trash: now });
export const restorePatch = <T extends OrgState>(s: T): T => { const n = { ...s }; delete n.trash; return n; };
/** Move into a custom folder (id) or back to the Inbox (null). It also leaves Archive. */
export const movePatch = <T extends OrgState>(s: T, id: string | null): T => { const n = { ...s }; delete n.arch; if (id) n.folder = id; else delete n.folder; return n; };
/** Delete forever: nothing is kept but a tombstone, so a live item with the same key never comes back. */
export const purgePatch = (now: number): OrgState => ({ gone: now });
/** Folder removed: its items go back to the Inbox. */
export const clearFolderPatch = <T extends OrgState>(s: T, id: string): T => { if (s.folder !== id) return s; const n = { ...s }; delete n.folder; return n; };

/** A folder name: trimmed, one line, at most 30 characters, not empty, not a built-in name, not a duplicate (case-insensitive). '' = refused. */
export function cleanName(name: string, others: string[]): string {
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
  if (!n || BUILTIN.some((b) => b.toLowerCase() === n.toLowerCase()) || others.some((o) => o.toLowerCase() === n.toLowerCase())) return '';
  return n;
}

export function selfTest(): string[] {
  const f: string[] = [];
  const now = 1000;
  let s: OrgState = {};
  if (!liveIn(s, 'Inbox', now) || liveIn(s, TRASH, now) || liveIn(s, 'Archive', now)) f.push('a fresh item is only in the Inbox');
  s = movePatch(s, 'a1');
  if (liveIn(s, 'Inbox', now) || !liveIn(s, asFolder('a1'), now) || liveIn(s, asFolder('b2'), now)) f.push('moved into a folder: not in the Inbox, in that folder only');
  s = trashPatch(s, now);
  if (liveIn(s, asFolder('a1'), now) || liveIn(s, 'Inbox', now) || !liveIn(s, TRASH, now)) f.push('deleted: gone from its folder, listed in Deleted');
  s = restorePatch(s);
  if (!liveIn(s, asFolder('a1'), now) || liveIn(s, TRASH, now)) f.push('restore: back in the folder it was deleted from');
  let a: OrgState = { arch: 5 };
  if (!liveIn(a, 'Archive', now) || liveIn(a, 'Inbox', now)) f.push('archived: in Archive only');
  a = trashPatch(a, now);
  if (liveIn(a, 'Archive', now) || !liveIn(a, TRASH, now)) f.push('an archived message can be deleted too');
  a = restorePatch(a);
  if (!liveIn(a, 'Archive', now)) f.push('restoring an archived message puts it back in Archive');
  const g = purgePatch(now);
  if (liveIn(g, TRASH, now) || liveIn(g, 'Inbox', now) || liveIn(g, 'Archive', now) || liveIn(g, asFolder('a1'), now)) f.push('deleted forever: in no folder at all');
  if (liveIn({ ...trashPatch({}, now), star: true }, 'Starred', now)) f.push('a deleted item is not Starred');
  if (liveIn({ snooze: now + 5 }, 'Inbox', now) || !liveIn({ snooze: now + 5 }, 'Snoozed', now) || !liveIn({ snooze: now - 5 }, 'Inbox', now)) f.push('snooze still works');
  const m = movePatch({ arch: 9, folder: 'x' }, null);
  if (m.arch !== undefined || m.folder !== undefined) f.push('moving back to the Inbox leaves Archive and the folder');
  if (clearFolderPatch({ folder: 'a1', star: true }, 'a1').folder !== undefined || clearFolderPatch({ folder: 'b2' }, 'a1').folder !== 'b2') f.push('removing a folder sends only its items back to the Inbox');
  if (cleanName('  Work  stuff ', []) !== 'Work stuff' || cleanName('', []) || cleanName('inbox', []) || cleanName('Deleted', []) || cleanName('Work', ['work']) || cleanName('x'.repeat(50), []).length !== 30) f.push('folder names');
  const it = ['open', 'done', 'allowed', 'debug', 'arch', 'trash', 'gone', 'filed', 'snoozed', 'read'].map((key) => ({ key, label: 'Blocked' }));
  const how = new Map([['done', { how: 'handled' }], ['allowed', { how: 'handled' }], ['debug', { how: 'handled' }], ['read', { how: 'read' }]]);
  const org: Record<string, OrgState> = { arch: { arch: 5 }, trash: { trash: 5 }, gone: { gone: 5 }, filed: { folder: 'a1' }, snoozed: { snooze: now + 5 }, read: { read: true } };
  const left = (t: number) => stillNeeds([...it, { key: 'usage', label: 'Report' }, { key: 'sent', label: 'Waiting' }, { key: 'back', label: 'Answered' }], (i) => i.key, how, org, t).map((i) => i.key).join();
  if (left(now) !== 'open,read') f.push('stillNeeds: marked done, allowed, sent-to-Debugger, archived, deleted, filed, snoozed and usage items must not show as waiting on Colin, got ' + left(now));
  if (left(now + 10) !== 'open,snoozed,read') f.push('stillNeeds: a snoozed item comes back');
  if (!snapFolder('Archive') || !snapFolder(TRASH) || !snapFolder('f:a1') || snapFolder('Inbox') || snapFolder('Starred')) f.push('snapFolder');
  return f;
}
