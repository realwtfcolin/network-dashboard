// V1.3.13-2: run-end notice. Follows `running` in the vault data (like src/renderer/alert.js), so it also works for
// runs started elsewhere. When a run ends: a toast with the plain sentence and a pass/fail icon (informational, needs
// no approval, fades by itself), the soft finish chime and the window flash (same `alert` settings as the old UI).
// A needs-you finish is calm, never red. A failed or parked run also offers "Fix this issue" (FixIssue.tsx).
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Hand, RotateCw, X } from 'lucide-react';
import { api, type ReportItem } from '../api';
import { isVault, type VaultData } from '../graph/model';
import { onVaultChange } from '../graph/useLive';
import { originOf, type Origin } from '../components/Modal';
import { useMotionPrefs } from '../motionPrefs';
import { springs } from '../tokens';
import { beepIfOn, tabNotice } from '../remote/TabNotice';
import { FixIssue, type IssueRef } from './FixIssue';
import { finishLine, kindOf, plainSentence, type RunKind } from './report';
import { needsRestart, RESTART_TEXT } from './restartRule';
import { jumpToReport } from '../admin/jump';
import { goTo } from '../nav';
import { InSlot, useHasSlot } from './slot';
import { addNote, autoMs, goneNote, plusN, shownNotes, type Note } from './model';
import './notices.css';

interface Notice extends Note { text: string; line: string; kind: RunKind; issue: IssueRef | null; restart?: boolean; open?: { project: string; file: string } }
let seq = 0;
const STARTED = performance.timeOrigin || Date.now();   // V1.5.11-3: when this window (page) started
let restartShown = 0;                                    // dist-ui build time already shown, so the note shows once per build

// Same soft two-note chime as alert.js (lower for a real failure); one shared audio context.
let ctx: AudioContext | null = null;
function chime(ok: boolean, volume: number) {
  try {
    ctx = ctx || new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    const c = ctx, v = Math.max(0, Math.min(100, volume)) / 100;
    const tone = (f: number, start: number, dur: number) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + start;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.14 * v, 0.0002), t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
    };
    if (ok) { tone(392, 0, 0.7); tone(523.25, 0.22, 0.9); } else { tone(247, 0, 0.6); tone(185, 0.3, 0.8); }
  } catch { /* no audio available */ }
}

type PData = VaultData & { alert?: { sound?: boolean; volume?: number } };
const newest = (items: ReportItem[], project: string) => items.find((r) => r.project === project && !r.archived) || null;

export function RunNotices() {
  const { reduce } = useMotionPrefs();
  const [notes, setNotes] = useState<Notice[]>([]);
  const [issue, setIssue] = useState<IssueRef | null>(null);
  const [from, setFrom] = useState<Origin | null>(null);
  const [list, setList] = useState(false);
  const inSlot = useHasSlot();
  const wrap = useRef<HTMLDivElement>(null);
  const prev = useRef<Map<string, boolean> | null>(null);
  const before = useRef(new Map<string, string>());   // project -> newest report key when its run was seen starting

  useEffect(() => {
    let alive = true;
    const reports = async (): Promise<ReportItem[]> => {
      const r = await api.reportsAll().catch(() => null);
      return r && r.ok ? r.items : [];
    };
    const ended = async (d: PData, name: string, general: boolean, paused: boolean) => {
      const items = general ? [] : await reports();
      const rep = newest(items, name);
      if (!general && rep && before.current.get(name) === rep.key && !paused) return;   // no new report: a dry run or nothing to do
      const kind: RunKind = general ? (paused ? 'failed' : 'ok') : rep ? kindOf(rep.result) : paused ? 'failed' : 'ok';
      const fixable = !!rep && (kind === 'failed' || kind === 'needs' || rep.problem);
      const n: Notice = {
        id: ++seq, kind, line: finishLine(name, kind), text: plainSentence(name, kind, rep ? rep.plain : ''),
        issue: fixable && rep ? { project: name, file: rep.file, archived: false, kind } : null,
        open: rep ? { project: name, file: rep.file } : undefined,
      };
      if (!alive) return;
      setNotes((xs) => addNote(xs, n));
      const ms = autoMs(kind);
      if (ms) setTimeout(() => setNotes((xs) => goneNote(xs, n.id)), ms);   // needs-you and failed stay until dismissed or opened
      const a = d.alert || {};
      if (a.sound !== false) chime(kind !== 'failed', Number.isFinite(a.volume) ? (a.volume as number) : 60);
      api.flash();
      tabNotice(name, kind === 'needs'); beepIfOn();   // V1.4.3-1: web mode only
      if (needsRestart(d.uiBuiltAt, STARTED, restartShown)) {   // V1.5.11-3: calm note, stays until "Got it"
        restartShown = Number(d.uiBuiltAt);
        const r: Notice = { id: ++seq, kind: 'needs', line: RESTART_TEXT, text: RESTART_TEXT, issue: null, restart: true };
        setNotes((xs) => addNote(xs, r));
      }
    };
    const load = async () => {
      const d = await api.loadVault().catch(() => null);
      if (!alive || !isVault(d)) return;
      const now = new Map(d.projects.map((p) => [p.name, !!p.running]));
      const last = prev.current;
      prev.current = now;
      if (!last) return;
      for (const p of d.projects) {
        const was = !!last.get(p.name);
        if (!was && p.running && !p.general) { const items = await reports(); const r = newest(items, p.name); before.current.set(p.name, r ? r.key : ''); }
        if (was && !p.running) await ended(d as PData, p.name, !!p.general, !!p.paused);
      }
    };
    void load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(() => void load(), 400); });
    return () => { alive = false; clearTimeout(t); off(); };
  }, []);

  const dismiss = (id: number) => setNotes((xs) => goneNote(xs, id));
  const top = shownNotes(notes)[0], more = plusN(notes);
  useEffect(() => {
    if (!list) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setList(false); };
    const down = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setList(false); };
    window.addEventListener('keydown', key); window.addEventListener('mousedown', down);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('mousedown', down); };
  }, [list]);
  useEffect(() => { if (!notes.length) setList(false); }, [notes.length]);

  const label = (n: Notice) => (n.kind === 'failed' ? 'Failed' : n.kind === 'needs' ? 'Needs you' : 'Passed');
  const icon = (n: Notice) => (n.restart ? <RotateCw size={14} strokeWidth={2} /> : n.kind === 'failed' ? <X size={15} strokeWidth={2.4} /> : n.kind === 'needs' ? <Hand size={14} strokeWidth={2} /> : <Check size={15} strokeWidth={2.4} />);
  const acts = (n: Notice) => (
    <span className="nt-acts">
      {n.open && !n.restart && <button type="button" className="nt-link" onClick={() => { jumpToReport(n.open!.project, n.open!.file, false); goTo('Reports'); dismiss(n.id); setList(false); }}>Open</button>}
      {n.issue && <button type="button" className="nt-link" onClick={(e) => { setFrom(originOf(e.currentTarget)); setIssue(n.issue); dismiss(n.id); setList(false); }}>{n.kind === 'needs' ? 'See what is left' : 'Fix this issue'}</button>}
      {!n.gone && <button type="button" className="nt-link nt-quiet" onClick={() => dismiss(n.id)}>{n.restart ? 'Got it' : 'Dismiss'}</button>}
    </span>
  );
  const pill = (
    <div ref={wrap} className={`nt-wrap${inSlot ? '' : ' nt-fallback'}`}>
      <AnimatePresence initial={false}>
        {top && (
          <motion.div key={top.id} role={top.kind === 'failed' ? 'alert' : 'status'} className={`nt-pill nt-${top.kind}`} title={top.line}
            initial={reduce ? false : { opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -14 }} transition={springs.pop}>
            <span className="nt-ico" aria-label={label(top)}>{icon(top)}</span>
            <span className="nt-text">{top.text}</span>
            {acts(top)}
            {more > 0 && <button type="button" className="nt-more" aria-expanded={list} aria-label={`${more} more notices`} onClick={() => setList((v) => !v)}>+{more}<ChevronDown size={12} /></button>}
          </motion.div>
        )}
      </AnimatePresence>
      {!top && notes.length > 0 && <button type="button" className="nt-hist" aria-expanded={list} title="Earlier notices" onClick={() => setList((v) => !v)}>{notes.length}<ChevronDown size={12} /></button>}
      {list && (
        <div className="nt-panel glass" role="list">
          {notes.map((n) => (
            <div key={n.id} role="listitem" className={`nt-row nt-${n.kind}${n.gone ? ' nt-old' : ''}`} title={n.line}>
              <span className="nt-ico" aria-label={label(n)}>{icon(n)}</span>
              <span className="nt-text">{n.text}</span>
              {acts(n)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
  return (
    <>
      <InSlot>{notes.length > 0 ? pill : null}</InSlot>
      <FixIssue issue={issue} from={from} onClose={() => setIssue(null)} />
    </>
  );
}
