// V1.3.13-2: run-end notice. Follows `running` in the vault data (like src/renderer/alert.js), so it also works for
// runs started elsewhere. When a run ends: a toast with the plain sentence and a pass/fail icon (informational, needs
// no approval, fades by itself), the soft finish chime and the window flash (same `alert` settings as the old UI).
// A needs-you finish is calm, never red. A failed or parked run also offers "Fix this issue" (FixIssue.tsx).
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Column, markCard, noticeSlot } from './column';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Hand, Inbox, RotateCw, TriangleAlert, X } from 'lucide-react';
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
import { goTo } from '../nav';
import { OwnerInbox } from '../core';
import { addNote, ageOpacity, autoMs, goneNote, shownNotes, type Note } from './model';
import './notices.css';

interface Notice extends Note { text: string; line: string; issue: IssueRef | null; restart?: boolean; open?: boolean; inbox?: boolean }
const decisionKeys = (d: VaultData) => OwnerInbox.ownerItems<{ date: string; from: string; to: string; type: string; text: string; ask?: { title?: string | null } | null }>((d.handoffs || []) as never[]).items;
let seq = 0;
const STARTED = performance.timeOrigin || Date.now();   // V1.5.11-3: when this window (page) started
let restartShown = 0;                                    // dist-ui build time already shown, so the note shows once per build

// V1.5.26: the finish sound goes through the shared sound layer (sound.ts): run-end, error (or attention when the window is not focused).
const finishSound = (kind: RunKind) => play(kind === 'failed' ? (document.hasFocus() ? 'error' : 'attention') : kind === 'needs' ? 'attention' : 'run-end');

type PData = VaultData & { alert?: { sound?: boolean; volume?: number } };
const newest = (items: ReportItem[], project: string) => items.find((r) => r.project === project && !r.archived) || null;

// V1.5.150-1: one card. With a life it fades with age and then expires; the pointer or keyboard focus on it restores full
// opacity and pauses its time. Reduced motion: no fade, it is only removed at the end. life 0 = stays until closed.
function NoticeCard({ life, reduce, onExpire, className, role, title, children }: { life: number; reduce: boolean; onExpire: () => void; className: string; role: string; title: string; children: ReactNode }) {
  const [age, setAge] = useState(0);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const held = hover || focus;
  useEffect(() => {
    if (!life || held) return;
    let last = Date.now();
    const t = setInterval(() => { const now = Date.now(), d = now - last; last = now; setAge((a) => a + d); }, 250);
    return () => clearInterval(t);
  }, [life, held]);
  const over = life > 0 && age >= life;
  useEffect(() => { if (over) onExpire(); }, [over]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div role={role} className={className} title={title} style={{ opacity: held || reduce || !life ? 1 : ageOpacity(age, life) }}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false); }}>
      {children}
    </div>
  );
}

export function RunNotices() {
  const { reduce } = useMotionPrefs();
  const [notes, setNotes] = useState<Notice[]>([]);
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
        open: !!rep,
      };
      if (!alive) return;
      setNotes((xs) => addNote(xs, n));
      markCard(name);   // V1.5.160-2: the card says it, so the views show no toast
      const a = d.alert || {};
      if (a.sound !== false) finishSound(kind);
      api.flash();
      tabNotice(name, kind === 'needs'); beepIfOn();   // V1.4.3-1: web mode only
      if (needsRestart(d.uiBuiltAt, STARTED, restartShown)) {   // V1.5.11-3: calm note, fades like other info
        restartShown = Number(d.uiBuiltAt);
        const r: Notice = { id: ++seq, kind: 'info', line: RESTART_TEXT, text: RESTART_TEXT, issue: null, restart: true };   // V1.5.82: general information: it fades (the top-bar "Restart to update" pill is the urgent one)
        setNotes((xs) => addNote(xs, r));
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
  // V1.5.37: cards at the bottom right. V1.5.160: in the one shared column (column.ts), split by whether they stay.
  return (
    <>
      {(['stay', 'temp'] as const).map((group) => createPortal(
        <AnimatePresence initial={false}>
          {shownNotes(notes).filter((n) => Column.groupOf(autoMs(n.kind)) === group).map((n) => (
            <motion.div key={n.id}
              initial={reduce ? false : { opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x: 40 }} transition={springs.pop}>
              <NoticeCard life={autoMs(n.kind)} reduce={reduce} onExpire={() => dismiss(n.id)} role={n.kind === 'failed' ? 'alert' : 'status'} className={`glass nt-toast nt-${n.kind}`} title={n.line}>
                <span className="nt-ico" role="img" aria-label={n.restart ? 'Note' : n.inbox ? 'New in your Inbox' : n.kind === 'failed' ? 'Failed' : n.kind === 'needs' ? 'Needs you' : n.kind === 'stopped' ? 'Stopped' : 'Passed'}>
                  {n.restart ? <RotateCw size={15} strokeWidth={2} /> : n.kind === 'failed' ? <TriangleAlert size={16} strokeWidth={2.2} /> : n.kind === 'needs' ? <Hand size={15} strokeWidth={2} /> : <Check size={16} strokeWidth={2.4} />}
                </span>
                <div className="nt-body">
                  <div>{n.text}</div>
                  {n.issue && <button type="button" className="nt-link" onClick={(e) => { setFrom(originOf(e.currentTarget)); setIssue(n.issue); dismiss(n.id); }}>{n.kind === 'needs' ? 'See what is left' : 'Fix this issue'}</button>}
                </div>
                <div className="nt-acts">
                  <button type="button" className="nt-btn" title="Close this notification" aria-label="Close this notification" onClick={() => dismiss(n.id)}><X size={14} aria-hidden="true" /></button>
                  {(n.open || n.inbox) && !n.restart && <button type="button" className="nt-btn" title="Open the Inbox" aria-label="Open the Inbox" onClick={() => { goTo('Inbox'); dismiss(n.id); }}><Inbox size={14} aria-hidden="true" /></button>}
                </div>
              </NoticeCard>
            </motion.div>
          ))}
        </AnimatePresence>, noticeSlot(group), group))}
      <FixIssue issue={issue} from={from} onClose={() => setIssue(null)} />
    </>
  );
}
