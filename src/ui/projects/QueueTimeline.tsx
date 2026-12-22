// V1.5.12-6 / V1.5.83: the Open queue pop-up body: a header (project, current round, counts), the ACTIVE rounds in the order the runner takes them, then the Parked section.
// Drag a round to a new place (grip handle, mouse or keyboard Alt+Up / Alt+Down) to change what runs next: after a confirm the open rounds are renumbered to match
// (src/core/queueorder.js). Not while that project runs. Parked rounds sit at the bottom, greyed and not draggable: they are handled in the Inbox (Allow / Decline, Resolve,
// Send to Debugger, Dismiss), and a resolved round re-joins at the bottom of the active list. Status chips carry an icon and a word, so they read without colour.
// V1.5.84-1: HTML5 drag (draggable + dataTransfer) did not work in the Electron window: the row's class changed inside dragstart (React re-render
// of the dragged node), which Chromium answers by ending the drag at once. Drag is now pointer-based: press anywhere on a row (not on a link or
// another button), move 5 px, a drop line shows where it lands, release to get the confirm. Undo is offered for 8 s after a reorder.
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { ArrowRight, Clock, GripVertical, Hand, Lock, Minus, Pause, RotateCcw, X, type LucideProps } from 'lucide-react';
import type { ComponentType } from 'react';
import { api, isRemote, type QueueInfo, type QueueParked, type QueueRow, type QueueStatus, type Requeue } from '../api';
import { Modal } from '../components/Modal';
import { goTo } from '../nav';
import { InstallButton } from '../blockers/InstallButton';
import { chipsOf, handedOn, handedTip } from './queueOwner';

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
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
  const [ask, setAsk] = useState<{ order: string[] } | null>(null);
  const [working, setWorking] = useState(false);
  const [undo, setUndo] = useState<string[] | null>(null);
  const [gone, setGone] = useState<string | null>(null);   // V1.5.91: the round asked about, then the one just removed
  const [removed, setRemoved] = useState<string | null>(null);
  const [parkedInfo, setParkedInfo] = useState<Record<string, Requeue>>({});
  const [askQ, setAskQ] = useState<string | null>(null);   // the parked round asked about for re-queue
  const parkedKey = `${rows.map((r) => r.id + r.open).join()}|${parked.map((r) => r.id + r.parked).join()}|${dnd?.busy}`;
  useEffect(() => {
    if (isRemote) return;
    let live = true;
    api.requeueCheck(name).then((r) => { if (live && r && r.ok) setParkedInfo(r.rounds); }).catch(() => { /* the buttons stay hidden */ });
    return () => { live = false; };
  }, [name, parkedKey]);
  const requeue = async (id: string) => {
    if (!dnd) return;
    setWorking(true);
    try {
      const r = await api.requeueRound(name, id, parkedInfo[id]?.allow);
      dnd.toast(r && r.ok ? `${id} is back in the queue` : `Nothing changed: ${(r && !r.ok && r.error) || 'not available here'}`);
      setAskQ(null); dnd.reload(); dnd.after?.();
    } catch (e) { dnd.toast(`Nothing changed: ${(e as Error).message}`); } finally { setWorking(false); }
  };
  const requeueButton = (id: string) => {
    const q = parkedInfo[id];
    if (!q || !dnd || isRemote) return null;
    return <button type="button" className="btn pq-btn qt-requeue" disabled={working || !!q.why || dnd.busy} title={q.why || 'Put this round back in the queue'} onClick={() => setAskQ(id)}><RotateCcw size={12} aria-hidden="true" />{q.allow?.length ? 'Allow and re-queue' : 'Re-queue'}</button>;
  };
  const installButtons = (id: string) => {
    const q = parkedInfo[id];
    if (!q || !dnd || isRemote) return null;
    return <>
      {(q.installs || []).map((c) => <InstallButton key={c.command} project={name} round={id} cmd={c} className="btn pq-btn qt-requeue" onDone={() => { dnd.reload(); dnd.after?.(); }} />)}
      {!!q.askInstall && <button type="button" className="btn pq-btn qt-requeue" disabled={working} title="The Debugger names the exact command, then an Install button appears here" onClick={() => void askDebugger(q.askInstall!)}>Ask Debugger for the command</button>}
    </>;
  };
  const askDebugger = async (blocker: string) => {
    const r = (await api.blockersDebug(blocker).catch((e: Error) => ({ ok: false, error: e.message }))) as { ok?: boolean; error?: string } | null;
    dnd?.toast(r && r.ok ? 'Queued for the Debugger (General tasks)' : `Nothing changed: ${(r && r.error) || 'not available here'}`);
  };
  const list = useRef<HTMLOListElement>(null);
  const press = useRef<{ id: string; y: number; pid: number; on: boolean } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);
  useEffect(() => { if (!removed) return; const t = setTimeout(() => setRemoved(null), 8000); return () => clearTimeout(t); }, [removed]);
  const canRemove = !!dnd && !dnd.busy && !isRemote;
  const remove = async (id: string, restore: boolean) => {
    if (!dnd) return;
    setWorking(true);
    try {
      const r = await api.queueRemove(name, id, restore);
      if (r && r.ok) { dnd.toast(restore ? `${id} is back in the queue` : `${id} removed from the queue`); setRemoved(restore ? null : id); setGone(null); dnd.reload(); dnd.after?.(); }
      else dnd.toast(`Nothing changed: ${(r && !r.ok && r.error) || 'not available here'}`);
    } catch (e) { dnd.toast(`Nothing changed: ${(e as Error).message}`); } finally { setWorking(false); }
  };
  const removeButton = (id: string, first: boolean) => canRemove && <button type="button" className={`qt-x${first ? ' first' : ''}`} aria-label={`Remove ${id} from the queue`} title="Remove from the queue" onClick={() => setGone(id)}><X size={14} aria-hidden="true" /></button>;
  const openItems = rows.reduce((n, r) => n + r.open, 0);
  const locked = !!dnd && dnd.busy;
  const canMove = !!dnd && !locked && !isRemote && rows.length > 1;
  const ids = rows.map((r) => r.id);
  // the new order when `from` is put before (or after) `to`
  const place = (from: string, to: string, after: boolean) => { const a = ids.filter((x) => x !== from); let at = a.indexOf(to); if (at < 0) at = a.length; else if (after) at += 1; a.splice(at, 0, from); return a; };
  const propose = (order: string[]) => { if (order.join() !== ids.join()) setAsk({ order }); };
  // the row under the pointer: before a row when above its middle, after the last row when below every middle
  const target = (y: number): { id: string; after: boolean } | null => {
    const els = list.current ? Array.from(list.current.querySelectorAll<HTMLElement>('li[data-qid]')) : [];
    for (const el of els) { const r = el.getBoundingClientRect(); if (y < r.top + r.height / 2) return { id: el.dataset.qid!, after: false }; }
    const last = els[els.length - 1];
    return last ? { id: last.dataset.qid!, after: true } : null;
  };
  const down = (e: RPointerEvent<HTMLLIElement>, id: string) => {
    if (!canMove || e.button !== 0 || (e.target as HTMLElement).closest('a, input, textarea, select, button:not(.qt-grip)')) return;
    press.current = { id, y: e.clientY, pid: e.pointerId, on: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
  };
  const move = (e: RPointerEvent<HTMLLIElement>) => {
    const p = press.current;
    if (!p || p.pid !== e.pointerId) return;
    if (!p.on) { if (Math.abs(e.clientY - p.y) < 5) return; p.on = true; setDrag(p.id); }
    e.preventDefault();
    setOver(target(e.clientY));
    const l = list.current;
    if (l) { const r = l.getBoundingClientRect(); if (e.clientY < r.top + 28) l.scrollTop -= 10; else if (e.clientY > r.bottom - 28) l.scrollTop += 10; }
  };
  const up = (e: RPointerEvent<HTMLLIElement>) => {
    const p = press.current;
    if (!p || p.pid !== e.pointerId) return;
    press.current = null;
    const t = p.on ? target(e.clientY) : null;
    setDrag(null); setOver(null);
    if (t && t.id !== p.id) propose(place(p.id, t.id, t.after));
  };
  const cancel = () => { press.current = null; setDrag(null); setOver(null); };
  const key = (e: React.KeyboardEvent, id: string) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !canMove) return;
    e.preventDefault();
    const i = ids.indexOf(id), j = e.key === 'ArrowUp' ? i - 1 : i + 1;
    if (j >= 0 && j < ids.length) propose(place(id, ids[j], j > i));
  };
  const lockText = !dnd ? '' : isRemote ? 'The order can only be changed in the dashboard window on this computer.' : locked ? `A run is going on ${name}, so the order is locked. You can change it when the run finishes.` : '';
  // what each round would be called after the move: the numbers they have now, handed out ascending (the same rule as queueorder.js)
  const preview = (order: string[]) => {
    const asc = [...ids].sort((a, b) => { const x = a.slice(1).split('.').map(Number), y = b.slice(1).split('.').map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    return order.map((id, k) => ({ id, now: asc[k] }));
  };
  const confirm = async () => {
    if (!ask || !dnd) return;
    setWorking(true);
    try {
      const before = ids;
      const r = await api.queueReorder(name, ask.order);
      if (r && r.ok) {
        dnd.toast(r.changed ? `Queue reordered${r.warn ? ` (${r.warn})` : ''}` : 'The queue already had that order');
        // Undo: the same rounds (under their new numbers) back in the order they had before
        if (r.changed) { const nameOf = (id: string) => r.map?.[id] ?? preview(ask.order).find((x) => x.id === id)?.now ?? id; setUndo(before.map(nameOf)); }
        setAsk(null); dnd.reload(); dnd.after?.();
      } else dnd.toast(`Nothing changed: ${(r && !r.ok && r.error) || 'not available here'}`);
    } catch (e) { dnd.toast(`Nothing changed: ${(e as Error).message}`); } finally { setWorking(false); }
  };
  const undoNow = async () => {
    if (!undo || !dnd) return;
    const order = undo;
    setUndo(null); setWorking(true);
    try {
      const r = await api.queueReorder(name, order);
      dnd.toast(r && r.ok ? 'Order put back' : `Could not undo: ${(r && !r.ok && r.error) || 'not available here'}`);
      dnd.reload(); dnd.after?.();
    } catch (e) { dnd.toast(`Could not undo: ${(e as Error).message}`); } finally { setWorking(false); }
  };
  return (
    <div className="qt" style={{ ['--c' as string]: color }}>
      {lockText && <div className="qt-lock" role="status"><Lock size={14} aria-hidden />{lockText}</div>}
      {undo && <div className="qt-undo" role="status"><span>Queue reordered.</span><button type="button" className="btn pq-btn" disabled={working || locked} onClick={() => void undoNow()}>Undo</button></div>}
      {removed && <div className="qt-undo" role="status"><span>{removed} removed.</span><button type="button" className="btn pq-btn" disabled={working || locked} onClick={() => void remove(removed, true)}>Undo</button></div>}
      <div className="qt-head">
        <b>{name}</b>
        <span>Current round: {info.current === 'none' ? 'none' : info.current}</span>
        <span>{rows.length} open round{rows.length === 1 ? '' : 's'} · {openItems} open item{openItems === 1 ? '' : 's'}</span>
      </div>
      {canMove && <div className="qt-hint">Press and drag any round to change what runs next (or focus its grip and use Alt+Up / Alt+Down). The top one runs first.</div>}
      {dnd && !lockText && rows.length === 1 && <div className="qt-hint">Only one open round, so there is nothing to reorder.</div>}
      <ol ref={list} className={`qt-line${drag ? ' dragging' : ''}`} aria-label="Rounds in the order the runner takes them">
        {rows.map((r) => {
          const hand = handedOn(r);   // V1.5.77-2: the tooltip says which role runs a round with no Builder item
          const st0 = STATUS[r.status || (r.id === info.current ? 'queued' : 'later')];
          const st = st0;
          const total = r.itemsTotal ?? r.open;
          const can = canMove;
          const line = drag && over && over.id === r.id && drag !== r.id ? (over.after ? ' drop-after' : ' drop-before') : '';
          return (
            <li key={r.id} data-qid={r.id} className={`qt-item st-${r.status || 'later'}${can ? ' can' : ''}${drag === r.id ? ' dragging' : ''}${line}`}
              onPointerDown={(e) => down(e, r.id)} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={() => { if (press.current) cancel(); }}>
              <span className="qt-dot" aria-hidden><st.Icon size={12} /></span>
              <div className="qt-body">
                <div className="qt-top">
                  <b>{r.id}</b>
                  <span className="qt-title">{r.title || 'Untitled round'}</span>
                  {chipsOf(r).map((c) => <span key={c} className="qt-role">{c}</span>)}
                  <span className="qt-chip" title={hand ? handedTip(r) : undefined}><st.Icon size={12} aria-hidden />{st.label}</span>
                  {can && <button type="button" className="qt-grip" aria-label={`Move ${r.id} (drag, or Alt+Up and Alt+Down)`} title="Drag to reorder" onKeyDown={(e) => key(e, r.id)}><GripVertical size={14} aria-hidden="true" /></button>}
                  {removeButton(r.id, !can)}
                </div>
                {r.summary && <div className="qt-sum">{r.summary}</div>}
                <div className="qt-meta">
                  {r.priority && <span>Priority {r.priority}</span>}
                  <span>{r.open} open of {total} item{total === 1 ? '' : 's'}</span>
                  {installButtons(r.id)}{requeueButton(r.id)}
                </div>
                {parkedInfo[r.id] && <div className="qt-why">Has parked items: {parkedInfo[r.id].why || parkedInfo[r.id].reason}</div>}
              </div>
            </li>
          );
        })}
        {!rows.length && <li className="qt-empty">Nothing waiting.</li>}
      </ol>
      {parked.length > 0 && (
        <section className="qt-parked" aria-label="Parked rounds">
          <h4>Parked <span>{parked.length}</span></h4>
          <p className="qt-hint">Waiting on a blocker. Once it is gone, Re-queue puts the round at the bottom of the list above and clears its Inbox message. The X removes the round.</p>
          <ol className="qt-line">
            {parked.map((r) => (
              <li key={r.id} className="qt-item st-parked">
                <span className="qt-dot" aria-hidden><Pause size={12} /></span>
                <div className="qt-body">
                  <div className="qt-top"><b>{r.id}</b><span className="qt-title">{r.title || 'Untitled round'}</span><span className="qt-chip"><Pause size={12} aria-hidden />Parked</span>{removeButton(r.id, true)}</div>
                  {r.reason && <div className="qt-sum" title={r.reason}>{r.reason}</div>}
                  <div className="qt-meta"><span>{r.parked} parked item{r.parked === 1 ? '' : 's'}</span>{installButtons(r.id)}{requeueButton(r.id)}{parkedInfo[r.id]?.inbox && <button type="button" className="qt-link" onClick={() => goTo('Inbox')}>Open the Inbox</button>}</div>
                  {parkedInfo[r.id]?.why && <div className="qt-why" role="status">{parkedInfo[r.id].why}</div>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      <Modal open={!!askQ} onClose={() => setAskQ(null)} title={`Re-queue ${askQ || ''}?`} width={460}>
        {askQ && <>
          <p className="g-muted">It was parked because: {parkedInfo[askQ]?.reason || 'no reason was written'}</p>
          {!!parkedInfo[askQ]?.allow?.length && <p className="g-muted">This adds only these exact commands to what the Builder may run for {name}: <code>{parkedInfo[askQ]!.allow!.join(', ')}</code></p>}
          <p className="g-muted">Re-queue it only if the reason is fixed. It goes back in the queue at the bottom of the active list (and takes the next free version if later rounds have passed it); nothing runs now.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setAskQ(null)}>Cancel</button>
            <button type="button" className="btn pq-btn" disabled={working} onClick={() => void requeue(askQ)}>{parkedInfo[askQ]?.allow?.length ? 'Allow and re-queue' : 'Re-queue'}</button>
          </div>
        </>}
      </Modal>
      <Modal open={!!gone} onClose={() => setGone(null)} title={`Remove ${gone || ''} from the queue?`} width={460}>
        <p className="g-muted">Its unfinished items are marked as removed in TWEAKS.md, so no run picks them up. Nothing is deleted or run.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => setGone(null)}>Cancel</button>
          <button type="button" className="btn pq-btn" disabled={working} onClick={() => { if (gone) void remove(gone, false); }}>Remove</button>
        </div>
      </Modal>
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
