// V1.6.0-2: a card's side panel: job text, live log, hand-off chain and the existing Stop action.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useConfirm } from '../components/RunDock';
import type { Card } from './model';

type Res = { ok: boolean; error?: string } | null;

export function AgentPanel({ card, onClose, onStopped }: { card: Card | null; onClose: () => void; onStopped: () => void }) {
  const [note, setNote] = useState('');
  const { confirm, el } = useConfirm();
  const log = useRef<HTMLPreElement>(null);
  const asking = useRef(false);   // Esc on the confirm closes only the confirm
  const close = useRef(onClose);
  close.current = onClose;
  const key = card?.key;
  useEffect(() => {
    setNote('');
    if (!key) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !asking.current) close.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key]);
  const text = card?.detail.log.join('\n') || '';
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [text, key]);
  if (!card) return el;
  const d = card.detail;
  const stop = async () => {
    const p = d.stop!.project;
    asking.current = true;
    const yes = await confirm(`Stop ${p}?`, <p>The run finishes its current step, saves where it was, then stops.</p>, 'Stop');
    asking.current = false;
    if (!yes) return;
    let r = (await api.runStop(p)) as Res;
    if (!r || !r.ok) r = (await api.runStopExternal(p)) as Res;
    setNote(r?.ok ? 'Stop requested.' : r?.error || 'Stop is not available here.');
    onStopped();
  };
  return (
    <>
      {createPortal(
        <div className="ag-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <aside className="glass ag-panel" role="dialog" aria-label={`${card.role || 'Assistant'} details`}>
            <div className="ag-head">
              <h2>{card.role || 'Assistant'}</h2>
              <button type="button" className="ag-btn" onClick={onClose}>Close</button>
            </div>
            <p className="ag-muted">{[card.project, card.model, card.step].filter(Boolean).join(' · ')}</p>
            {d.job && <><h3>Job</h3><p>{d.job}</p></>}
            {d.chain.length > 1 && <><h3>Hand-off</h3><p>{d.chain.join(' → ')}</p></>}
            {text && <><h3>Live log</h3><pre ref={log}>{text}</pre></>}
            {d.stop && <button type="button" className="ag-btn ag-stop" onClick={() => { void stop(); }}>Stop</button>}
            {note && <p role="status">{note}</p>}
          </aside>
        </div>,
        document.body,
      )}
      {el}
    </>
  );
}
