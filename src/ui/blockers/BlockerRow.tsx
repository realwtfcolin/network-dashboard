// V1.5.60-3: the one shared action row for a "needs Colin" blocker (mockup notes/mockup/V1.5.60-1 Blocker Actions Mockup.html).
// Line 1: kind chip, project dot, why, age. Line 2: file · round · project. Four actions: Resolve (always a confirm first),
// Send to Debugger, Dismiss (small pop-up), Details (wide pop-up). Every place uses this row; none draws its own buttons.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Bug, Check, CircleCheck, EyeOff, Hourglass, Info, Pause, ShieldAlert, Square, X, XCircle, type LucideIcon } from 'lucide-react';
import { api, armConfirmed } from '../api';
import { Modal } from '../components/Modal';
import { Button } from '../components/Button';
import { play } from '../sound';
import { projectColor } from '../tokens';
import { reloadMarks } from '../projects/attention';
import { OPEN_EVENT, reloadBlockers, type Blocker, type BlockerKind } from './useBlockers';
import './blockers.css';

const CHIP: Record<BlockerKind, { word: string; Icon: LucideIcon }> = {
  pause: { word: 'Paused', Icon: Pause }, stop: { word: 'Stopped', Icon: Square }, 'failed-build': { word: 'Build failed', Icon: XCircle },
  parked: { word: 'Parked', Icon: Hourglass }, permission: { word: 'Permission', Icon: ShieldAlert },
  'vault-check': { word: 'Vault check', Icon: XCircle },
};
const NO_RESOLVE = 'Nothing to remove here: send it to the Debugger or open Details';
import { InstallButton } from './InstallButton';
const isRequeue = (b: { resolve?: { action?: string } | null }) => !!b.resolve && b.resolve.action === 'requeue';   // V1.5.71: Resolve on a parked item
const RUNNING = 'The round is still running; wait for it to end';

/** "2h", "Yesterday", "Dec 18" from "2026-12-20 12:00" or "2026-12-20". */
export function ageOf(since: string, now = Date.now()): string {
  const t = Date.parse(String(since || '').trim().replace(' ', 'T'));
  if (isNaN(t)) return '';
  const h = Math.floor((now - t) / 3600000);
  if (h < 1) return 'now';
  if (h < 24) return `${h}h`;
  if (h < 48) return 'Yesterday';
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

type Res = { ok?: boolean; error?: string; gone?: boolean } | null;
interface RunView { status: 'running' | 'done' | 'failed'; lines: string[]; command?: string }
type RunRes = { ok?: boolean; error?: string; status?: string; lines?: string[]; command?: string } | null;
const asRun = (r: RunRes): RunView | null => (r && r.ok && (r.status === 'running' || r.status === 'done' || r.status === 'failed') ? { status: r.status, lines: r.lines || [], command: r.command } : null);
interface Props { b: Blocker; layout?: 'wide' | 'stack'; running?: boolean; compact?: boolean; slim?: boolean; onDone?: () => void }

export function BlockerRow({ b, layout, running, compact, slim: slimProp, onDone }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [auto, setAuto] = useState<'wide' | 'stack'>('wide');
  const [pop, setPop] = useState<'' | 'resolve' | 'dismiss' | 'details' | 'perm' | 'done' | 'remove'>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [done, setDone] = useState('');
  const [err, setErr] = useState('');
  const [run, setRun] = useState<RunView | null>(null);   // V1.5.76: the one safe command Allow ran (running / done / failed + last lines)
  const lay = layout || auto;
  useEffect(() => {   // wide at a container width of 520px or more, else the 2x2 stack
    if (layout || !box.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setAuto(e.contentRect.width >= 520 ? 'wide' : 'stack'));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [layout]);
  useEffect(() => {   // the run dock's "Go to item"
    const on = (e: Event) => { if ((e as CustomEvent).detail === b.id && box.current) { box.current.scrollIntoView({ block: 'center' }); setPop('details'); } };
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, [b.id]);
  useEffect(() => {
    if (!done || run?.status === 'running') return;   // V1.5.76: stay until the command has ended, then a little longer so the output can be read
    const t = setTimeout(() => { void reloadBlockers(); void reloadMarks(); onDone?.(); }, run ? 15000 : 4000);   // V1.5.67: main wrote the handled mark; pick it up
    return () => clearTimeout(t);
  }, [done, run?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {   // V1.5.76: poll the run until it ends
    if (run?.status !== 'running') return;
    const t = setInterval(() => { void api.safecmdStatus(b.id).then((r) => { const v = asRun(r as RunRes); if (v) setRun(v); }, () => undefined); }, 1000);
    return () => clearInterval(t);
  }, [run?.status, b.id]);

  const fileKind = b.kind === 'pause' || b.kind === 'stop';
  const parkedItem = b.kind === 'parked' && !!b.round && !!b.project;   // Retry, Mark done or Remove: a parked item is never just hidden
  const perm = b.kind === 'permission';   // V1.5.73: Resolve = Allow (that one exact entry), Dismiss = Decline (remembered)
  const resolveOff = perm && !b.allow ? (b.allowWhy || 'This one is a question for Colin in chat') : isRequeue(b) && b.resolve?.disabledWhy ? b.resolve.disabledWhy : !b.resolve && !perm ? NO_RESOLVE : fileKind && running ? RUNNING : '';   // V1.5.77: Re-queue is off, with the reason, when nothing changed since the last re-queue
  const ents = b.allow ? (b.allow.entries && b.allow.entries.length ? b.allow.entries : [b.allow.entry]) : [];
  const safeOk = perm && !!b.safe?.ok, safeCmds = b.safe?.commands || [];   // V1.5.76: Allow also runs these (five exact shapes only)
  const NOT_ALLOWED = 'Not an allowed command';
  const runNote = !ents.length ? '' : safeOk ? 'Allow also runs it once, now.' : `${NOT_ALLOWED}: Allow only adds it, nothing runs.`;
  const finish = (r: Res, ok: () => void) => {
    setBusy(false);
    if (r && r.ok && r.gone) { setErr(''); setPop(''); void reloadBlockers(); void reloadMarks(); onDone?.(); return false; }   // V1.5.78: already handled: just drop it, no error
    if (!r || !r.ok) { setErr(`${(r && r.error) || 'No answer.'} Nothing changed.`); play('error'); return false; }
    setErr(''); play('success'); ok(); return true;
  };
  const resolve = async () => {
    setBusy(true); armConfirmed();
    const r = (await api.blockersResolve(b.id, true).catch((e: Error) => ({ ok: false, error: e.message }))) as Res;
    setPop('');
    finish(r, () => {
      setDone(perm ? `Allowed ${ents.join(', ')}${b.round ? `; ${b.round} can run again` : ''}` : isRequeue(b) ? `${b.round || 'The round'} is back in the queue` : `Resolved: ${b.resolve?.file || b.file} deleted`);
      if (perm && safeOk) void startRun();
    });
  };
  const startRun = async () => {   // V1.5.76: only after Allow worked; main runs the exact entries it just added, once
    setRun({ status: 'running', lines: [], command: safeCmds.join(' then ') });
    const r = (await api.safecmdRun(b.id).catch((e: Error) => ({ ok: false, error: e.message }))) as RunRes;
    setRun(asRun(r) || { status: 'failed', lines: [(r && r.error) || 'No answer.'], command: safeCmds.join(' then ') });
  };
  const debug = async () => {
    setBusy(true);
    const r = (await api.blockersDebug(b.id).catch((e: Error) => ({ ok: false, error: e.message }))) as Res;
    finish(r, () => { setSent(true); setTimeout(() => { void reloadBlockers(); void reloadMarks(); onDone?.(); }, 1200); });   // V1.5.78: "Sent" shows a moment, then the item leaves the list
  };
  const dismiss = async () => {
    setBusy(true);
    const r = (await api.blockersDismiss(b.id, note.trim()).catch((e: Error) => ({ ok: false, error: e.message }))) as Res;
    setPop('');
    if (finish(r, () => undefined)) { void reloadBlockers(); void reloadMarks(); onDone?.(); }
  };
  const close = async (how: 'done' | 'remove') => {
    setBusy(true); armConfirmed();
    const r = (await api.blockersClose(b.id, how, true).catch((e: Error) => ({ ok: false, error: e.message }))) as Res;
    setPop('');
    finish(r, () => setDone(how === 'done' ? `${b.round}: parked items marked done` : `${b.round}: parked items removed from the queue`));
  };
  const copyFix = () => { void navigator.clipboard.writeText(b.fix).then(() => play('success'), () => setErr('Could not copy. Nothing changed.')); };

  const { word, Icon } = CHIP[b.kind] || CHIP.parked;
  const dot = { background: b.project ? projectColor(b.project).base : 'var(--muted)' } as CSSProperties;
  const age = ageOf(b.since);
  if (done) return (
    <div role="status">
      <div className="bk-done"><Check size={14} aria-hidden="true" />{done}</div>
      {run && <>
        <div className={run.status === 'failed' ? 'bk-errline' : 'bk-faint'}>{run.status === 'running' ? 'Running' : run.status === 'done' ? 'Done' : 'Failed'}: <code>{run.command}</code></div>
        {run.lines.length > 0 && <pre className="bk-pre">{run.lines.slice(-8).join('\n')}</pre>}
      </>}
    </div>
  );

  const actions = (inPop: boolean) => {
    const wide = inPop || lay === 'wide';
    return (
      <div className={`bk-acts${wide ? '' : ' stack'}`}>
        {b.round && (b.installs || []).map((c) => <InstallButton key={c.command} project={b.project} round={b.round} cmd={c} className="btn btn-primary bk-btn" onDone={() => { void reloadBlockers(); void reloadMarks(); onDone?.(); }} />)}
        {!(perm && !b.allow) && b.kind !== 'vault-check' && !(b.spent && !b.resolve && !perm) && <Button variant="primary" className="bk-btn" disabled={busy || !!resolveOff} title={resolveOff || (perm ? `Allow: adds only ${ents.join(' and ')}, then the round can run again` : b.resolve?.text)}
          onClick={() => { setErr(''); setPop('resolve'); }}><CircleCheck size={14} aria-hidden="true" />{perm ? <>Allow</> : isRequeue(b) ? <>Retry</> : <>Resolve</>}</Button>}
        {parkedItem ? <>
          <Button className="bk-btn" disabled={busy} title="It is finished: mark its parked items done; nothing runs" onClick={() => { setErr(''); setPop('done'); }}><Check size={14} aria-hidden="true" />Mark done</Button>
          <Button className="bk-btn" disabled={busy} title="Not wanted: take its parked items out of the queue; nothing is deleted" onClick={() => { setErr(''); setPop('remove'); }}><X size={14} aria-hidden="true" />Remove</Button>
        </> : <>
        {b.spent ? null : sent
          ? <Button className="bk-btn bk-sent" disabled title="Open in the Debugging tasks card"><Check size={14} aria-hidden="true" />Sent</Button>
          : <Button className="bk-btn" disabled={busy} title="Send to Debugger: one Debugger task for this item (never a second); deletes nothing" onClick={() => void debug()}>
              <Bug size={14} aria-hidden="true" />{wide ? 'Send to Debugger' : 'To Debugger'}</Button>}
        <Button className="bk-btn" disabled={busy} title={perm ? 'Decline: this entry is not added and is not asked about again unless you raise it' : 'Dismiss: it stops showing here; nothing is deleted or approved'} onClick={() => { setNote(''); setPop('dismiss'); }}><EyeOff size={14} aria-hidden="true" />{perm ? <>Decline</> : <>Dismiss</>}</Button>
        </>}
        {!inPop && <Button className="bk-btn" title="Details: the full reason" onClick={() => setPop('details')}><Info size={14} aria-hidden="true" />Details</Button>}
      </div>
    );
  };

  const slim = !!slimProp && perm;   // V1.5.75-2: a permission item on a project card is one slim strip; Open shows the pop-up
  const sections: [string, string][] = [['What is happening', b.summary || `${b.round || 'A round'} was stopped because a command may not run.`],
    ...(ents.length ? [['What Allow changes', `Adds only ${ents.join(' and ')} to the Builder's allowed commands. ${safeOk ? 'Allow also runs it once, now (' + safeCmds.join(' then ') + ').' : 'Nothing runs now (' + NOT_ALLOWED + ').'}`] as [string, string]] : []),
    ['Risk', b.risk || 'Unknown: ask in chat before allowing anything.'], ['Why it was denied', b.reasonText || b.why], ['Safer option', b.safer || b.fix]];
  const permPop = (
    <Modal open={pop === 'perm'} onClose={() => setPop('')} title="This permission needs you" width={560}>
      <p className="bk-p"><b>{b.summary || b.why}</b></p>
      {sections.map(([h, t]) => <div key={h}><h3 className="bk-h3">{h}</h3><p className="bk-p">{t}</p></div>)}
      {b.entry && <><h3 className="bk-h3">Command</h3><pre className="bk-pre">{ents.join('\n') || b.entry}</pre><p className="bk-p bk-faint">{!ents.length ? b.allowWhy : safeOk ? 'Allow also runs it once, now.' : NOT_ALLOWED}</p></>}
      {err && <div className="bk-errline" role="alert">{err}</div>}
      <div className="bk-foot">
        {!!b.allow && <button type="button" className="bk-ico bk-ico-ok" aria-label="Allow" title={resolveOff || 'Allow'} disabled={busy || !!resolveOff} onClick={() => { setErr(''); setPop('resolve'); }}><Check size={16} aria-hidden="true" /></button>}
        <button type="button" className="bk-ico bk-ico-no" aria-label="Deny" title="Deny" disabled={busy} onClick={() => { setNote(''); setPop('dismiss'); }}><X size={16} aria-hidden="true" /></button>
        {!b.spent && <Button className="bk-btn" disabled={busy || sent} onClick={() => void debug()}><Bug size={14} aria-hidden="true" />{sent ? 'Sent' : 'Debugger'}</Button>}
      </div>
    </Modal>
  );
  if (slim) return (
    <div ref={box} className="bk-strip" data-blocker-id={b.id} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <ShieldAlert size={14} aria-hidden="true" /><span className="bk-strip-t">This permission needs you</span>
      <Button className="bk-btn" onClick={() => setPop('perm')}>Open</Button>
      {permPop}
      <Modal open={pop === 'resolve'} onClose={() => setPop('perm')} title="Allow this command?" width={460}>
        <pre className="bk-pre">{ents.join('\n')}</pre>
        <p className="bk-p">Allow adds <b>only {ents.length === 1 ? 'this one exact command' : `these ${ents.length} exact commands`}</b> to the commands the Builder may run. {runNote}</p>
        <div className="bk-foot"><Button onClick={() => setPop('perm')}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => void resolve()}>Allow</Button></div>
      </Modal>
      <Modal open={pop === 'dismiss'} onClose={() => setPop('perm')} title="Decline this permission?" width={420}>
        <p className="bk-p">{b.entry || 'The entry'} is not added and is not asked about again unless you raise it.</p>
        <textarea className="bk-note" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note (max 200 characters)" />
        <div className="bk-foot"><Button onClick={() => setPop('perm')}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => void dismiss()}>Deny</Button></div>
      </Modal>
    </div>
  );

  return (
    <div ref={box} className={`bk ${b.kind === 'failed-build' ? 'bk-err' : 'bk-amber'} ${lay}`} data-blocker-id={b.id} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="bk-l1">
        <span className="bk-chip"><Icon size={13} aria-hidden="true" />{word}</span>
        <i className="bk-dot" style={dot} aria-hidden="true" />
        <span className="bk-why" title={b.reasonText}>{b.why}</span>
        {age && <span className="bk-age">{age}</span>}
      </div>
      {!compact && <div className="bk-l2">{[b.file && <code key="f">{b.file}</code>, b.round, b.project].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ' · '}{x}</span>)}</div>}
      {perm && !b.allow && b.allowWhy && <div className="bk-l2 bk-faint">{b.allowWhy}</div>}
      {perm && ents.length > 0 && <div className="bk-l2"><code>{(safeCmds.length ? safeCmds : ents).join(' · ')}</code> · <span className={safeOk ? '' : 'bk-faint'}>{safeOk ? 'Allow also runs it' : NOT_ALLOWED}</span></div>}
      {actions(false)}
      {b.needsInstall && !b.spent && !(b.installs || []).length && <div className="bk-faint">Something needs installing but no command is named: Send to Debugger, and an Install button appears.</div>}
      {err && <div className="bk-errline" role="alert">{err}</div>}

      <Modal open={pop === 'resolve'} onClose={() => setPop('')} title={b.kind === 'permission' ? (b.allow ? 'Allow this command?' : 'A permission is needed') : isRequeue(b) ? `Re-queue ${b.round} of ${b.project}` : `Resolve: ${word.toLowerCase()} ${b.project}`} width={460}>
        {b.kind === 'permission' && b.allow ? <>
          <p className="bk-p">A run was stopped because it may not run:</p>
          <pre className="bk-pre">{ents.join('\n')}</pre>
          <p className="bk-p">Allow adds <b>only {ents.length === 1 ? 'this one exact command' : `these ${ents.length} exact commands`}</b>{b.project ? <> (for <b>{b.project}</b> only)</> : null} to the commands the Builder may run (<code>Claude/Automation/allowed-tools.json</code>), logs it in <code>Claude/Permissions.md</code>{b.round ? <>, and puts <b>{b.round}</b> back in the queue</> : null}. Nothing is deleted. {runNote}</p>
          <div className="bk-foot"><Button onClick={() => setPop('')}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={() => void resolve()}>{ents.length === 1 ? `Allow ${ents[0]}` : `Allow ${ents.length} commands`}</Button></div>
        </> : b.kind === 'permission' ? <>
          {b.allowWhy && <p className="bk-p">{b.allowWhy}</p>}
          <p className="bk-p">{b.fix}</p>
          <p className="bk-p bk-faint">The dashboard never changes a permission or tool list itself.</p>
          <div className="bk-foot"><Button onClick={() => setPop('')}>Close</Button><Button variant="primary" onClick={copyFix}>Copy the setting</Button></div>
        </> : isRequeue(b) ? <>
          <p className="bk-p">It was parked because:</p>
          <pre className="bk-pre">{b.reasonText}</pre>
          <p className="bk-p">Re-queue puts <b>{b.round}</b> back in the queue of <b>{b.project}</b> (at the bottom of the active list, under the next free version if later rounds have passed it). <b>Nothing runs and nothing is deleted</b>; start it from the run bar. Only do this once the reason above is gone.</p>
          <div className="bk-foot"><Button onClick={() => setPop('')}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={() => void resolve()}>Re-queue {b.round}</Button></div>
        </> : <>
          <p className="bk-p">The file says:</p>
          <pre className="bk-pre">{b.reasonText}</pre>
          <p className="bk-p">This unblocks <b>{b.project}</b>{b.round ? ` (${b.round})` : ''}. Only <code>Claude/Automation/{b.resolve?.file}</code> is deleted.</p>
          <div className="bk-foot"><Button onClick={() => setPop('')}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={() => void resolve()}>Delete {b.resolve?.file}</Button></div>
        </>}
      </Modal>
      <Modal open={pop === 'done' || pop === 'remove'} onClose={() => setPop('')} title={pop === 'remove' ? `Remove ${b.round}'s parked items?` : `Mark ${b.round}'s parked items done?`} width={420}>
        <p className="bk-p">{pop === 'remove' ? 'They are marked Removed in TWEAKS.md and leave the queue.' : 'They are marked Done in TWEAKS.md and leave the queue.'} Nothing runs and nothing is deleted.</p>
        <div className="bk-foot"><Button onClick={() => setPop('')}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => void close(pop === 'remove' ? 'remove' : 'done')}>{pop === 'remove' ? 'Remove' : 'Mark done'}</Button></div>
      </Modal>
      <Modal open={pop === 'dismiss'} onClose={() => setPop('')} title={perm ? 'Decline this permission?' : 'Dismiss this item?'} width={420}>
        <p className="bk-p">{perm ? `${b.entry || 'The entry'} is not added. It is logged in Permissions.md and not asked about again unless you raise it.` : 'It stops showing here and is logged in Activity. Nothing is deleted and nothing is approved.'}</p>
        <textarea className="bk-note" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note (max 200 characters)" />
        <div className="bk-foot"><Button onClick={() => setPop('')}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => void dismiss()}>{perm ? <>Decline</> : <>Dismiss</>}</Button></div>
      </Modal>
      <Modal open={pop === 'details'} onClose={() => setPop('')} title={b.why} width={620}>
        <div className="bk-l1"><span className="bk-chip"><Icon size={13} aria-hidden="true" />{word}</span><span className="bk-faint">{[b.project, b.round, b.since].filter(Boolean).join(' · ')}</span></div>
        <h3 className="bk-h3">Reason</h3>
        <pre className="bk-pre">{b.reasonText}</pre>
        {b.fix && <><h3 className="bk-h3">What fixes it</h3><p className="bk-p">{b.fix}</p></>}
        {b.kind === 'failed-build' && b.file && <button type="button" className="bk-link" onClick={() => void api.openReport(b.project, b.file)}>Open the raw report</button>}
        <div className="bk-foot">{actions(true)}<Button onClick={() => setPop('')}>Close</Button></div>
        {err && <div className="bk-errline" role="alert">{err}</div>}
      </Modal>
    </div>
  );
}
