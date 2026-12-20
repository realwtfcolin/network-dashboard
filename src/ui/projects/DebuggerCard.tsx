// V1.5.54-3 / V1.5.58: the Debugger card (its own card next to General tasks): every open debugging task in one place, each with Details, Start Debugger and
// (for items only Colin can finish) Answer or Dismiss. Rows come from main (src/core/debugcard.js, the one HQueue.open rule).
import { useCallback, useEffect, useState } from 'react';
import { api, isRemote, type HandoffRef } from '../api';
import { Modal } from '../components/Modal';
import { goTo } from '../nav';
import { CardShell } from './CardShell';
import { DEBUGGER_COLOR } from '../tokens';

interface Row { id: string; source: string; title: string; project: string; round: string; since: string; state: string; detail: string; count: number; from: string; to: string; ref: HandoffRef }
interface View { ok?: boolean; running?: boolean; rows: Row[] }

const ago = (d: string) => {
  const t = Date.parse(d); if (!t) return d;
  const days = Math.floor((Date.now() - t) / 86400000);
  return days <= 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`;
};

/** `tick` changes whenever the vault data reloads, so the card follows the queue live (no reload). */
export function DebuggerCard({ tick, toast, index, reduce }: { tick: unknown; toast: (m: string) => void; index?: number; reduce?: boolean }) {
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    try { const r = (await api.debugCardList()) as View | null; setV(r && r.ok ? r : null); } catch { setV(null); }
  }, []);
  useEffect(() => { void load(); }, [load, tick]);
  if (!v) return null;
  const n = v.rows.length;
  const start = async (r: Row) => {
    setBusy(r.id);
    try {
      const q = (await api.debugCardStart(r.id)) as { ok?: boolean; error?: string } | null;
      if (!q || !q.ok) { toast((q && q.error) || 'Could not queue it'); return; }
      const s = (await api.runStart({ project: 'General tasks', dryRun: false, level: 'auto', kinds: [], role: 'Debugger' })) as { ok?: boolean; error?: string } | null;
      toast(s && s.ok ? 'Debugger started' : (s && s.error) || 'Queued; it could not start yet');
    } catch (e) { toast((e as Error).message); } finally { setBusy(''); void load(); }
  };
  const dismiss = async (r: Row) => {
    setBusy(r.id);
    try {
      const q = (await api.declineHandoff(r.ref, 'Dismissed from the Debugger card')) as { ok?: boolean; error?: string } | null;
      toast(q && q.ok ? 'Dismissed' : (q && q.error) || 'Could not dismiss it');
    } catch (e) { toast((e as Error).message); } finally { setBusy(''); void load(); }
  };
  const rowEl = (r: Row) => {
    const you = r.state === 'needs you';
    const why = you ? 'Only you can finish this: Answer or Dismiss it' : v.running ? 'A run is going: wait for it to finish' : 'Start the Debugger on this';
    return (
      <div className="dbc-row" key={r.id}>
        <div className="dbc-t" title={r.title}>{r.title}{r.count > 1 && <b> ×{r.count}</b>}</div>
        <div className="dbc-m muted">{[r.project, r.round, ago(r.since), r.state].filter(Boolean).join(' · ')}</div>
        <div className="dbc-a">
          <button type="button" className="pcard-open" onClick={() => setOpen(r)}>Details</button>
          {!you && !isRemote && <button type="button" className="pcard-open" disabled={!!busy || !!v.running} title={why} onClick={() => start(r)}>Start Debugger</button>}
          {you && <button type="button" className="pcard-open" title="Answer it in the Inbox" onClick={() => goTo('Inbox')}>Answer</button>}
          {you && <button type="button" className="pcard-open" disabled={!!busy} title="Dismiss it (you decide)" onClick={() => dismiss(r)}>Dismiss</button>}
        </div>
      </div>
    );
  };
  const needsYou = v.rows.filter((r) => r.state === 'needs you').length;
  const status = n === 0 ? 'Nothing to debug' : needsYou ? `${needsYou} need${needsYou === 1 ? 's' : ''} you` : v.running ? 'Running' : `${n} waiting`;
  return (
    <CardShell title="Debugger" ic="DB" status={status} statusKind={n === 0 ? 'idle' : needsYou ? 'paused' : v.running ? 'running' : 'idle'} index={index} reduce={reduce} accent={DEBUGGER_COLOR}
      rows={[
        { label: 'Open tasks', value: <span>{n === 0 ? 'None' : n}{n > 0 && <span className="dbc-n" aria-label={`${n} debugging tasks`}>{n > 99 ? '99+' : n}</span>}</span> },
        { label: 'Need you', value: needsYou || 'None' },
      ]}>
      <div className="dbc" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {n === 0 && <div className="dbc-tx muted">Nothing to debug</div>}
        {v.rows.slice(0, 3).map(rowEl)}
        {n > 3 && <button type="button" className="pcard-open" onClick={() => setAll(true)}>and {n - 3} more</button>}
      </div>
      <Modal open={all} onClose={() => setAll(false)} title={`Debugger: ${n} open task${n === 1 ? '' : 's'}`} width={560}>
        <div className="dbc dbc-all dbc-pop">{v.rows.map(rowEl)}</div>
      </Modal>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? open.title : ''} width={460}>
        {open && <div className="dbc-det dbc-pop">
          <p><b>State:</b> {open.state}{open.count > 1 ? ` (${open.count} identical)` : ''}</p>
          <p><b>From:</b> {open.from || '—'} to {open.to || '—'}{open.round ? ` · round ${open.round}` : ''}{open.since ? ` · ${open.since}` : ''}</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{open.detail}</p>
          <p className="muted">Source: {open.source === 'parked' ? 'a parked item in Handoffs' : open.source === 'needs-colin' ? 'a needs-Colin line in Handoffs' : 'an open handoff to the Debugger'}.</p>
        </div>}
      </Modal>
    </CardShell>
  );
}
