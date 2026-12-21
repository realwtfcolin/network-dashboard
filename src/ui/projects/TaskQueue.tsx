// V1.5.86-1/-2: the Queue box of the three task cards (General tasks, Vault check, Debugging tasks). Same classes as the project Queue box (projects.css .pq*):
// the next 3 waiting tasks (role chip + short title), "N more", then Queue next round and Open queue (read-only pop-up with every waiting task).
// Queue next round puts the next task in the General tasks queue (queueRole) and picks the card as the run dock's target; the run itself is Run task in the
// run bar, so the usage gate and the High confirm stay in one place. A button that cannot act is disabled AND says why in a visible line (never only a tooltip).
// V1.5.91: the rows come from main (queue:tasks) in run order. Open queue can move a waiting task, remove any entry, and lists finished or stuck entries apart.
import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, X } from 'lucide-react';
import { api, isRemote, type QueueTaskRow, type Requeue } from '../api';
import { onQueueChange } from './queueLive';
import { Modal } from '../components/Modal';
import { queueRole } from './taskRole';

export interface TaskItem { id: string; title: string; role: string }
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

/** The reason a task-card queue button cannot act ('' = it can). Exported so the selfTest and the cards read the same rule. */
export const taskQueueWhy = (count: number, busy: boolean, remote: boolean) => (remote ? 'Remote view: queueing works in the local window only.' : busy ? 'A run is going: wait for it to finish.' : !count ? 'No task is waiting.' : '');

export function TaskQueue({ title, kind, role, fallback, busy, toast, pick }: { title: string; kind: 'general' | 'debug' | 'vault'; role: string; fallback?: TaskItem; busy: boolean; toast: (m: string) => void; pick: () => void }) {
  const [working, setWorking] = useState(false);
  const [full, setFull] = useState(false);
  const [all, setAll] = useState<QueueTaskRow[]>([]);
  const [ask, setAsk] = useState<QueueTaskRow[] | null>(null);
  const [parked, setParked] = useState<Record<string, Requeue>>({});
  const [askQ, setAskQ] = useState<QueueTaskRow | null>(null);
  const load = useCallback(() => {
    if (!isRemote) api.requeueCheck('').then((r) => { if (r && r.ok) setParked(r.tasks); }).catch(() => { /* the buttons stay hidden */ });
    api.queueTasks().then((r) => { if (r && r.ok) setAll(r[kind]); }).catch(() => { /* keep the last list */ });
  }, [kind]);
  useEffect(() => { load(); return onQueueChange(load); }, [load]);
  const waiting = all.filter((t) => t.state === 'waiting');
  const old = all.filter((t) => t.state !== 'waiting');
  const items: TaskItem[] = waiting.length ? waiting : fallback && !all.length ? [fallback] : [];
  const why = taskQueueWhy(items.length, busy, isRemote);
  const openWhy = items.length || all.length ? '' : 'The queue is empty.';
  const locked = busy || working || isRemote;
  const lockWhy = busy ? 'A run is going. Wait for it to finish.' : working ? 'Working…' : '';
  async function queueNext() {
    setWorking(true);
    try {
      if (role) {
        const q = await queueRole(role);
        if (!q.ok) { toast(q.error || 'Could not queue the next task.'); return; }
      }
      pick();
      toast(`${short(items[0].title, 50)} is next. Press Run task in the run bar to start it.`);
    } catch { toast('Could not queue the next task.'); } finally { setWorking(false); }
  }
  async function change(action: 'up' | 'down' | 'remove', ids: string[]) {
    setWorking(true);
    try {
      const r = await api.queueTask(action, ids);
      if (!r || !r.ok) toast(`Nothing changed: ${(r && !r.ok && r.error) || 'not available here'}`);
      else if (action === 'remove') toast(ids.length === 1 ? 'Removed from the queue' : `${ids.length} removed from the queue`);
      load(); setAsk(null);
    } catch (e) { toast(`Nothing changed: ${(e as Error).message}`); } finally { setWorking(false); }
  }
  async function requeue(t: QueueTaskRow) {
    setWorking(true);
    try {
      const r = await api.requeueTask(t.id);
      toast(r && r.ok ? 'Back in the queue' : `Nothing changed: ${(r && !r.ok && r.error) || 'not available here'}`);
      load(); setAskQ(null);
    } catch (e) { toast(`Nothing changed: ${(e as Error).message}`); } finally { setWorking(false); }
  }
  const row = (t: TaskItem) => (
    <li key={t.id} title={t.title}><span>{short(t.title, 60)}</span>{t.role && <i className="pq-role">{t.role}</i>}</li>
  );
  const popRow = (t: QueueTaskRow, k: number) => (
    <div className="tq-row" key={t.id}>
      <span title={t.title}>{short(t.title, 160)}</span>
      {t.state !== 'waiting' && <em>{t.state === 'done' ? 'Already done' : 'Tried, stuck'}</em>}
      {t.role && <i className="pq-role">{t.role}</i>}
      {!isRemote && t.state === 'stuck' && parked[t.id] && <button type="button" className="btn pq-btn qt-requeue" disabled={locked || !!parked[t.id].why} title={parked[t.id].why || lockWhy || 'Take the parked mark off so the next run takes it again'} onClick={() => setAskQ(t)}><RotateCcw size={12} aria-hidden="true" />Re-queue</button>}
      {!isRemote && t.state === 'waiting' && !t.handoffOnly && <>
        <button type="button" className="qt-x" aria-label="Move up" title={lockWhy || (k === 0 ? 'Already first' : 'Move up')} disabled={locked || k === 0} onClick={() => void change('up', [t.id])}><ArrowUp size={14} aria-hidden="true" /></button>
        <button type="button" className="qt-x" aria-label="Move down" title={lockWhy || 'Move down'} disabled={locked || k === waiting.filter((x) => !x.handoffOnly).length - 1} onClick={() => void change('down', [t.id])}><ArrowDown size={14} aria-hidden="true" /></button>
      </>}
      {!isRemote && <button type="button" className="qt-x" aria-label="Remove from the queue" title={lockWhy || 'Remove from the queue'} disabled={locked} onClick={() => setAsk([t])}><X size={14} aria-hidden="true" /></button>}
      {t.state === 'stuck' && parked[t.id]?.why && <small className="qt-why">{parked[t.id].why}</small>}
    </div>
  );
  const rows = items.slice(0, 3);
  return (
    <div className="pq" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="pq-hd">Queue</div>
      {rows.length ? <ol className="pq-list">{rows.map(row)}</ol> : <div className="pq-empty">Nothing waiting.</div>}
      {items.length > 3 && <div className="pq-empty">{items.length - 3} more</div>}
      {old.length > 0 && <div className="pq-empty">{old.length} old or stuck: open the queue to clear {old.length === 1 ? 'it' : 'them'}.</div>}
      <div className="pq-btns">
        <button type="button" className="btn pq-btn" disabled={!!why || working} title={why || 'Put the next task in the queue and pick this card. No run starts.'} onClick={() => void queueNext()}>
          {working ? 'Queuing…' : 'Queue next round'}
        </button>
        <button type="button" className="btn pq-btn" disabled={!!openWhy} title={openWhy || 'Show the whole queue, to reorder or remove.'} onClick={() => setFull(true)}>Open queue</button>
      </div>
      {(why || openWhy) && <div className="pq-empty pq-why" role="status">{why || openWhy}</div>}
      <Modal open={full} onClose={() => setFull(false)} title={`${title}: queue`} width={620}>
        <div className="tq-pop">
          {busy && <p className="g-muted">A run is going, so the queue is locked until it finishes.</p>}
          {waiting.length ? waiting.map(popRow) : <p className="g-muted">Nothing waiting.</p>}
          {old.length > 0 && <>
            <div className="tq-hd"><span>Old or stuck ({old.length})</span>{!isRemote && <button type="button" className="btn pq-btn" disabled={locked} title={lockWhy || 'Remove every old and stuck entry'} onClick={() => setAsk(old)}>Clear all</button>}</div>
            {old.map(popRow)}
          </>}
        </div>
        <button type="button" className="btn" autoFocus onClick={() => setFull(false)}>Close</button>
      </Modal>
      <Modal open={!!askQ} onClose={() => setAskQ(null)} title="Re-queue this task?" width={460}>
        {askQ && <>
          <p className="g-muted">{short(askQ.title, 200)}</p>
          <p className="g-muted">It was parked because: {parked[askQ.id]?.reason || 'no reason was written'}</p>
          <p className="g-muted">Re-queue it only if that is fixed. Its parked mark comes off in Tasks.md; nothing runs now.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setAskQ(null)}>Cancel</button>
            <button type="button" className="btn pq-btn" disabled={working} title={lockWhy || 'Re-queue'} onClick={() => void requeue(askQ)}>Re-queue</button>
          </div>
        </>}
      </Modal>
      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask && ask.length > 1 ? `Remove ${ask.length} entries?` : 'Remove from the queue?'} width={460}>
        {ask && <>
          <p className="g-muted">{ask.length === 1 ? short(ask[0].title, 200) : 'All the old and stuck entries.'}</p>
          <p className="g-muted">The task moves to Done in Tasks.md and its handoff line is closed. Nothing is deleted or run.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setAsk(null)}>Cancel</button>
            <button type="button" className="btn pq-btn" disabled={working} title={lockWhy || 'Remove'} onClick={() => void change('remove', ask.map((x) => x.id))}>Remove</button>
          </div>
        </>}
      </Modal>
    </div>
  );
}
