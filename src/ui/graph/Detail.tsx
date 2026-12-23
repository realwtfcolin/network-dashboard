// V1.3.1 (R7b): hover preview card and the click-to-expand detail panel. The panel grows out of the node it came
// from (a spring from the node's spot and size) and shrinks back into it when closed.
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { Avatars } from '../core';
import { springs, type ProjectColor } from '../tokens';
import type { HandoffLine } from '../api';
import type { InboxItem } from '../inbox/inboxModel';
import { isDone, useMarks } from '../projects/attention';
import { SplitButton } from '../fanout/SplitButton';
import { stepWord, taskNodeId, type GNode, type LiveStep, type VaultData } from './model';

/** Box of a node relative to the stage (taken when it was hovered or clicked). */
export interface Spot { x: number; y: number; w: number; h: number }

const PANEL_W = 300;

// V1.5.126: `needs` = what the Inbox lists (useNeeds); same order as the Projects card: running, paused, needs you.
function statusOf(n: GNode, steps: LiveStep[], work: ProjectColor | null, needs: InboxItem[]): string {
  // V1.5.69-3: a General-tasks-lane step belongs only to its own task node (General tasks, Vault check or Debugging tasks)
  const mine = (s: LiveStep) => (s.project === 'General tasks' ? taskNodeId(s.round, s.text) === n.id : !!n.project && s.project === n.project.name);
  const st = steps.find((s) => s.to === n.id || mine(s));
  if (st) return `${stepWord(st.step)} step${st.round ? ' · ' + st.round : ''} (${st.project})`;
  const otherLane = !!n.project?.general && (steps.some((s) => s.project === 'General tasks') || n.project.queue === 'debug' || n.project.queue === 'vault');   // a Vault check or Debugging run is theirs
  if (n.project && n.project.running && !otherLane) return 'Running a round';
  if (n.project && n.project.paused) return 'Paused';
  if (n.project && needs.some((i) => i.project === n.project!.name)) return 'Needs you';
  return work ? 'Working' : 'Idle';
}

function openHandoffs(d: VaultData | null, id: string) {
  return (d?.handoffs || []).filter((h) => h.status === 'open' && (h.from === id || h.to === id) && !/^\s*(DONE|APPROVED)\b/.test(String(h.text || '')));
}

const TIP_W = 220, TIP_H = 120;

/** V1.5.13: the hover card opens right of the node, flips to the left near the right edge and stays inside the stage. */
function tipPos(spot: Spot, stageW: number, stageH: number) {
  let left = spot.x + spot.w + 12;
  if (left + TIP_W > stageW - 8) left = spot.x - 12 - TIP_W;
  left = Math.max(8, Math.min(stageW - TIP_W - 8, left));
  const top = Math.max(8, Math.min(stageH - TIP_H - 8, spot.y - 4));
  return { left, top };
}

export function HoverCard({ needs, n, spot, steps, work, stageW = 1e5, stageH = 1e5 }: { needs: InboxItem[]; n: GNode; spot: Spot; steps: LiveStep[]; work: ProjectColor | null; stageW?: number; stageH?: number }) {
  return (
    <motion.div
      className="glass g-tip"
      style={tipPos(spot, stageW, stageH)}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 6 }}
      transition={{ duration: 0.18 }}
    >
      <b>{n.label}</b>
      {n.sub && <span className="g-tip-sub">{n.sub}</span>}
      <span>{statusOf(n, steps, work, needs)}</span>
    </motion.div>
  );
}

interface DetailProps {
  needs: InboxItem[];
  n: GNode; spot: Spot | null; stageW: number; data: VaultData | null; steps: LiveStep[]; work: ProjectColor | null;
  focus: string | null; onFocus: (p: string | null) => void; onClose: () => void;
}

export function Detail({ needs, n, spot, stageW, data, steps, work, focus, onFocus, onClose }: DetailProps) {
  const big = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = big.current;
    if (!el) return;
    try { if (Avatars) el.replaceChildren(Avatars.get(n.avatar, 50, n.neutral ? null : { color: n.color.base })); } catch { el.textContent = n.label.slice(0, 2); }
  }, [n.avatar, n.neutral, n.color.base, n.label]);
  // Start (and end) as the node: offset from the panel's centre to the node's centre, scaled to the node's size.
  const cx = stageW - 18 - PANEL_W / 2, cy = 18 + 150;
  const from = spot
    ? { opacity: 0, x: spot.x + spot.w / 2 - cx, y: spot.y + spot.h / 2 - cy, scale: Math.max(0.12, spot.w / PANEL_W), borderRadius: 160 }
    : { opacity: 0, scale: 0.9, borderRadius: 18 };
  const c = work || n.color;
  const p = n.project;
  const marks = useMarks();
  const hs = openHandoffs(data, n.id).filter((h) => !isDone(marks, h as HandoffLine));
  const level = p && data?.priorities ? data.priorities[p.name] : '';
  return (
    <motion.aside
      className="glass g-detail"
      style={{ '--c': c.base } as CSSProperties}
      initial={from}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1, borderRadius: 18 }}
      exit={from}
      transition={springs.pop}
      aria-label={`${n.label} details`}
    >
      <button type="button" className="g-x" aria-label="Close" onClick={onClose}><X size={16} /></button>
      <div ref={big} className={`g-big${n.neutral ? '' : ' proj'}`} />
      <h3>{n.label}</h3>
      {n.sub && <p className="g-role">{n.sub}</p>}
      <dl>
        <dt>Status</dt><dd>{statusOf(n, steps, work, needs)}</dd>
        {p && !p.general && <><dt>Round</dt><dd>{p.currentRound || 'none'}</dd></>}
        {p && !p.general && <><dt>Priority</dt><dd>{level ? level[0].toUpperCase() + level.slice(1) : 'Auto'}</dd></>}
        {p && p.inboxNew != null && <><dt>Pending notes</dt><dd>{p.inboxNew}</dd></>}
        <dt>Open handoffs</dt><dd>{hs.length}</dd>
      </dl>
      {hs.length > 0 && (
        <ul className="g-hlist">
          {hs.slice(0, 6).map((h, i) => <li key={i} title={h.text}>{h.from} → {h.to}: {h.type}{needs.some((i) => i.handoff === (h as HandoffLine)) ? ' (needs you)' : ''}</li>)}
        </ul>
      )}
      {p && p.general && ((p as { tasks?: { text: string; role: string }[] }).tasks || []).filter((t) => /\bSplit:/i.test(t.text)).slice(0, 3).map((t, i) => (
        <div className="g-row" key={'split-' + i} title={t.text}><SplitButton task={t.text} /></div>
      ))}
      {p && !p.general && (
        <div className="g-row">
          <button type="button" className="btn" onClick={() => onFocus(focus === p.name ? null : p.name)}>{focus === p.name ? 'Show all' : 'Focus'}</button>
        </div>
      )}
    </motion.aside>
  );
}
