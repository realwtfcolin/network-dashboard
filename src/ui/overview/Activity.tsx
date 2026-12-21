// V1.3.5-4 (R7d): the Activity box. Two one-line tickers (Handoffs, Recent runs), each showing only the latest item;
// a new item rolls the old line up and the new one in (Reduce motion: instant). Clicking a ticker or "View all N" opens
// the full list in a slide-over drawer from the right (Esc closes). Lists follow the old History (histhandoffs.js,
// histruns.js); runs show the 5-hour usage percent of their round (no dollars) and the pass/fail icon.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { api, isRemote, LOCAL_ONLY_NOTE, type FanoutStatus, type HandoffLine } from '../api';
import '../fanout/fanout.css';
import { NEUTRAL_COLOR, projectColor } from '../tokens';
import { StatusIcon } from './StatusIcon';
import { useBlockers, type BlockerLogEntry } from '../blockers/useBlockers';
import { isDone, useMarks } from '../projects/attention';
import { handoffStatus, newestHandoffs, projectIn, runKey, runStatus, stampWhen, type RunRow } from './model';

type Which = 'handoffs' | 'runs' | 'blockers' | null;
const pctText = (p: number | null) => (p == null ? '' : `${p < 10 ? p.toFixed(1) : Math.round(p)}%`);
const colorFor = (project: string) => (project && !/^General/i.test(project) ? projectColor(project).base : NEUTRAL_COLOR.base);
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

interface Props { handoffs: HandoffLine[] | undefined; runs: RunRow[]; projects: string[]; reduce: boolean; fanout?: FanoutStatus | null }

/** V1.3.10-4: the ticker line of a parallel run: "3 workers on: <task>" while running, "Merged: <result>" with the pass icon after. */
function fanoutTick(f: FanoutStatus | null | undefined): { key: string; text: string; kind: 'pass' | 'fail' | null } | null {
  if (!f) return null;
  if (f.state === 'running' || f.state === 'merging') return { key: `fo:${f.startedAt}:${f.state}`, text: `${f.workers.length} workers on: ${f.task}`, kind: null };
  if (f.state === 'done' && Date.now() - (f.endedAt || 0) < 10 * 60000) return { key: `fo:${f.startedAt}:done`, text: `Merged: ${f.merge.result || f.merge.line || f.task}`, kind: 'pass' };
  return null;
}

export function Activity({ handoffs, runs, projects, reduce, fanout }: Props) {
  const [open, setOpen] = useState<Which>(null);
  const hs = newestHandoffs(handoffs);
  const h0 = hs[0], r0 = runs[0];
  const hKey = h0 ? [h0.date, h0.from, h0.to, h0.text].join('|') : 'none';
  const ft = fanoutTick(fanout);
  const { log: bkLog } = useBlockers(handoffs);   // V1.5.60-5: every Resolve, Send to Debugger and Dismiss, newest first
  const b0 = bkLog[0];
  return (
    <div className="glass ov-frame ov-activity">
      <h2 className="ov-h2">Activity</h2>
      <Ticker title="Handoffs" count={hs.length} onOpen={() => setOpen('handoffs')} itemKey={hKey} reduce={reduce}>
        {h0 ? <HandoffLineView x={h0} projects={projects} /> : <span className="tx">No handoffs yet.</span>}
      </Ticker>
      <Ticker title="Recent runs" count={runs.length} onOpen={() => setOpen('runs')} itemKey={ft ? ft.key : r0 ? runKey(r0) : 'none'} reduce={reduce}>
        {ft ? (
          <>
            <i style={{ background: '#FF9F43' }} />
            <span className="tx">{short(ft.text, 110)}</span>
            {ft.kind ? <StatusIcon kind={ft.kind} label="Merged" reduce={reduce} /> : <span className="fo-spin" role="img" aria-label="Running" />}
          </>
        ) : r0 ? <RunLineView r={r0} reduce={reduce} /> : <span className="tx">No finished runs yet.</span>}
      </Ticker>
      {bkLog.length > 0 && (
        <Ticker title="Blocker actions" count={bkLog.length} onOpen={() => setOpen('blockers')} itemKey={b0 ? `${b0.at}|${b0.text}` : 'none'} reduce={reduce}>
          {b0 && <BlockerLineView x={b0} />}
        </Ticker>
      )}
      <Drawer open={open} onClose={() => setOpen(null)} reduce={reduce}
        title={open === 'handoffs' ? `Handoffs (${hs.length})` : open === 'blockers' ? `Blocker actions (${bkLog.length})` : `Recent runs (${runs.length})`}>
        {open === 'blockers' && bkLog.map((x, i) => <div key={i} className="ov-dr-row" title={x.text}><BlockerLineView x={x} full /></div>)}
        {open === 'handoffs' && hs.slice(0, 200).map((x, i) => (
          <div key={i} className="ov-dr-row" title={x.text}><HandoffLineView x={x} projects={projects} full /></div>
        ))}
        {open === 'runs' && runs.slice(0, 200).map((r) => (
          <button key={runKey(r)} type="button" className="ov-dr-row ov-dr-btn" disabled={!r.file || isRemote}
            title={isRemote ? LOCAL_ONLY_NOTE : r.file ? 'Open the Round Report' : 'No report for this run'} onClick={() => r.file && void api.openReport(r.project, r.file)}>
            <RunLineView r={r} reduce={reduce} full />
          </button>
        ))}
      </Drawer>
    </div>
  );
}

function Ticker({ title, count, onOpen, itemKey, reduce, children }: { title: string; count: number; onOpen: () => void; itemKey: string; reduce: boolean; children: ReactNode }) {
  return (
    <div className="trow">
      <div className="tl">{title}<button type="button" className="ov-va ov-link" onClick={onOpen}>View all {count}</button></div>
      <div className="tk" role="button" tabIndex={0} aria-label={`${title}: open the full list`} onClick={onOpen}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}>
        <AnimatePresence initial={false}>
          <motion.div key={itemKey} className="tline"
            initial={reduce ? false : { y: '100%', opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { y: '-100%', opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.2, 0.9, 0.25, 1] }}>
            {children}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function HandoffLineView({ x, projects, full }: { x: HandoffLine; projects: string[]; full?: boolean }) {
  const p = projectIn(`${x.text} ${x.from} ${x.to}`, projects);
  const marks = useMarks();
  const status = isDone(marks, x) ? 'done' : handoffStatus(x);
  const t = String(x.summary || x.text || '').replace(/\s+/g, ' ');
  return (
    <>
      <i style={{ background: colorFor(p) }} />
      <span className="tx"><b>{x.from}</b> <span className="arrow">→</span> <b>{x.to}</b> {full ? t : short(t, 90)}</span>
      <span className="r">{full ? `${status} · ${x.date}` : status}</span>
    </>
  );
}

function BlockerLineView({ x, full }: { x: BlockerLogEntry; full?: boolean }) {
  return (
    <>
      <i style={{ background: colorFor(x.project) }} />
      <span className="tx">{full ? x.text : short(x.text, 100)}</span>
      <span className="r">{x.at}</span>
    </>
  );
}

function RunLineView({ r, reduce, full }: { r: RunRow; reduce: boolean; full?: boolean }) {
  const s = runStatus(r);
  const pct = pctText(r.pct);
  return (
    <>
      <i style={{ background: colorFor(r.project) }} />
      <span className="tx"><b>{r.version !== 'n/a' ? r.version : 'Run'}</b> {r.project}{full && r.summary && r.summary !== 'n/a' ? ' · ' + r.summary : ''}</span>
      <span className="r" title="Share of the 5-hour window used by this round (estimate)">{pct}{full ? ` · ${stampWhen(r.stamp)}` : ''}</span>
      <StatusIcon kind={s.kind} label={s.label} reduce={reduce} />
    </>
  );
}

function Drawer({ open, onClose, title, reduce, children }: { open: Which; onClose: () => void; title: string; reduce: boolean; children: ReactNode }) {
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div key="back" className="ov-dr-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.25 }} onMouseDown={(e) => { if (e.target === e.currentTarget) close.current(); }}>
          <motion.aside className="glass ov-drawer" role="dialog" aria-modal="true" aria-label={title}
            initial={reduce ? false : { x: '100%' }} animate={{ x: 0 }} exit={reduce ? { opacity: 0 } : { x: '100%' }}
            transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 36 }}>
            <div className="ov-dr-head"><h2 className="ov-h2">{title}</h2><button type="button" className="btn ov-dr-x" autoFocus onClick={() => close.current()} aria-label="Close">Close</button></div>
            <div className="ov-dr-list">{children}</div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
