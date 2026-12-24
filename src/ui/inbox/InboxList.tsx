// V1.5.34: the Inbox list. Toolbar (search, Select all, Archive, Mark read, Snooze) and dense rows: checkbox, star,
// sender, bold subject while unread, one-line snippet, label chip, age; hover shows quick buttons.
import type { DragEvent, MouseEvent as RMouseEvent, RefObject } from 'react';
import { Archive, Clock, MailOpen, RotateCcw, Search, Star, Trash2 } from 'lucide-react';
import { TRASH } from './inboxorg';
import { Message, ageOf, dayOnlyKey, type Folder, type Label, type Row } from './inboxModel';

export const LABEL_CLASS: Record<Label, string> = { Decision: 'ib-l-dec', Blocked: 'ib-l-blk', Failed: 'ib-l-fail', 'Needs you': 'ib-l-need', Report: 'ib-l-rep', Waiting: 'ib-l-rep', Answered: 'ib-l-ans' };

interface Props {
  folder: Folder; title?: string; rows: Row[]; now: number; openKey: string; cursor: number; picked: Set<string>;
  q: string; setQ: (q: string) => void; searchRef: RefObject<HTMLInputElement | null>;
  onPick: (keys: string[], on: boolean) => void; onOpen: (key: string) => void;
  onArchive: (keys: string[]) => void; onRead: (keys: string[]) => void; onSnooze: (keys: string[]) => void; onStar: (key: string) => void;
  onDelete: (keys: string[]) => void; onRestore: (keys: string[]) => void; onPurge: (keys: string[]) => void;   // V1.5.84
  onMenu: (e: RMouseEvent, key: string) => void; onDragRow: (e: DragEvent, key: string) => void;
}

export function InboxList({ folder, title, rows, now, openKey, cursor, picked, q, setQ, searchRef, onPick, onOpen, onArchive, onRead, onSnooze, onStar, onDelete, onRestore, onPurge, onMenu, onDragRow }: Props) {
  const keys = rows.map((r) => r.key);
  const sel = keys.filter((k) => picked.has(k));
  const all = rows.length > 0 && sel.length === rows.length;
  const target = sel.length ? sel : openKey ? [openKey] : [];
  const inTrash = folder === TRASH, live = folder !== 'Archive' && !inTrash;
  return (
    <div className="ib-listwrap">
      <div className="ib-tools">
        <label className="ib-check" title="Select all">
          <input type="checkbox" checked={all} aria-label="Select all" onChange={(e) => onPick(keys, e.target.checked)} />
        </label>
        {inTrash ? <>
          <button type="button" className="ib-tool" disabled={!target.length} title="Restore" aria-label="Restore" onClick={() => onRestore(target)}><RotateCcw size={15} />Restore</button>
          <button type="button" className="ib-tool" disabled={!target.length} title="Delete forever (asks first)" aria-label="Delete forever" onClick={() => onPurge(target)}><Trash2 size={15} />Delete forever</button>
        </> : <>
        <button type="button" className="ib-tool" disabled={!live || !target.length} title="Archive (e)" aria-label="Archive" onClick={() => onArchive(target)}><Archive size={15} />Archive</button>
        <button type="button" className="ib-tool" disabled={!target.length} title="Mark read" aria-label="Mark read" onClick={() => onRead(target)}><MailOpen size={15} />Mark read</button>
        <button type="button" className="ib-tool" disabled={!live || !target.length} title="Snooze until tomorrow 08:00" aria-label="Snooze" onClick={() => onSnooze(target)}><Clock size={15} />Snooze</button>
        <button type="button" className="ib-tool" disabled={!target.length} title="Delete (moves to Deleted, # or Delete)" aria-label="Delete" onClick={() => onDelete(target)}><Trash2 size={15} />Delete</button>
        </>}
        <span className="ib-search">
          <Search size={14} aria-hidden="true" />
          <input ref={searchRef} type="search" data-qa="safe" placeholder="Search the inbox (/)" aria-label="Search the inbox" value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
      </div>
      <div className="ib-list" role="listbox" aria-label={`${folder} items`}>
        {!rows.length && <div className="ib-empty">{folder === 'Inbox' ? (q ? 'Nothing matches.' : 'All clear: nothing needs you.') : q ? 'Nothing matches.' : inTrash ? 'Deleted is empty. Deleted messages wait here until you restore them or delete them forever.' : `Nothing in ${title || folder}.`}</div>}
        {rows.map((r, i) => {
          const unread = !r.st.read && folder !== 'Archive' && !inTrash;
          const cls = `ib-row${unread ? ' unread' : ''}${openKey === r.key ? ' open' : ''}${cursor === i ? ' cur' : ''}${picked.has(r.key) ? ' picked' : ''}`;
          return (
            <div key={r.key} className={cls} role="option" aria-selected={openKey === r.key} tabIndex={-1}
              onClick={() => onOpen(r.key)} onContextMenu={(e) => onMenu(e, r.key)} draggable={!inTrash} onDragStart={(e) => onDragRow(e, r.key)}>
              <input type="checkbox" className="ib-cb" checked={picked.has(r.key)} aria-label={`Select ${r.snap.subject}`}
                onClick={(e) => e.stopPropagation()} onChange={(e) => onPick([r.key], e.target.checked)} />
              <button type="button" className={`ib-star${r.st.star ? ' on' : ''}`} aria-label={r.st.star ? 'Unstar' : 'Star'} title={r.st.star ? 'Unstar (s)' : 'Star (s)'}
                onClick={(e) => { e.stopPropagation(); onStar(r.key); }}><Star size={15} fill={r.st.star ? 'currentColor' : 'none'} /></button>
              <span className="ib-from" title={[r.snap.sender, r.snap.project].filter(Boolean).join(', ')}><i className="ib-dot" style={{ background: r.item ? r.item.color : 'var(--faint)' }} />{r.snap.sender}</span>
              <span className="ib-text"><b className="ib-subj">{r.snap.subject}</b>{r.item && !inTrash && <span className="ib-snip"> - {r.item.snippet}</span>}</span>
              <span className={`ib-label ${LABEL_CLASS[r.snap.label]}`}>{r.snap.label}</span>
              <span className="ib-age" title={Message.whenText(r.snap.time, dayOnlyKey(r.key))}>{ageOf(r.snap.time, now, dayOnlyKey(r.key))}</span>
              {live && (
                <span className="ib-quick" onClick={(e) => e.stopPropagation()}>
                  <button type="button" aria-label="Archive" title="Archive" onClick={() => onArchive([r.key])}><Archive size={14} /></button>
                  <button type="button" aria-label="Mark read" title="Mark read" onClick={() => onRead([r.key])}><MailOpen size={14} /></button>
                  <button type="button" aria-label="Snooze" title="Snooze until tomorrow 08:00" onClick={() => onSnooze([r.key])}><Clock size={14} /></button>
                  <button type="button" aria-label="Delete" title="Delete (moves to Deleted)" onClick={() => onDelete([r.key])}><Trash2 size={14} /></button>
                </span>
              )}
              {!live && (
                <span className="ib-quick" onClick={(e) => e.stopPropagation()}>
                  {inTrash && <button type="button" aria-label="Restore" title="Restore" onClick={() => onRestore([r.key])}><RotateCcw size={14} /></button>}
                  {inTrash ? <button type="button" aria-label="Delete forever" title="Delete forever (asks first)" onClick={() => onPurge([r.key])}><Trash2 size={14} /></button> : <button type="button" aria-label="Delete" title="Delete (moves to Deleted)" onClick={() => onDelete([r.key])}><Trash2 size={14} /></button>}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
