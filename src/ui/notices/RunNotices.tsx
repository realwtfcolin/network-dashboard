// V1.3.13-2: run-end notice. Follows `running` in the vault data (like src/renderer/alert.js), so it also works for
// runs started elsewhere. When a run ends: a toast with the plain sentence and a pass/fail icon (informational, needs
// no approval, fades by itself), the soft finish chime and the window flash (same `alert` settings as the old UI).
// A needs-you finish is calm, never red. A failed or parked run also offers "Fix this issue" (FixIssue.tsx).
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Hand, RotateCw, X } from 'lucide-react';
import { api, type ReportItem } from '../api';
import { isVault, type VaultData } from '../graph/model';
import { onVaultChange } from '../graph/useLive';
import { originOf, type Origin } from '../components/Modal';
import { useMotionPrefs } from '../motionPrefs';
import { springs } from '../tokens';
import { beepIfOn, tabNotice } from '../remote/TabNotice';
import { play } from '../sound';
import { FixIssue, type IssueRef } from './FixIssue';
import { finishLine, kindOf, plainSentence, type RunKind } from './report';
import { needsRestart, RESTART_TEXT } from './restartRule';
import { jumpToReport } from '../admin/jump';
import { goTo } from '../nav';
import { OwnerInbox } from '../core';
import { addNote, autoMs, goneNote, shownNotes, type Note } from './model';
import './notices.css';

interface Notice extends Note { text: string; line: string; kind: RunKind; issue: IssueRef | null; restart?: boolean; open?: { project: string; file: string }; inbox?: boolean }
// V1.5.34: a failed or needs-you result (or a new Inbox item) opens the Inbox; a passed one opens its summary in Admin > History.
function openNotice(n: Notice) {
  if (n.inbox || n.kind === 'failed' || n.kind === 'needs' || !n.open) { goTo('Inbox'); return; }
  jumpToReport(n.open.project, n.open.file, false); goTo('Admin');
}
const decisionKeys = (d: VaultData) => OwnerInbox.ownerItems<{ date: string; from: string; to: string; type: string; text: string; ask?: { title?: string | null } | null }>((d.handoffs || []) as never[]).items;
let seq = 0;
const STARTED = performance.timeOrigin || Date.now();   // V1.5.11-3: when this window (page) started
let restartShown = 0;                                    // dist-ui build time already shown, so the note shows once per build

// V1.5.26: the finish sound goes through the shared sound layer (sound.ts): run-end, error (or attention when the window is not focused).
const finishSound = (kind: RunKind) => play(kind === 'failed' ? (document.hasFocus() ? 'error' : 'attention') : kind === 'needs' ? 'attention' : 'run-end');

type PData = VaultData & { alert?: { sound?: boolean; volume?: number } };
const newest = (items: ReportItem[], project: string) => items.find((r) => r.project === project && !r.archived) || null;

export function RunNotices() {
  const { reduce } = useMotionPrefs();
  const [notes, setNotes] = useState<Notice[]>([]);
  // V1.5.82: a general notice fades by itself; while the mouse is on it the fade waits (urgent ones never fade: model.ts autoMs / notify.ts)
  const hovered = useRef<Set<number>>(new Set());
  const fade = (id: number, ms: number) => { const arm = (left: number) => { setTimeout(() => { if (hovered.current.has(id)) arm(1000); else setNotes((xs) => goneNote(xs, id)); }, left); }; arm(ms); };
  const [issue, setIssue] = useState<IssueRef | null>(null);
  const [from, setFrom] = useState<Origin | null>(null);
  const prev = useRef<Map<string, boolean> | null>(null);
  const before = useRef(new Map<string, string>());   // project -> newest report key when its run was seen starting
  const inboxKeys = useRef<Set<string> | null>(null);   // V1.5.34: Owner Inbox item keys already seen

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
        id: ++seq, kind, line: finishLine(name, kind),
        // V1.5.38-4: a needs-you finish names what needs him ("Needs you: run ui:build, screenshots")
        text: kind === 'needs' && rep && rep.needs ? `${name}: Needs you: ${rep.needs}.` : plainSentence(name, kind, rep ? rep.plain : ''),
        issue: fixable && rep ? { project: name, file: rep.file, archived: false, kind } : null,
        open: rep ? { project: name, file: rep.file } : undefined,
      };
      if (!alive) return;
      setNotes((xs) => addNote(xs, n));
      const ms = autoMs(kind);
      if (ms) fade(n.id, ms);   // needs-you and failed stay until dismissed or opened
      const a = d.alert || {};
      if (a.sound !== false) finishSound(kind);
      api.flash();
      tabNotice(name, kind === 'needs'); beepIfOn();   // V1.4.3-1: web mode only
      if (needsRestart(d.uiBuiltAt, STARTED, restartShown)) {   // V1.5.11-3: calm note, stays until "Got it"
        restartShown = Number(d.uiBuiltAt);
        const r: Notice = { id: ++seq, kind: 'ok', line: RESTART_TEXT, text: RESTART_TEXT, issue: null, restart: true };   // V1.5.82: general information: it fades (the top-bar "Restart to update" pill is the urgent one)
        setNotes((xs) => addNote(xs, r));
        fade(r.id, autoMs('ok'));
      }
    };
    const load = async () => {
      const d = await api.loadVault().catch(() => null);
      if (!alive || !isVault(d)) return;
      const now = new Map(d.projects.map((p) => [p.name, !!p.running]));
      const last = prev.current;
      prev.current = now;
      // V1.5.34: a new Inbox decision or blocker arrives unread and fires one top-bar notice (not on the first load).
      const dk = decisionKeys(d), keys = new Set(dk.map((i) => OwnerInbox.keyOf(i.handoff)));
      const fresh = last && inboxKeys.current ? dk.filter((i) => !inboxKeys.current!.has(OwnerInbox.keyOf(i.handoff))) : [];
      inboxKeys.current = keys;
      if (fresh.length) {
        const first = String(fresh[0].title || fresh[0].summary || '').split(/\s+/).slice(0, 10).join(' ');
        const text = fresh.length === 1 ? `New in your Inbox: ${first}` : `${fresh.length} new items in your Inbox`;
        setNotes((xs) => addNote(xs, { id: ++seq, kind: 'needs', line: text, text, issue: null, inbox: true }));
        play('attention');
      }
      if (!last) return;
      for (const p of d.projects) {
        const was = !!last.get(p.name);
        if (!was && p.running) play('run-start');
        if (!was && p.running && !p.general) { const items = await reports(); const r = newest(items, p.name); before.current.set(p.name, r ? r.key : ''); }
        if (was && !p.running) await ended(d as PData, p.name, !!p.general, !!p.paused);
      }
    };
    void load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(() => void load(), 400); }, load);
    return () => { alive = false; clearTimeout(t); off(); };
  }, []);

  const dismiss = (id: number) => setNotes((xs) => goneNote(xs, id));
  // V1.5.37: the original card stack, fixed at the bottom right (undoes the V1.5.24 top-bar pill).
  return (
    <>
      <div className="nt-stack" aria-live="polite">
        <AnimatePresence initial={false}>
          {shownNotes(notes).map((n) => (
            <motion.div key={n.id} role={n.kind === 'failed' ? 'alert' : 'status'} className={`glass nt-toast nt-${n.kind}`} title={n.line} onMouseEnter={() => hovered.current.add(n.id)} onMouseLeave={() => hovered.current.delete(n.id)}
              initial={reduce ? false : { opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x: 40 }} transition={springs.pop}>
              <span className="nt-ico" aria-label={n.kind === 'failed' ? 'Failed' : n.kind === 'needs' ? 'Needs you' : 'Passed'}>
                {n.restart ? <RotateCw size={15} strokeWidth={2} /> : n.kind === 'failed' ? <X size={16} strokeWidth={2.4} /> : n.kind === 'needs' ? <Hand size={15} strokeWidth={2} /> : <Check size={16} strokeWidth={2.4} />}
              </span>
              <div className="nt-body">
                <div>{n.text}</div>
                <div className="nt-acts">
                  {(n.open || n.inbox) && !n.restart && <button type="button" className="nt-link" onClick={() => { openNotice(n); dismiss(n.id); }}>Open</button>}
                  {n.issue && <button type="button" className="nt-link" onClick={(e) => { setFrom(originOf(e.currentTarget)); setIssue(n.issue); dismiss(n.id); }}>{n.kind === 'needs' ? 'See what is left' : 'Fix this issue'}</button>}
                  <button type="button" className="nt-link nt-quiet" onClick={() => dismiss(n.id)}>{n.restart ? 'Got it' : 'Dismiss'}</button>
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <FixIssue issue={issue} from={from} onClose={() => setIssue(null)} />
    </>
  );
}
