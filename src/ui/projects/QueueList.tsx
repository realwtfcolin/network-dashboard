// V1.4.4: the queue list on a Projects card: CURRENT ROUND and the open rounds after it (same order the runner takes them),
// plus "Queue next round", which only sets CURRENT ROUND in TWEAKS.md. It never starts a run. Local window only (null in a browser).
import { useCallback, useEffect, useState } from 'react';
import { api, type QueueInfo } from '../api';
import { onQueueChange } from './queueLive';
import { Modal } from '../components/Modal';
import { projectColor } from '../tokens';
import { QueueTimeline } from './QueueTimeline';
import { chipsOf, handedLabel, handedOn, handedTip } from './queueOwner';

export function useQueues(): { queues: Record<string, QueueInfo>; reload: () => void } {
  const [queues, setQueues] = useState<Record<string, QueueInfo>>({});
  const reload = useCallback(() => {
    api.queueList().then((r) => { if (r && r.ok) setQueues(r.items); }).catch(() => { /* keep the last list */ });
  }, []);
  useEffect(() => {
    reload();
    return onQueueChange(reload);
  }, [reload]);
  return { queues, reload };
}

interface Props { name: string; info: QueueInfo | undefined; busy: boolean; toast: (m: string) => void; reload: () => void }

export function QueueList({ name, info, busy, toast, reload }: Props) {
  const [working, setWorking] = useState(false);
  const [full, setFull] = useState<QueueInfo['rows'] | null>(null);
  const [fullParked, setFullParked] = useState<NonNullable<QueueInfo['parked']>>([]);
  // V1.5.89-1: while the pop-up is open it re-reads on every queue change (rows are replaced in place, so scroll stays; skipped while a drag is going)
  const isOpen = full !== null;
  useEffect(() => {
    if (!isOpen) return;
    return onQueueChange(() => {
      if (document.querySelector('.qt-line.dragging')) return;
      api.queueList(true).then((r) => { const mine = r && r.ok ? r.items[name] : undefined; if (mine) { setFull(mine.rows); setFullParked(mine.parked || []); } }).catch(() => { /* keep the last list */ });
    });
  }, [isOpen, name]);
  if (!info) return null;
  async function openFull() {
    try {
      const r = await api.queueList(true);
      const mine = r && r.ok ? r.items[name] : undefined;
      if (mine) { setFull(mine.rows); setFullParked(mine.parked || []); } else toast('Could not load the queue.');
    } catch { toast('Could not load the queue.'); }
  }
  const queued = info.current !== 'none';
  const rows = info.rows;
  const why = busy ? 'A run is going.' : queued ? `${info.current} is already queued.` : !rows.length ? 'No open round to queue.' : '';
  const openWhy = !rows.length && !queued && !info.parkedCount ? 'The queue is empty.' : '';
  async function queueNext() {
    setWorking(true);
    try {
      const r = await api.queueNext(name);
      if (r && r.ok) toast(`${r.round} is queued for the next round.`);   // Colin, 2026-12-21: no error pop-up when nothing can be queued (the box already says why); the button stays quiet
      reload();
    } catch { toast('Could not queue the next round.'); } finally { setWorking(false); }
  }
  return (
    <div className="pq" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="pq-hd">Queue</div>
      {rows.length ? (
        <ol className="pq-list">
          {rows.map((r) => {
            const hand = handedOn(r), on = r.id === info.current;
            return (
              <li key={r.id} className={on ? 'on' : ''} title={hand ? handedTip(r) : `${r.id}${r.title ? ': ' + r.title : ''} (${r.open} open item${r.open === 1 ? '' : 's'})`}>
                <b>{r.id}</b><span>{r.title || 'Untitled round'}</span>
                {chipsOf(r).map((c) => <i key={c} className="pq-role">{c}</i>)}
                <em>{on ? 'Queued' : hand ? handedLabel(r) : `${r.open} open`}</em>
              </li>
            );
          })}
        </ol>
      ) : <div className="pq-empty">{queued ? 'Nothing waiting.' : 'No rounds yet.'}</div>}
      {(info.total ?? rows.length) > rows.length && <div className="pq-empty">{(info.total ?? rows.length) - rows.length} more</div>}
      <div className="pq-btns">
        <button type="button" className="btn pq-btn" disabled={!!why || working} title={why || `Set CURRENT ROUND to ${rows[0]?.id}. No run starts.`} onClick={() => void queueNext()}>
          {working ? 'Queuing…' : 'Queue next round'}
        </button>
        <button type="button" className="btn pq-btn" disabled={!!openWhy} title={openWhy ? openWhy : busy ? 'Show every open round. The order is locked while a run is going.' : 'Show every open round. Drag a round to change the order.'} onClick={() => void openFull()}>
          Open queue
        </button>
      </div>
      {/* V1.5.86-2: a button that cannot act says why in a visible line, not only in a tooltip. */}
      {(why || openWhy) && <div className="pq-empty pq-why" role="status">{why || openWhy}</div>}
      {/* Modal renders through a portal to document.body (V1.5.12-5), so the card never clips it. */}
      <Modal open={full !== null} onClose={() => setFull(null)} title={`${name}: queue`} width={560}>
        <QueueTimeline name={name} color={projectColor(name).base} info={info} rows={full || []} parked={fullParked} dnd={{ busy, toast, reload, after: () => { void openFull(); } }} />
        <button type="button" className="btn" autoFocus onClick={() => setFull(null)}>Close</button>
      </Modal>
    </div>
  );
}
