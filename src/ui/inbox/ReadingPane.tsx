// V1.5.34: the Inbox reading pane (full screen with a back arrow on the phone). Approve and Decline go through the
// existing handoff handlers (they write `APPROVED by Colin` / `Declined by Colin` exactly as the old inbox did).
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Archive, Check, Clock, FolderKanban, MailOpen, RotateCcw, Trash2, X } from 'lucide-react';
import { api, type HandoffLine } from '../api';
import { goTo } from '../nav';
import { jumpToReport } from '../admin/jump';
import { LABEL_CLASS } from './InboxList';
import type { Folder, Row } from './inboxModel';
import { TRASH } from './inboxorg';
import { BlockerRow } from '../blockers/BlockerRow';
import { AnswerBox } from './AnswerBox';
import { UsageReport } from './UsageReport';
import { blockerForItem, useBlockers } from '../blockers/useBlockers';

// Same rule as the old Overview inbox (V1.2.58-2): a `to Colin` finding or note stays with Colin; a change goes to the Project Manager.
const approvedMsg = (x: HandoffLine) => (/^colin$/i.test(String(x.to).trim()) && /^(finding|note)$/i.test(String(x.type).trim())
  ? 'Approved. It stays with you and was moved to Done.' : 'Approved. The Project Manager will apply it at the start of its next run.');

interface Props {
  row: Row | null; folder: Folder; onBack: () => void; onDone: (key: string) => void;
  onRead: (keys: string[]) => void; onArchive: (keys: string[]) => void; onSnooze: (keys: string[]) => void;   // V1.5.145: the list toolbar's handlers
  onDelete: (keys: string[]) => void; onRestore: (keys: string[]) => void; onPurge: (keys: string[]) => void;
}

export function ReadingPane({ row, folder, onBack, onDone, onRead, onArchive, onSnooze, onDelete, onRestore, onPurge }: Props) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => { setNote(''); setBusy(false); setMsg(null); clearTimeout(timer.current); }, [row?.key]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const { rows: blockers } = useBlockers(row?.key);   // V1.5.60: the open item shows its blocker's action row

  if (!row) return <div className="ib-pane ib-pane-empty"><p>Pick an item to read it.</p></div>;
  const it = row.item, x = it?.handoff;
  const act = async (fn: typeof api.approveHandoff, word: string) => {
    if (!x) return;
    setBusy(true);
    const res = await fn(x, note).catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (!res || !res.ok) { setMsg({ text: (res && !res.ok && res.error) || 'Could not save.', err: true }); setBusy(false); return; }
    setMsg({ text: word, err: false });
    timer.current = setTimeout(() => onDone(row.key), 1200);
  };
  const openHistory = () => { if (!it?.report) return; jumpToReport(it.report.project, it.report.file, false); goTo('Admin'); };
  const blk = blockerForItem(blockers, it);
  // a parked or permission item is answered only by its own buttons above: Approve or Decline would hide it and leave the round parked
  const byBlocker = blk?.kind === 'parked' || blk?.kind === 'permission';
  const when = row.snap.time ? new Date(row.snap.time).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

  // V1.5.145: these only move the message; in Archive and Deleted only the ones that apply show (as in the list toolbar)
  const inTrash = folder === TRASH, live = folder !== 'Archive' && !inTrash;
  const icon = (label: string, title: string, Icon: typeof X, run: (keys: string[]) => void) => (
    <button type="button" className="btn ib-icon" aria-label={label} title={title} onClick={() => run([row.key])}><Icon size={15} /></button>
  );

  return (
    <div className="ib-pane" aria-label="Item">
      <div className="ib-pane-head">
        <button type="button" className="ib-back" aria-label="Back to the list" title="Back to the list (u)" onClick={onBack}><ArrowLeft size={17} /></button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="ib-h">{row.snap.subject}</h2>
          <div className="ib-meta">
            <span className={`ib-label ${LABEL_CLASS[row.snap.label]}`}>{row.snap.label}</span>
            <span>{row.snap.sender}</span>{row.snap.project && row.snap.project !== row.snap.sender && <span>· {row.snap.project}</span>}{when && <span>· {when}</span>}
          </div>
        </div>
      </div>
      {blk && <div style={{ padding: '0 16px 8px' }}><BlockerRow b={blk} layout="wide" onDone={() => onDone(row.key)} /></div>}
      <div className="ib-body">
        {!it && <p className="ib-p ib-faint">This item was handled and is no longer open. It is kept here in Archive.</p>}
        {it?.usage && <UsageReport r={it.usage} />}
        {it && !it.usage && <>
          <h3 className="ib-h3">What happened</h3>
          <p className="ib-p">{it.happened}</p>
          <h3 className="ib-h3">What I need from you</h3>
          <p className="ib-p">{it.need}</p>
          {x && /^colin$/i.test(x.to.trim()) && x.needsColin && <AnswerBox key={row.key} x={x} subject={row.snap.subject} onDone={() => onDone(row.key)} />}
          {x && !byBlocker && <textarea className="ib-note" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note for the Project Manager (max 200 characters)" />}
          {msg && <div className={`ib-msg${msg.err ? ' err' : ''}`} role="status">{msg.text}</div>}
          <details className="ib-details">
            <summary>Details</summary>
            <p className="ib-p ib-pre">{it.details}</p>
            {x && <p className="ib-faint">From {x.from} to {x.to} · {x.type} · {x.date}</p>}
            {it.report && <button type="button" className="ib-linkbtn" onClick={openHistory}>Open full report in History</button>}
          </details>
        </>}
      </div>
      <div className="ib-actions">
        {it && !it.usage && ((x && !byBlocker) || it.project) && <>
          {x && !byBlocker && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void act(api.approveHandoff, approvedMsg(x))}><Check size={15} />Approve</button>}
          {x && !byBlocker && <button type="button" className="btn ib-decline" disabled={busy} onClick={() => void act(api.declineHandoff, 'Declined. It was moved to Done.')}><X size={15} />Decline</button>}
          {it.project && <button type="button" className="btn" onClick={() => goTo('Projects')}><FolderKanban size={15} />Open the project</button>}
          <span className="ib-vsep" aria-hidden="true" />
        </>}
        {inTrash ? <>
          {icon('Restore', 'Restore', RotateCcw, onRestore)}
          {icon('Delete forever', 'Delete forever (asks first)', Trash2, onPurge)}
        </> : <>
          {icon('Mark read', 'Mark read', MailOpen, onRead)}
          {live && icon('Archive', 'Archive (e)', Archive, onArchive)}
          {live && icon('Snooze', 'Snooze until tomorrow 08:00', Clock, onSnooze)}
          {icon('Delete', 'Delete (moves to Deleted)', Trash2, onDelete)}
        </>}
      </div>
    </div>
  );
}
