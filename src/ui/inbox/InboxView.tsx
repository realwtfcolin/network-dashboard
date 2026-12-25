// V1.5.34: the Inbox tab (Gmail-style owner inbox). Left: folders. Middle: the list. Right: the reading pane (full screen on the phone).
// V1.5.84: Colin's own folders (right-click > New folder, rename, delete; move by drag or right-click > Move to), Archive, and Deleted (trash: restore, or Delete forever
// after an "Are you sure?" confirm, the only thing here that removes files from disk). Keys: j/k move, Enter open, e archive, s star, # or Delete = delete, u back, / search, ? help.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Clock, Folder as FolderIcon, FolderPlus, Inbox as InboxIcon, Star, Trash2, type LucideProps } from 'lucide-react';
import type { ComponentType, CSSProperties, DragEvent, MouseEvent as RMouseEvent } from 'react';
import { useSplit } from '../components/useSplit';
import { Modal } from '../components/Modal';
import { Toast } from '../components/Toast';
import { ContextMenu, type MenuItem } from '../components/ContextMenu';
import { api } from '../api';
import { FOLDERS, Message, answersOf, fileTime, folderRows, itemMarkKey, matches, patchState, snapOf, snoozeUntil, wake, type Folder, type ItemState } from './inboxModel';
import { blockerForItem, useBlockers, type BlockerKind } from '../blockers/useBlockers';
import { TRASH, asFolder, clearFolderPatch, customId, isCustom, movePatch, purgePatch, restorePatch, trashPatch } from './inboxorg';
import { addFolder, removeFolder, renameFolder, useFolderDefs } from './inboxFolders';
import { markKey } from '../projects/attention';
import { useInbox } from './useInbox';
import { InboxList } from './InboxList';
import { ReadingPane } from './ReadingPane';
import { onMessageJump, peekMessage, takeMessage } from './jumpMessage';
import './inbox.css';

const ICONS: Record<string, ComponentType<LucideProps>> = { Inbox: InboxIcon, Starred: Star, Snoozed: Clock, Archive };
const KEYS: [string, string][] = [['j / k', 'Next / previous item'], ['Enter', 'Open the item'], ['e', 'Archive'], ['s', 'Star or unstar'], ['# or Delete', 'Delete (moves to Deleted)'], ['u', 'Back to the list'], ['/', 'Search'], ['?', 'This help'], ['Right-click', 'New folder, Move to, Delete']];
const WAITS: Partial<Record<BlockerKind, string>> = { permission: 'a permission is not answered', parked: 'a round is parked', 'failed-build': 'a round failed' };
type Ask = { kind: 'delete'; keys: string[]; waits: { key: string; subject: string; why: string }[] } | { kind: 'purge'; keys: string[] } | { kind: 'newfolder'; keys?: string[] } | { kind: 'rename'; id: string; name: string } | { kind: 'rmfolder'; id: string; name: string };

export function InboxView() {
  const { items, state, now, counts, ready } = useInbox();
  const defs = useFolderDefs();
  const [folder, setFolder] = useState<Folder>('Inbox');
  const [q, setQ] = useState('');
  const [openKey, setOpenKey] = useState('');
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [help, setHelp] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; above?: boolean; items: MenuItem[] } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [undo, setUndo] = useState<string[]>([]);   // V1.5.158: the messages the "moved to Deleted" toast can bring back
  const { rows: blockers } = useBlockers();
  const [drop, setDrop] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);
  // V1.5.47-2: the reading pane's default share is 1.5 times the old one (old 1 of 2.35 = 0.426; new 0.64), draggable, saved.
  const split = useSplit('nd.inbox.split', 0.64, 0.3, 0.75);

  useEffect(() => { if (isCustom(folder) && !defs.some((d) => d.id === customId(folder))) setFolder('Inbox'); }, [defs, folder]);   // its folder was removed
  const rows = useMemo(() => folderRows(items, state, folder, now).filter((r) => matches(r, q)), [items, state, folder, now, q]);
  const open = rows.find((r) => r.key === openKey) || null;
  const folderCount = (f: Folder) => (f === 'Inbox' ? counts.total : folderRows(items, state, f, now).length);
  const nameOf = (f: Folder) => (isCustom(f) ? defs.find((d) => d.id === customId(f))?.name || 'Folder' : f);
  useEffect(() => { setCursor((c) => Math.min(c, Math.max(0, rows.length - 1))); }, [rows.length]);

  const byKey = (k: string) => items.find((i) => i.key === k);
  // V1.5.67: reading or finishing an item writes the one handled/read mark (the project card and the badges read it).
  const mark = (keys: string[], how: 'read' | 'handled') => { for (const k of keys) { const it = byKey(k); if (it) markKey(itemMarkKey(it), how); } };
  const withSnap = (s: ItemState, k: string): ItemState => { const it = byKey(k); return { ...s, snap: it ? snapOf(it) : s.snap }; };
  const clear = (keys: string[]) => { setPicked(new Set()); if (keys.includes(openKey)) setOpenKey(''); };
  const openItem = (k: string) => { setOpenKey(k); setCursor(Math.max(0, rows.findIndex((r) => r.key === k))); patchState([k], (s) => ({ ...s, read: true })); mark([k], 'read'); };
  // V1.6.5: a jump here (a card or a notification) opens one message where it lives, also from Archive or Deleted.
  const [jumps, setJumps] = useState(0);
  const [revealed, setRevealed] = useState('');
  useEffect(() => onMessageJump(() => setJumps((n) => n + 1)), []);
  useEffect(() => {
    const k = peekMessage(), s = state[k];
    if (!k) return;
    const custom = defs.some((d) => d.id === s?.folder) ? asFolder(s!.folder!) : '';
    const put = !!s && !!(s.gone || s.trash || s.arch || custom);
    let kept = s?.snap, arch = !!s?.arch;
    if (!byKey(k) && !(put && kept)) {
      // A round report with no message (older, or handled): keep one in Archive; the pane reads the report file.
      if (!k.startsWith('r|') || !ready) return;
      const [, project, ...rest] = k.split('|'), file = rest.join('|'), t = fileTime(file);
      if (items.some((i) => i.key.startsWith(`r|${project}|`) && fileTime(i.key) < t)) return;   // the new report is not in the data yet
      const from = Message.fromRound({ project, round: '', fail: false, text: '', file }).from;
      kept = kept || { subject: `${project}: ${file.replace(/\.md$/, '')}`, sender: from, project, label: 'Report', time: t };
      arch = arch || !(s?.gone || s?.trash || custom);
      patchState([k], (x) => ({ ...x, snap: kept, ...(arch && !x.arch ? { arch: Date.now() } : {}) }));
    }
    takeMessage();
    setQ(''); setRevealed(k);
    setFolder(s?.gone || s?.trash ? TRASH : arch ? 'Archive' : custom || (s?.snooze && s.snooze > now ? 'Snoozed' : 'Inbox'));
    // deleted forever: asking for it again puts it back in Deleted
    if (s?.gone) patchState([k], (x) => { const n = { ...x, trash: x.gone, snap: x.snap || kept }; delete n.gone; return withSnap(n, k); });
    setOpenKey(k); patchState([k], (x) => ({ ...x, read: true })); mark([k], 'read');
  }, [items, ready, jumps]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Archive keeps a snapshot of the live item, so it still lists the item after the vault drops it.
  const archiveKeys = (keys: string[]) => {
    const t = Date.now();
    mark(keys, 'handled');
    patchState(keys, (s, k) => ({ ...withSnap(seeAnswers(s, k), k), arch: t }));
    clear(keys);
  };
  // V1.5.148: an answer counts as seen once its message is open or marked read (until then it keeps its message unread and in the Inbox)
  const seeAnswers = (s: ItemState, k: string): ItemState => { const n = answersOf(byKey(k)); return n > (s.answers || 0) ? { ...wake(s), read: true, answers: n } : { ...s, read: true }; };
  const newAnswer = !!open && answersOf(open.item) > (open.st.answers || 0);
  useEffect(() => { if (openKey && newAnswer) patchState([openKey], seeAnswers); }, [openKey, newAnswer]);   // eslint-disable-line react-hooks/exhaustive-deps
  const markRead = (keys: string[]) => { patchState(keys, seeAnswers); mark(keys, 'read'); setPicked(new Set()); };
  const snooze = (keys: string[]) => { const t = snoozeUntil(); patchState(keys, (s) => ({ ...s, snooze: t })); clear(keys); };
  const star = (k: string) => patchState([k], (s) => ({ ...s, star: !s.star }));
  const pick = (keys: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const k of keys) { if (on) n.add(k); else n.delete(k); } return n; });
  // V1.5.84: folders, delete, restore. Delete only moves to Deleted (Undo in the toast). V1.5.158: it asks first only for a live blocker he has not answered.
  const moveKeys = (keys: string[], id: string | null) => { patchState(keys, (s, k) => movePatch(withSnap(s, k), id)); clear(keys); };
  const doDelete = (keys: string[]) => { const t = Date.now(); patchState(keys, (s, k) => trashPatch(withSnap(s, k), t)); clear(keys); setUndo(keys); setToast(`${keys.length} moved to Deleted`); };
  const deleteKeys = (keys: string[]) => {
    if (!keys.length) return;
    const waits = keys.flatMap((key) => { const i = byKey(key), b = i && !i.thread ? blockerForItem(blockers, i) : null, why = b && WAITS[b.kind]; return i && why ? [{ key, subject: i.subject, why }] : []; });
    if (waits.length) setAsk({ kind: 'delete', keys, waits }); else doDelete(keys);
  };
  // V1.5.152: an item the vault no longer lists comes back in Archive, where its kept text can be read
  const restoreKeys = (keys: string[]) => { const t = Date.now(); patchState(keys, (s, k) => { const n = restorePatch(s); return byKey(k) || n.arch || n.folder ? n : { ...n, arch: t }; }); clear(keys); setToast(`${keys.length} restored`); };
  const purgeNow = async (keys: string[]) => {
    setBusy(true);
    try {
      const files = keys.map((k) => /^r\|/.test(k) ? { project: k.split('|')[1], file: k.split('|').slice(2).join('|') } : null).filter((x): x is { project: string; file: string } => !!x);
      if (files.length) {
        const r = await api.inboxPurge(files, true);
        if (!r || !r.ok) { setToast(`Nothing was deleted: ${(r && !r.ok && r.error) || 'not available here'}`); return; }
        setToast(`Deleted forever: ${keys.length} item${keys.length === 1 ? '' : 's'}${r.deleted.length ? `, ${r.deleted.length} file${r.deleted.length === 1 ? '' : 's'} removed from your computer` : ''}`);
      } else setToast(`Deleted forever: ${keys.length} item${keys.length === 1 ? '' : 's'}`);
      const t = Date.now();
      patchState(keys, () => purgePatch(t) as ItemState);
      clear(keys); setAsk(null);
    } catch (e) { setToast(`Nothing was deleted: ${(e as Error).message}`); } finally { setBusy(false); }
  };
  const submitFolder = () => {
    if (!ask) return;
    if (ask.kind === 'newfolder') { const d = addFolder(text); if (!d) { setToast('Pick a new name that is not empty and not already used'); return; } if (ask.keys?.length) moveKeys(ask.keys, d.id); setFolder(asFolder(d.id)); setAsk(null); }
    else if (ask.kind === 'rename') { if (!renameFolder(ask.id, text)) { setToast('Pick a new name that is not empty and not already used'); return; } setAsk(null); }
  };
  const newFolder = (keys?: string[]) => { setText(''); setAsk({ kind: 'newfolder', keys }); };
  const dropOn = (f: string, e: DragEvent) => {
    e.preventDefault(); setDrop('');
    let keys: string[] = []; try { keys = JSON.parse(e.dataTransfer.getData('application/x-nd-inbox') || '[]'); } catch { /* not ours */ }
    if (!keys.length) return;
    if (f === 'Archive') archiveKeys(keys); else if (f === TRASH) deleteKeys(keys); else if (f === 'Inbox') moveKeys(keys, null); else if (isCustom(f)) moveKeys(keys, customId(f));
  };

  // right-click menus
  const navMenu = (e: RMouseEvent, f?: Folder) => {
    e.preventDefault(); e.stopPropagation();
    const it: MenuItem[] = [{ label: 'New folder…', onClick: () => newFolder() }];
    if (f && isCustom(f)) it.push({ sep: true, label: '' }, { label: 'Rename folder…', onClick: () => { setText(nameOf(f)); setAsk({ kind: 'rename', id: customId(f), name: nameOf(f) }); } }, { label: 'Delete folder', danger: true, onClick: () => setAsk({ kind: 'rmfolder', id: customId(f), name: nameOf(f) }) });
    setMenu({ x: e.clientX, y: e.clientY, items: it });
  };
  // V1.5.156: the open message's "Move to folder" button: every place, the current one marked; same moves as right-click > Move to
  const folderMenu = (at: DOMRect, key: string) => {
    const s = state[key], here = s?.arch ? 'Archive' : defs.some((d) => d.id === s?.folder) ? s?.folder : 'Inbox';
    const place = (id: string, label: string, run: () => void): MenuItem => ({ label, checked: here === id, disabled: here === id, onClick: run });
    setMenu({ x: at.left, y: at.top - 6, above: true, items: [{ label: 'Move to', head: true }, place('Inbox', 'Inbox', () => moveKeys([key], null)),
      ...defs.map((d) => place(d.id, d.name, () => moveKeys([key], d.id))), place('Archive', 'Archive', () => archiveKeys([key])),
      { sep: true, label: '' }, { label: 'New folder…', onClick: () => newFolder([key]) }] });
  };
  const rowMenu = (e: RMouseEvent, key: string) => {
    e.preventDefault(); e.stopPropagation();
    const keys = picked.has(key) ? [...picked] : [key], it: MenuItem[] = [];
    if (folder === TRASH) it.push({ label: 'Restore', onClick: () => restoreKeys(keys) }, { label: 'Delete forever…', danger: true, onClick: () => setAsk({ kind: 'purge', keys }) });
    else {
      it.push({ label: 'Open', onClick: () => openItem(key) }, { label: 'Mark read', onClick: () => markRead(keys) });
      if (folder !== 'Archive') it.push({ label: 'Archive', onClick: () => archiveKeys(keys) });
      it.push({ sep: true, label: '' }, { label: 'Move to', head: true });
      if (folder !== 'Inbox') it.push({ label: 'Inbox', onClick: () => moveKeys(keys, null) });
      for (const d of defs) if (!(isCustom(folder) && customId(folder) === d.id)) it.push({ label: d.name, onClick: () => moveKeys(keys, d.id) });
      it.push({ label: 'New folder…', onClick: () => newFolder(keys) }, { sep: true, label: '' }, { label: keys.length > 1 ? `Delete ${keys.length} messages` : 'Delete', danger: true, onClick: () => deleteKeys(keys) });
    }
    setMenu({ x: e.clientX, y: e.clientY, items: it });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) { if (e.key === 'Escape') t.blur(); return; }
      if (ask || menu || document.querySelector('.modal-back')) return;   // V1.5.147: also while an image is open
      const cur = rows[cursor];
      if (e.key === 'j') setCursor((c) => Math.min(rows.length - 1, c + 1));
      else if (e.key === 'k') setCursor((c) => Math.max(0, c - 1));
      else if (e.key === 'Enter' && cur) openItem(cur.key);
      else if (e.key === 'e' && folder !== 'Archive' && folder !== TRASH) { const k = openKey || cur?.key; if (k) archiveKeys([k]); }
      else if (e.key === 's' && folder !== TRASH) { const k = openKey || cur?.key; if (k) star(k); }
      else if ((e.key === '#' || e.key === 'Delete') && folder !== TRASH) { const k = openKey || cur?.key; if (k) deleteKeys([k]); }
      else if (e.key === 'u') setOpenKey('');
      else if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === '?') setHelp((h) => !h);
      else if (e.key === 'Escape') setHelp(false);
      else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const go = (f: Folder) => { setFolder(f); setOpenKey(''); setPicked(new Set()); setCursor(0); };
  const folderBtn = (f: Folder, Icon: ComponentType<LucideProps>, label: string, hot = false) => {
    const n = folderCount(f);
    return (
      <button key={f} type="button" className={`ib-folder${folder === f ? ' on' : ''}${drop === f ? ' drop' : ''}`} aria-pressed={folder === f} onClick={() => go(f)}
        onContextMenu={(e) => navMenu(e, f)} onDragOver={(e) => { if (f !== 'Starred' && f !== 'Snoozed') { e.preventDefault(); setDrop(f); } }} onDragLeave={() => setDrop('')} onDrop={(e) => dropOn(f, e)}>
        <Icon size={16} aria-hidden="true" /><span>{label}</span>{n > 0 && <span className={`ib-fcount${hot && counts.unread ? ' hot' : ''}`}>{n}</span>}
      </button>
    );
  };

  return (
    <div ref={split.box} className={`ib-root${openKey ? ' has-open' : ''}`} style={{ '--ib-l': `${(1 - split.frac).toFixed(3)}fr`, '--ib-r': `${split.frac.toFixed(3)}fr` } as CSSProperties}>
      <nav className="ib-folders glass" aria-label="Inbox folders" onContextMenu={(e) => navMenu(e)}>
        {FOLDERS.map((f) => folderBtn(f, ICONS[f], f, f === 'Inbox'))}
        {defs.length > 0 && <hr className="ib-fsep" />}
        {defs.map((d) => folderBtn(asFolder(d.id), FolderIcon, d.name))}
        <button type="button" className="ib-folder new" onClick={() => newFolder()} title="New folder (or right-click)"><FolderPlus size={16} aria-hidden="true" /><span>New folder</span></button>
        <hr className="ib-fsep" />
        {folderBtn(TRASH, Trash2, 'Deleted')}
        <button type="button" className="ib-helpbtn" onClick={() => setHelp(true)} title="Keyboard keys (?)">Keys ?</button>
      </nav>
      <div className="ib-main glass" onContextMenu={(e) => navMenu(e)}>
        <InboxList folder={folder} title={nameOf(folder)} rows={rows} now={now} openKey={openKey} cursor={cursor} picked={picked} q={q} setQ={setQ} searchRef={searchRef}
          onPick={pick} onOpen={openItem} onArchive={archiveKeys} onRead={markRead} onSnooze={snooze} onStar={star}
          onDelete={deleteKeys} onRestore={restoreKeys} onPurge={(keys) => setAsk({ kind: 'purge', keys })} onMenu={rowMenu}
          onDragRow={(e, key) => { const keys = picked.has(key) ? [...picked] : [key]; e.dataTransfer.setData('application/x-nd-inbox', JSON.stringify(keys)); e.dataTransfer.effectAllowed = 'move'; }} />
      </div>
      <div className="ib-split" aria-label="Resize the reading pane" {...split.grip}><i /></div>
      <div className="ib-side glass">
        <ReadingPane reveal={!!open && open.key === revealed} row={open} folder={folder} onBack={() => setOpenKey('')} onDone={(k) => archiveKeys([k])}
          onMoveMenu={folderMenu} onArchive={archiveKeys} onSnooze={snooze} onDelete={deleteKeys} onRestore={restoreKeys} onPurge={(keys) => setAsk({ kind: 'purge', keys })} />
      </div>
      {help && (
        <div className="ib-help glass" role="dialog" aria-label="Keyboard keys" onClick={() => setHelp(false)}>
          <h3 className="ib-h3">Keyboard keys</h3>
          <dl>{KEYS.map(([k, w]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{w}</dd></div>)}</dl>
        </div>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} above={menu.above} items={menu.items} onClose={() => setMenu(null)} />}
      <Modal open={!!ask} onClose={() => { if (!busy) setAsk(null); }} width={440}
        title={!ask ? '' : ask.kind === 'delete' ? (ask.keys.length === 1 ? 'Delete this message?' : 'Delete these messages?') : ask.kind === 'purge' ? 'Delete forever?' : ask.kind === 'newfolder' ? 'New folder' : ask.kind === 'rename' ? 'Rename folder' : 'Delete this folder?'}>
        {ask && ask.kind === 'delete' && <>
          <p className="g-muted"><b className="ib-warn">{ask.keys.length === 1 ? 'This one still needs you' : ask.waits.length === 1 ? `1 of ${ask.keys.length} still needs you` : `${ask.waits.length} of ${ask.keys.length} still need you`}</b>{ask.keys.length === 1 ? `: ${ask.waits[0].why}.` : ':'}</p>
          {ask.keys.length > 1 && <ul className="ib-purge-list">{ask.waits.slice(0, 8).map((w) => <li key={w.key}>{w.subject}: {w.why}</li>)}{ask.waits.length > 8 && <li>and {ask.waits.length - 8} more</li>}</ul>}
          <p className="g-muted">Deleting only moves {ask.keys.length === 1 ? 'the message' : 'the messages'} to Deleted. It does not solve what is waiting.</p>
          <div className="bk-foot"><button type="button" className="btn" autoFocus onClick={() => setAsk(null)}>Cancel</button><button type="button" className="btn" onClick={() => { doDelete(ask.keys); setAsk(null); }}>Delete anyway</button></div>
        </>}
        {ask && ask.kind === 'purge' && <>
          <p><b>Are you sure?</b> This permanently deletes {ask.keys.length} item{ask.keys.length === 1 ? '' : 's'} from your computer. It cannot be undone.</p>
          <p className="g-muted">A round report is deleted from its project's notes/Reports folder together with its raw copy, and each file is logged in Deleted Log. A message with no file is removed from the Inbox for good.</p>
          <ul className="ib-purge-list">{ask.keys.slice(0, 8).map((k) => <li key={k}>{rows.find((r) => r.key === k)?.snap.subject || k}</li>)}{ask.keys.length > 8 && <li>and {ask.keys.length - 8} more</li>}</ul>
          <div className="flex justify-end gap-2"><button type="button" className="btn" disabled={busy} onClick={() => setAsk(null)}>Cancel</button><button type="button" className="btn pq-btn" disabled={busy} onClick={() => void purgeNow(ask.keys)}>OK, delete forever</button></div>
        </>}
        {ask && (ask.kind === 'newfolder' || ask.kind === 'rename') && <>
          <input className="ib-field" autoFocus maxLength={30} value={text} placeholder="Folder name" aria-label="Folder name" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submitFolder(); }} />
          <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button><button type="button" className="btn pq-btn" disabled={!text.trim()} onClick={submitFolder}>{ask.kind === 'newfolder' ? (ask.keys?.length ? 'Create and move' : 'Create') : 'Rename'}</button></div>
        </>}
        {ask && ask.kind === 'rmfolder' && <>
          <p className="g-muted">The folder "{ask.name}" is removed. Its messages go back to the Inbox; nothing is deleted.</p>
          <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button><button type="button" className="btn pq-btn" onClick={() => { const id = ask.id; const keys = Object.keys(state).filter((k) => state[k].folder === id); patchState(keys, (s) => clearFolderPatch(s, id)); removeFolder(id); setAsk(null); }}>Delete folder</button></div>
        </>}
      </Modal>
      <Toast message={toast} onDone={() => setToast(null)} action={toast?.endsWith('moved to Deleted') ? { label: 'Undo', run: () => restoreKeys(undo) } : undefined} />
    </div>
  );
}
