// V1.5.57-4: the Graph status box (replaces the Right now panel): round + state badge, Step N of M with a segmented bar
// (V1.5.35 stage model), Now (item, role in its node colour, skill), Next, Needs you, and a muted time/model/effort row.
// Idle: the next queued round and a Run button that follows runRule() and runs through the run dock's own path.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useRunColor } from '../projects/runColor';
import { useRunState } from '../projects/runState';
import { CircleCheck, Hand, Loader, Moon, Pause, XCircle, type LucideIcon } from 'lucide-react';
import { api } from '../api';
import { Bolts } from '../components/Bolts';
import { HoldRun } from '../components/HoldRun';
import { RunRing } from '../projects/RunRing';
import { queuedCount, runRule } from '../components/runRule';
import { isFanoutProject } from '../fanout/look';
import { goTo } from '../nav';
import type { InboxItem } from '../inbox/inboxModel';
import { useMarks } from '../projects/attention';
import { clock, useActivity } from '../runprogress';
import { useSelection } from '../selection';
import type { ProjectColor } from '../tokens';
import type { FeedItem } from './useLive';
import type { GNode, LiveStep, VaultData } from './model';
import { barLabel, newestStep, roleColor, statusOf, type BoxState } from './statusModel';

const BADGE: Record<BoxState, { word: string; Icon: LucideIcon }> = {
  idle: { word: 'Idle', Icon: Moon }, running: { word: 'Running', Icon: Loader }, waiting: { word: 'Waiting on Colin', Icon: Hand },
  failed: { word: 'Failed', Icon: XCircle }, done: { word: 'Done', Icon: CircleCheck },
  paused: { word: 'Paused', Icon: Pause },
};
const SEG_WORD = { done: 'done', current: 'current', wait: 'waiting on Colin', failed: 'failed', next: 'next', later: 'later' } as const;

interface Props { needs: InboxItem[]; data: VaultData | null; steps: LiveStep[]; feed: FeedItem[]; nodes: GNode[]; colorFor: (p: string) => ProjectColor; reduce: boolean }

export function StatusBox({ needs, data, steps, feed, nodes, colorFor, reduce }: Props) {
  const act = useActivity();
  const { setSelected } = useSelection();
  const [open, setOpen] = useState(false);   // phone: one line until tapped (V1.3.7-3); also wraps the round title
  const step = useMemo(() => newestStep(steps.filter((s) => !isFanoutProject(s.project))), [steps]);
  // The stage model of the run; kept after the run ends so Done and Failed still show their steps.
  const last = useRef(new Map<string, NonNullable<ReturnType<typeof act.progress.get>>>());
  for (const [k, v] of act.progress) if (!v.approx) last.current.set(k, v);
  const lastFeed = feed[0]?.project || '';
  const rs = useRunState(data);   // V1.5.138-1
  const first = rs.running[0] || '';
  const name = step?.project || first || act.running[0] || lastFeed;
  const prog = (name && (act.progress.get(name) || last.current.get(name))) || null;
  const marks = useMarks();
  const clearedAt = useMemo(() => Math.max(0, ...[...marks.values()].filter((m) => name && m.key.startsWith(`${name}|`)).map((m) => m.at)), [marks, name]);
  const b = useMemo(() => statusOf({ data, step, prog, feed, needs, clearedAt, running: first }), [data, step, prog, feed, needs, clearedAt, first]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {   // the running clock only (display), no data polling
    if (b.state !== 'running' && b.state !== 'waiting') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [b.state]);
  // Idle: how many rounds are queued for the next project decides the hold-for-auto rule (same queue:list as the dock).
  const [qn, setQn] = useState<number | null>(null);
  useEffect(() => {
    if (b.state !== 'idle' || !b.idleProject) { setQn(null); return; }
    let live = true;
    void Promise.resolve(api.queueList(true)).then((r) => {
      const it = r && r.ok ? r.items[b.idleProject] : null;
      if (live) setQn(it ? queuedCount(it.rows, it.current) : null);
    }).catch(() => { if (live) setQn(null); });
    return () => { live = false; };
  }, [b.state, b.idleProject, data]);
  const rule = runRule(qn, false);
  const dockRun = (auto: boolean) => {
    setSelected(b.idleProject);
    setTimeout(() => window.dispatchEvent(new CustomEvent('nd:dock-run', { detail: { project: b.idleProject, auto } })), 60);
  };

  // V1.5.120: the running border of the Projects cards (RunRing), also while a live run waits on Colin.
  const running = b.state === 'running' || rs.has(b.project);
  const auto = rs.auto(b.project);
  const runColor = useRunColor(data).color.base;   // V1.5.137-2
  const { word, Icon } = BADGE[b.state];
  const proj = b.project ? colorFor(b.project).base : 'var(--p-cyan)';
  const rc = b.now ? roleColor(nodes, b.now.role, proj) : proj;
  const full = `${b.round}${b.title ? ': ' + b.title : ''}`;
  const many = b.total > 40;
  return (
    <section className={`glass g-now sb sb-${b.state}${open ? ' open' : ''}${running ? ' is-running' : ''}${reduce ? ' still' : ''}${running && auto ? ' sb-auto' : ''}`} style={{ '--rc': runColor, '--pc': proj } as CSSProperties} data-qa="safe" aria-label="Status" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
      <div className="sb-body">
      <div className="sb-hdr">
        {b.state === 'idle' || !(b.round || b.project)
          ? <div className="sb-round sb-idle-main">No round running</div>
          : <div className="sb-round" title={full} aria-label={full}><span className="sb-id">{b.round || b.project}</span></div>}
        <span className={`sb-badge b-${b.state}`}><Icon size={12} aria-hidden="true" className={b.state === 'running' && !reduce ? 'sb-spin' : ''} />{word}</span>
      </div>
      {b.state !== 'idle' && b.title && <div className="sb-title" title={full}>{b.title}</div>}
      {b.state === 'idle' ? (
        <div>
          <div className="sb-lbl">Next queued</div>
          {b.idleNext ? (
            <div className="sb-runrow">
              <span className="sb-q" title={b.idleNext}>{b.idleNext}</span>
              <span onClick={(e) => e.stopPropagation()}>
                <HoldRun className="sb-run" disabled={!b.idleProject} auto={false} reduce={reduce} holdAuto={rule.many} title={rule.title} ariaLabel={rule.aria}
                  onRun={() => dockRun(false)} onAutoOn={() => dockRun(true)} onAutoOff={() => {}}>
                  Run round{rule.many && <small className="hr-hint"> (hold for auto)</small>}
                </HoldRun>
              </span>
            </div>
          ) : <div className="sb-q">Nothing queued</div>}
        </div>
      ) : (
        <>
          <div>
            <div className="sb-lbl">Progress</div>
            {b.total ? (
              <div className="sb-prog">
                <span className="sb-stp">Step {b.step} of {b.total}</span>
                {many
                  ? <div className="sb-thin" role="img" aria-label={barLabel(b)}><i style={{ width: `${Math.round((b.step / b.total) * 100)}%` }} /></div>
                  : <div className="sb-seg" role="img" aria-label={barLabel(b)}>{b.segs.map((s, i) => <i key={i} className={`k-${s.kind}`} title={`${s.label}: ${SEG_WORD[s.kind]}`} />)}</div>}
              </div>
            ) : <div className="sb-muted">No steps yet</div>}
          </div>
          {b.now && (
            <div>
              <div className="sb-lbl">Now</div>
              <div className="sb-line" title={b.now.text}>{b.now.text}</div>
              {(b.now.role || b.now.skill) && (
                <div className="sb-who">
                  {b.now.role && <><span className="sb-dot" style={{ background: rc }} /><span className="sb-role" style={{ color: rc }}>{b.now.role}</span></>}
                  {b.now.skill && <span className="sb-sk">· Skill: {b.now.skill}</span>}
                </div>
              )}
            </div>
          )}
          {b.state === 'done' && <div><div className="sb-lbl">Result</div><div className="sb-line">{b.total} of {b.total} steps done</div></div>}
          {b.next && <div><div className="sb-lbl">Next</div><div className="sb-line sb-muted" title={b.next}>{b.next}</div></div>}
          {b.state === 'paused' && <div className="sb-muted">Resume it from the run bar.</div>}
          {b.needsYou && (
            <div className={`sb-ny${b.state === 'failed' ? ' err' : ''}`}>
              <div className="sb-nytxt"><b>{b.state === 'failed' ? 'Failed' : 'Needs you'}</b><span title={b.needsYou}>{b.needsYou}</span></div>
              <button type="button" className="sb-btn" onClick={(e) => { e.stopPropagation(); goTo('Inbox'); }}>{b.state === 'failed' ? 'Open report' : 'Open'}</button>
            </div>
          )}
          {b.since > 0 && (
            <div className="sb-meta">
              <span>⏱ {clock(Math.max(0, now - b.since))}{b.state === 'done' ? ' total' : ''}</span>
              {b.model && <span className="sb-model">{b.model}</span>}
              {b.effort && <Bolts level={b.effort} />}
            </div>
          )}
        </>
      )}
      </div>
      <RunRing on={running} auto={auto} />
    </section>
  );
}
