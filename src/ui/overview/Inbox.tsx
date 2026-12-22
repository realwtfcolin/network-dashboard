// V1.3.5-1/-2/-3 (R7d): the Overview inbox. Decisions are the old Owner Inbox items (src/core/ownerinbox.js) with the
// same actions and safety: Approve / Decline with an optional note (no confirm, as before), "Fix with Debugger" behind
// its confirm (Esc closes, Cancel focused, red confirm). Updates are finished-round notices: "Got it" and "Open report",
// never an approval. The list scrolls inside its box; acting slides the row away.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { api, isRemote, LOCAL_ONLY_NOTE, type HandoffLine } from '../api';
import { RoleIcon } from '../components/RoleIcon';
import { Modal, originOf, type Origin } from '../components/Modal';
import { BlockerRow } from '../blockers/BlockerRow';
import { blockerForItem, useBlockers } from '../blockers/useBlockers';
import { decisionRows, type InboxRow } from './model';
import { isDone, useMarks } from '../projects/attention';

// V1.5.19: decisions only (only things that need Colin). "Read" is kept in memory for this session (nothing is stored in the browser any more).

// V1.2.58-2 (fixui.js approvedMsg): a `to Colin` finding or note stays with Colin; a change goes to the Project Manager.
const approvedMsg = (x: HandoffLine) => (/^colin$/i.test(String(x.to).trim()) && /^(finding|note)$/i.test(String(x.type).trim())
  ? 'Approved. It stays with you and was moved to Done.' : 'Approved. The Project Manager will apply it at the start of its next run.');

interface Props {
  handoffs: HandoffLine[] | undefined; projects: string[]; reduce: boolean;
}

export function Inbox({ handoffs, projects, reduce }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [read, setRead] = useState<Set<string>>(() => new Set());
  const [gone, setGone] = useState<Set<string>>(() => new Set());   // acted on, hidden until the vault reload drops it
  const decisions = useMemo(() => decisionRows(handoffs, projects, read), [handoffs, projects, read]);
  const marks = useMarks();
  const rows = useMemo(() => decisions.filter((r) => !gone.has(r.key) && !(r.handoff && isDone(marks, r.handoff))), [decisions, gone, marks]);
  const nDec = rows.length;

  const expand = (r: InboxRow) => {
    setOpen((k) => (k === r.key ? null : r.key));
    if (r.unread) setRead((s) => new Set(s).add(r.key));
  };
  const remove = (key: string) => { setGone((s) => new Set(s).add(key)); setOpen((k) => (k === key ? null : k)); };

  return (
    <div className="glass ov-frame ov-inbox">
      <h2 className="ov-h2">
        Inbox <span className="ov-count" aria-label={`${nDec} decisions`}>{nDec}</span>
      </h2>
      <div className="ov-ilist">
        <AnimatePresence initial={false}>
          {rows.map((r) => (
            <motion.div key={r.key} layout={!reduce}
              initial={reduce ? false : { opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x: 40, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, transition: { duration: 0.35 } }}
              className={`mrow${open === r.key ? ' open' : ''}${r.unread ? ' unread' : ''}`} style={{ borderLeftColor: r.color }}>
              <Row r={r} open={open === r.key} onToggle={() => expand(r)} onGone={() => remove(r.key)} />
            </motion.div>
          ))}
        </AnimatePresence>
        {!rows.length && <div className="ov-calm">Nothing needs you right now.</div>}
      </div>
    </div>
  );
}

function Row({ r, open, onToggle, onGone }: { r: InboxRow; open: boolean; onToggle: () => void; onGone: () => void }) {
  return (
    <>
      <div className="mhead" role="button" tabIndex={0} aria-expanded={open} onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}>
        <RoleIcon className="mic" role={r.from} size={34} fallback={r.initials} title={r.from} />
        <div className="mb">
          <div className="ms"><b>{r.subject}</b><span className="mt">{r.when}</span></div>
          <div className="mp">{r.from}{r.project ? ' · ' + r.project : ''}</div>
        </div>
      </div>
      {open && <DecisionBody r={r} onGone={onGone} />}
    </>
  );
}

function DecisionBody({ r, onGone }: { r: InboxRow; onGone: () => void }) {
  const x = r.handoff!;
  // a parked or permission item is answered by the blocker buttons only, so answering it also moves its round (same as the Inbox page)
  const { rows: blockers } = useBlockers(x.text);
  const blk = blockerForItem(blockers, { project: '', handoff: x });
  const byBlocker = blk?.kind === 'parked' || blk?.kind === 'permission' || blk?.kind === 'vault-check';
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [ask, setAsk] = useState(false);
  const [from, setFrom] = useState<Origin | null>(null);   // V1.3.13-3: the confirm grows out of its button
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const act = async (fn: typeof api.approveHandoff, word: string) => {
    setBusy(true);
    const res = await fn(x, note).catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (!res || !res.ok) { setMsg({ text: (res && !res.ok && res.error) || 'Could not save.', err: true }); setBusy(false); return; }
    setMsg({ text: word, err: false });
    timer.current = setTimeout(onGone, 1200);
  };
  const debug = async () => {
    setAsk(false);
    const ref = r.report!;
    const res = (await api.debugReport(ref.project, ref.file).catch(() => null)) as { ok?: boolean; error?: string; duplicate?: boolean } | null;
    setMsg(!res || !res.ok ? { text: 'Could not queue the Debugger: ' + ((res && res.error) || 'unknown error'), err: true }
      : { text: res.duplicate ? 'The Debugger task for this report is already waiting.' : 'Queued for the Debugger (General tasks).', err: false });
  };
  return (
    <div className="mx">
      <p>{r.body}</p>
      {r.ask && <p className="ov-ask"><b>Asking you to:</b> {r.ask}</p>}
      {(r.decision || r.reason) && <p className={`ov-sugg ${r.decision === 'Approve' ? 'yes' : 'no'}`}><b>Suggested: {r.decision}.</b> {r.reason || ''}</p>}
      <div className="ov-route">From {x.from} to {x.to} · {x.type} · {x.date}</div>
      {byBlocker && <BlockerRow b={blk!} layout="wide" onDone={onGone} />}
      {!byBlocker && <textarea className="ov-note-in" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="Optional note for the Project Manager (max 200 characters)" />}
      {msg && <div className={`ov-msg${msg.err ? ' err' : ''}`} role="status">{msg.text}</div>}
      <div className="acts">
        {r.report && <button type="button" className="btn" disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : undefined} onClick={() => void api.openReport(r.report!.project, r.report!.file)}>Open report</button>}
        {r.report && <button type="button" className="btn" disabled={busy || isRemote} title={isRemote ? 'Only on the PC' : 'Queue a General task for the Debugger to fix this report (costs usage)'} onClick={(e) => { setFrom(originOf(e.currentTarget)); setAsk(true); }}>Fix with Debugger</button>}
        <span className="ov-sp" />
        {!byBlocker && <button type="button" className="btn ov-decline" disabled={busy} onClick={() => void act(api.declineHandoff, 'Declined. It was moved to Done.')}>Decline</button>}
        {!byBlocker && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void act(api.approveHandoff, approvedMsg(x))}>Approve</button>}
      </div>
      {createPortal(<Modal open={ask} onClose={() => setAsk(false)} title="Fix this report with the Debugger?" width={440} from={from}>
        <div className="g-confirm">
          <div>{r.report?.project}: {r.report?.file.replace(/\.md$/, '')}</div>
          <div className="ov-faint">Queues one General task for the Debugger (skill Fix a Report). It costs usage when it runs, and the usage rule applies: it does not start while the 5-hour usage is too high.</div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" autoFocus onClick={() => setAsk(false)}>Cancel</button>
          <button type="button" className="btn ov-red" onClick={() => void debug()}>Fix with Debugger</button>
        </div>
      </Modal>, document.body)}
    </div>
  );
}
