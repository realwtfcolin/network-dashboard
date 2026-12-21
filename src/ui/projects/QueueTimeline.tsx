// V1.5.12-6 / V1.5.83: the Open queue pop-up body: a header (project, current round, counts), the ACTIVE rounds in the order the runner takes them, then the Parked section.
// Drag a round to a new place (grip handle, mouse or keyboard Alt+Up / Alt+Down) to change what runs next: after a confirm the open rounds are renumbered to match
// (src/core/queueorder.js). Not while that project runs. Parked rounds sit at the bottom, greyed and not draggable: they are handled in the Inbox (Allow / Decline, Resolve,
// Send to Debugger, Dismiss), and a resolved round re-joins at the bottom of the active list. Status chips carry an icon and a word, so they read without colour.
import { useState, type DragEvent } from 'react';
import { ArrowRight, Clock, GripVertical, Hand, Minus, Pause, type LucideProps } from 'lucide-react';
import type { ComponentType } from 'react';
import { api, type QueueInfo, type QueueParked, type QueueRow, type QueueStatus } from '../api';
import { Modal } from '../components/Modal';
import { goTo } from '../nav';

const STATUS: Record<QueueStatus, { label: string; Icon: ComponentType<LucideProps> }> = {
  queued: { label: 'Queued', Icon: Clock },
  next: { label: 'Next', Icon: ArrowRight },
  later: { label: 'Later', Icon: Minus },
  parked: { label: 'Parked', Icon: Pause },
  'needs-colin': { label: 'Needs Colin', Icon: Hand },
};

interface Dnd { busy: boolean; toast: (m: string) => void; reload: () => void; after?: () => void }

export function QueueTimeline({ name, color, info, rows, parked = [], dnd }: { name: string; color: string; info: QueueInfo; rows: QueueRow[]; parked?: QueueParked[]; dnd?: Dnd }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ order: string[] } | null>(null);
  const [working, setWorking] = useState(false);
  const openItems = rows.reduce((n, r) => n + r.open, 0);
  const locked = !!dnd && dnd.busy;
  const ids = rows.map((r) => r.id);
  const moved = (from: string, to: string) => { const a = ids.filter((x) => x !== from), at = a.indexOf(to); a.splice(at < 0 ? a.length : (ids.indexOf(from) < ids.indexOf(to) ? at + 1 : at), 0, from); return a; };
  const propose = (order: string[]) => { if (order.join() !== ids.join()) setAsk({ order }); };
  const drop = (e: DragEvent, to: string) => { e.preventDefault(); const from = drag; setDrag(null); setOver(null); if (from && from !== to) propose(moved(from, to)); };
  const key = (e: React.KeyboardEvent, id: string) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || locked) return;
    e.preventDefault();
    const i = ids.indexOf(id), j = e.key === 'ArrowUp' ? i - 1 : i + 1;
    if (j >= 0 && j < ids.length) propose(moved(id, ids[j]));
  };
  // what each round would be called after the move: the numbers they have now, handed out ascending (the same rule as queueorder.js)
  const preview = (order: string[]) => {
    const asc = [...ids].sort((a, b) => { const x = a.slice(1).split('.').map(Number), y = b.slice(1).split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    return order.map((id, k) => ({ id, now: asc[k] }));
  };
  const confirm = async () => {
    if (!ask || !dnd) return;
    setWorking(true);
    try {
      const r = await api.queueReorder(name, ask.order);
      if (r && r.ok) { dnd.toast(r.changed ? `Queue reordered${r.warn ? ` (${r.warn})` : ''}` : 'The queue already had that order'); setAsk(null); dnd.reload(); dnd.after?.(); }
      else dnd.toast(`Nothing changed: ${(r && !r.ok && r.error) || 'not available here'}`);
    } catch (e) { dnd.toast(`Nothing changed: ${(e as Error).message}`); } finally { setWorking(false); }
  };
  return (
    <div className="qt" style={{ ['--c' as string]: color }}>
      <div className="qt-head">
        <b>{name}</b>
        <span>Current round: {info.current === 'none' ? 'none' : info.current}</span>
        <span>{rows.length} open round{rows.length === 1 ? '' : 's'} · {openItems} open item{openItems === 1 ? '' : 's'}</span>
      </div>
      {dnd && rows.length > 1 && <div className="qt-hint">{locked ? 'A run is going: the order can be changed when it finishes.' : 'Drag a round by its grip (or Alt+Up / Alt+Down) to change what runs next. The top one runs first.'}</div>}
      <ol className="qt-line" aria-label="Rounds in the order the runner takes them">
        {rows.map((r) => {
          const st = STATUS[r.status || (r.id === info.current ? 'queued' : 'later')];
          const total = r.itemsTotal ?? r.open;
          const can = !!dnd && !locked && rows.length > 1;
          return (
            <li key={r.id} className={`qt-item st-${r.status || 'later'}${drag === r.id ? ' dragging' : ''}${over === r.id && drag && drag !== r.id ? ' over' : ''}`}
              draggable={can} onDragStart={(e) => { setDrag(r.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.id); }} onDragEnd={() => { setDrag(null); setOver(null); }}
              onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(r.id); } }} onDrop={(e) => drop(e, r.id)}>
              <span className="qt-dot" aria-hidden><st.Icon size={12} /></span>
              <div className="qt-body">
                <div className="qt-top">
                  <b>{r.id}</b>
                  <span className="qt-title">{r.title || 'Untitled round'}</span>
                  <span className="qt-chip"><st.Icon size={12} aria-hidden />{st.label}</span>
                  {can && <button type="button" className="qt-grip" aria-label={`Move ${r.id} (drag, or Alt+Up and Alt+Down)`} title="Drag to reorder" onKeyDown={(e) => key(e, r.id)}><GripVertical size={14} aria-hidden="true" /></button>}
                </div>
                {r.summary && <div className="qt-sum">{r.summary}</div>}
                <div className="qt-meta">
                  {r.priority && <span>Priority {r.priority}</span>}
                  <span>{r.open} open of {total} item{total === 1 ? '' : 's'}</span>
                </div>
              </div>
            </li>
          );
        })}
        {!rows.length && <li className="qt-empty">Nothing waiting.</li>}
      </ol>
      {parked.length > 0 && (
        <section className="qt-parked" aria-label="Parked rounds">
          <h4>Parked <span>{parked.length}</span></h4>
          <p className="qt-hint">Waiting on a blocker. Answer them in the Inbox (Allow / Decline, Resolve, Send to Debugger, Dismiss); a resolved round re-joins the bottom of the list above.</p>
          <ol className="qt-line">
            {parked.map((r) => (
              <li key={r.id} className="qt-item st-parked">
                <span className="qt-dot" aria-hidden><Pause size={12} /></span>
                <div className="qt-body">
                  <div className="qt-top"><b>{r.id}</b><span className="qt-title">{r.title || 'Untitled round'}</span><span className="qt-chip"><Pause size={12} aria-hidden />Parked</span></div>
                  {r.reason && <div className="qt-sum" title={r.reason}>{r.reason}</div>}
                  <div className="qt-meta"><span>{r.parked} parked item{r.parked === 1 ? '' : 's'}</span><button type="button" className="qt-link" onClick={() => goTo('Inbox')}>Open the Inbox</button></div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      <Modal open={!!ask} onClose={() => setAsk(null)} title="Change the queue order?" width={460}>
        {ask && <>
          <p className="g-muted">The top round runs first. The open rounds are renumbered to match (the numbers they have now, handed out in ascending order), and the Handoffs, Tasks and Inbox lines that name them follow. Nothing is deleted or run. {info.current !== 'none' && info.current !== ask.order[0] && info.current !== preview(ask.order)[0].id ? `CURRENT ROUND (${info.current}) is cleared so the top round is next.` : ''}</p>
          <ol className="qt-prev">{preview(ask.order).map((x) => <li key={x.id}><b>{x.now}</b>{x.id !== x.now ? <span> (was {x.id})</span> : null}{rows.find((r) => r.id === x.id)?.title ? <em> {rows.find((r) => r.id === x.id)!.title}</em> : null}</li>)}</ol>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className="btn pq-btn" disabled={working} onClick={() => void confirm()}>Reorder and renumber</button>
          </div>
        </>}
      </Modal>
    </div>
  );
}
