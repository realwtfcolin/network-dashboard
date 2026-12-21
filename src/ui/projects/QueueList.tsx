// V1.4.4: the queue list on a Projects card: CURRENT ROUND and the open rounds after it (same order the runner takes them),
// plus "Queue next round", which only sets CURRENT ROUND in TWEAKS.md. It never starts a run. Local window only (null in a browser).
import { useCallback, useEffect, useState } from 'react';
import { api, type QueueInfo } from '../api';
import { onVaultChange } from '../graph/useLive';
import { Modal } from '../components/Modal';
import { projectColor } from '../tokens';
import { QueueTimeline } from './QueueTimeline';

export function useQueues(): { queues: Record<string, QueueInfo>; reload: () => void } {
  const [queues, setQueues] = useState<Record<string, QueueInfo>>({});
  const reload = useCallback(() => {
    api.queueList().then((r) => { if (r && r.ok) setQueues(r.items); }).catch(() => { /* keep the last list */ });
  }, []);
  useEffect(() => {
    reload();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(reload, 500); }, reload);
    return () => { clearTimeout(t); off(); };
  }, [reload]);
  return { queues, reload };
}

interface Props { name: string; info: QueueInfo | undefined; busy: boolean; toast: (m: string) => void; reload: () => void }

export function QueueList({ name, info, busy, toast, reload }: Props) {
  const [working, setWorking] = useState(false);
  const [full, setFull] = useState<QueueInfo['rows'] | null>(null);
  const [fullParked, setFullParked] = useState<NonNullable<QueueInfo['parked']>>([]);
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
  async function queueNext() {
    setWorking(true);
    try {
      const r = await api.queueNext(name);
      toast(r && r.ok ? `${r.round} is queued for the next round.` : `Could not queue: ${r && !r.ok ? r.error : 'not available here'}`);
      reload();
    } catch { toast('Could not queue the next round.'); } finally { setWorking(false); }
  }
  return (
    <div className="pq" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="pq-hd">Queue</div>
      {rows.length ? (
        <ol className="pq-list">
          {rows.map((r) => {
            const on = r.id === info.current;
            return (
              <li key={r.id} className={on ? 'on' : ''} title={`${r.id}${r.title ? ': ' + r.title : ''} (${r.open} open item${r.open === 1 ? '' : 's'})`}>
                <b>{r.id}</b><span>{r.title || 'Untitled round'}</span>
                <em>{on ? 'Queued' : `${r.open} open`}</em>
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
        <button type="button" className="btn pq-btn" disabled={!rows.length && !queued} title={!rows.length && !queued ? 'The queue is empty.' : 'Show every open round. Read-only.'} onClick={() => void openFull()}>
          Open queue
        </button>
      </div>
      {/* Modal renders through a portal to document.body (V1.5.12-5), so the card never clips it. */}
      <Modal open={full !== null} onClose={() => setFull(null)} title={`${name}: queue`} width={560}>
        <QueueTimeline name={name} color={projectColor(name).base} info={info} rows={full || []} parked={fullParked} dnd={{ busy, toast, reload, after: () => { void openFull(); } }} />
        <button type="button" className="btn" autoFocus onClick={() => setFull(null)}>Close</button>
      </Modal>
    </div>
  );
}
