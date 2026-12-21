// V1.5.54-3 / V1.5.58 / V1.5.64: the Debugger card (its own card next to General tasks). Same layout as every project card: the status line is
// Idle or Running, "Current task" is the one item it would work on next (with a small count badge), "Latest report" is its last run (time, what it
// did, which project). The list of every open debugging task (Details / Start Debugger / Answer / Dismiss) is not on the card face: it opens in
// the centered pop-up from the badge. Click the card to pick it; Run task and hold-for-auto are in the run bar. Rows come from main
// (src/core/debugcard.js, the one HQueue.open rule).
import { useCallback, useEffect, useState } from 'react';
import { api, isRemote, type HandoffRef, type RunLogEntry } from '../api';
import { Modal } from '../components/Modal';
import { goTo } from '../nav';
import { CardShell } from './CardShell';
import { DEBUGGER_COLOR } from '../tokens';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { BlockerRow } from '../blockers/BlockerRow';
import { useBlockers } from '../blockers/useBlockers';
import { GT, DEBUG_ROLE, setActiveRole } from './taskRole';
import type { RoleInfo } from './VaultCheckLine';
import { StatusIcon } from '../overview/StatusIcon';

interface Row { id: string; source: string; title: string; project: string; round: string; since: string; state: string; detail: string; count: number; from: string; to: string; ref: HandoffRef }
interface View { ok?: boolean; running?: boolean; rows: Row[] }

const ago = (d: string) => {
  const t = Date.parse(d); if (!t) return d;
  const days = Math.floor((Date.now() - t) / 86400000);
  return days <= 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`;
};
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const isOk = (r: string) => /^OK/i.test(r.trim());

/** `tick` changes whenever the vault data reloads, so the card follows the queue live (no reload). `running` = the Debugger is the run going now. */
export function DebuggerCard({ tick, toast, index, reduce, running, selected, onSelect, onInfo }: {
  tick: unknown; toast: (m: string) => void; index?: number; reduce?: boolean; running: boolean; selected: boolean; onSelect: () => void; onInfo: (i: RoleInfo) => void;
}) {
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const [all, setAll] = useState(false);
  const [openBk, setOpenBk] = useState('');   // V1.5.60: only one needs-you item open at a time
  const [last, setLast] = useState<RunLogEntry | null>(null);
  const [rep, setRep] = useState(false);
  const { rows: blockers } = useBlockers(tick);
  const load = useCallback(async () => {
    try { const r = (await api.debugCardList()) as View | null; setV(r && r.ok ? r : null); } catch { setV(null); }
    try {
      const l = await api.runLogList(GT);
      setLast(l && l.ok ? (l.all.find((e) => e.role === DEBUG_ROLE) || null) : null);
    } catch { setLast(null); }
  }, []);
  useEffect(() => { void load(); }, [load, tick]);
  const waiting = v ? v.rows.filter((r) => r.state === 'waiting').length : 0;
  const next = v ? v.rows.find((r) => r.state === 'waiting') : undefined;
  useEffect(() => { onInfo({ canRun: waiting > 0, why: waiting > 0 ? '' : 'No debugging task waiting', waiting }); }, [waiting]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const n = v.rows.length;
  const start = async (r: Row) => {
    setBusy(r.id);
    try {
      const q = (await api.debugCardStart(r.id)) as { ok?: boolean; error?: string } | null;
      if (!q || !q.ok) { toast((q && q.error) || 'Could not queue it'); return; }
      setActiveRole(DEBUG_ROLE);
      const s = (await api.runStart({ project: GT, dryRun: false, level: 'auto', kinds: [], role: DEBUG_ROLE })) as { ok?: boolean; error?: string } | null;
      toast(s && s.ok ? 'Debugger started' : (s && s.error) || 'Queued; it could not start yet');
    } catch (e) { toast((e as Error).message); } finally { setBusy(''); void load(); }
  };
  const dismiss = async (r: Row) => {
    setBusy(r.id);
    try {
      const q = (await api.declineHandoff(r.ref, 'Dismissed from the Debugging tasks card')) as { ok?: boolean; error?: string } | null;
      toast(q && q.ok ? 'Dismissed' : (q && q.error) || 'Could not dismiss it');
    } catch (e) { toast((e as Error).message); } finally { setBusy(''); void load(); }
  };
  const rowEl = (r: Row) => {
    const you = r.state === 'needs you';
    const why = you ? 'Only you can finish this: Answer or Dismiss it' : v.running ? 'A run is going: wait for it to finish' : 'Start the Debugger on this';
    // V1.5.60: a needs-you item that is a blocker is one collapsed row; clicking it opens the shared BlockerRow in place.
    const bk = you ? blockers.find((b) => b.id === `parked:${r.id}` || b.id === `permission:${r.id}`) : undefined;
    if (bk) {
      const isOpen = openBk === bk.id;
      return (
        <div className="dbc-row" key={r.id}>
          <button type="button" className="dbc-t dbc-tog" title={r.title} aria-expanded={isOpen} onClick={() => setOpenBk(isOpen ? '' : bk.id)}>
            {isOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}{bk.why}{r.count > 1 && <b> ×{r.count}</b>}
          </button>
          {isOpen && <BlockerRow b={bk} layout="stack" onDone={() => { setOpenBk(''); void load(); }} />}
        </div>
      );
    }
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
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
  const kind = last ? (isOk(last.result) ? 'pass' : /FAIL/i.test(last.result) ? 'fail' : /NEEDS/i.test(last.result) ? 'needs' : 'note') as 'pass' | 'note' | 'needs' | 'fail' : 'pass';
  return (
    <CardShell title="Debugging tasks" ic="DT" status={running ? 'Running' : 'Idle'} statusKind={running ? 'running' : 'idle'} index={index} reduce={reduce} accent={DEBUGGER_COLOR}
      selected={selected} running={running} onSelect={onSelect} pick="Pick Debugging tasks as the run dock's target"
      rows={[
        { label: 'Current task', title: next ? next.title : 'Nothing waiting', value: (
          <span className="dbc-cur" onClick={stop} onKeyDown={stop}>
            <span className="dbc-ct">{next ? short(next.title, 60) : n ? 'Waiting on you' : 'Nothing to debug'}</span>
            {n > 0 && <button type="button" className="dbc-n" aria-label={`Show all ${n} debugging tasks`} title={`${n} open debugging task${n === 1 ? '' : 's'}: show the list`} onClick={() => setAll(true)}>{n > 99 ? '99+' : n}</button>}
          </span>) },
        { label: 'Latest report', title: last ? `${last.stamp}: ${last.summary}` : 'The Debugger has not run yet', value: last ? (
          <span className="pcard-rep" onClick={stop} onKeyDown={stop}>
            <span className="pcard-rw" title={last.stamp}>{last.stamp.slice(5, 10)}</span>
            <StatusIcon kind={kind} label={`${last.result} · ${last.stamp}`} reduce={!!reduce} />
            <button type="button" data-qa="safe" className={`pcard-open ${kind}`} title="Open the latest debugging task report" aria-label="Open the latest debugging task report" onClick={() => setRep(true)}>Open</button>
          </span>) : '—' },
      ]}>
      <Modal open={all} onClose={() => setAll(false)} title={`Debugging tasks: ${n} open`} width={560}>
        <div className="dbc dbc-all dbc-pop">{n === 0 ? <div className="dbc-tx muted">Nothing to debug</div> : v.rows.map(rowEl)}</div>
      </Modal>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? open.title : ''} width={460}>
        {open && <div className="dbc-det dbc-pop">
          <p><b>State:</b> {open.state}{open.count > 1 ? ` (${open.count} identical)` : ''}</p>
          <p><b>From:</b> {open.from || '—'} to {open.to || '—'}{open.round ? ` · round ${open.round}` : ''}{open.since ? ` · ${open.since}` : ''}</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{open.detail}</p>
          <p className="muted">Source: {open.source === 'parked' ? 'a parked item in Handoffs' : open.source === 'needs-colin' ? 'a needs-Colin line in Handoffs' : 'an open handoff to the Debugger'}.</p>
        </div>}
      </Modal>
      <Modal open={rep && !!last} onClose={() => setRep(false)} title="Debugging task report" width={500}>
        {last && <div className="dbc-det dbc-pop">
          <p><b>When:</b> {last.stamp}</p>
          <p><b>Result:</b> {last.result}</p>
          <p style={{ whiteSpace: 'pre-wrap' }}><b>What it did:</b> {last.summary}</p>
          <p className="muted">{[last.model !== 'n/a' && last.model, last.effort !== 'n/a' && last.effort, last.minutes !== 'n/a' && `${last.minutes} min`, last.cost !== 'n/a' && last.cost].filter(Boolean).join(' · ')}</p>
        </div>}
      </Modal>
    </CardShell>
  );
}
