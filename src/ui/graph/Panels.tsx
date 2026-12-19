// V1.3.1 (R7b): floating glass panels over the graph: "Right now" (top left) and the Focus legend (bottom left).
// Right now text comes from window.api.now(live) (src/core/now.js in the main process); it refreshes on events only.
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api } from '../api';
import { Load } from '../core';
import { springs, type ProjectColor } from '../tokens';
import type { FeedItem } from './useLive';
import type { LiveStep, VaultData } from './model';

interface NowLine { kind: string; text: string; project?: string; step?: string; round?: string; roundTitle?: string }
interface NowRes { status: NowLine[]; history: NowLine[] }
const PROGRESS: Record<string, number> = { 'pm-plan': 0.22, builder: 0.58, 'pm-review': 0.88, task: 0.5, deploy: 0.5 };

export function RightNow({ data, steps, feed, colorFor }: { data: VaultData | null; steps: LiveStep[]; feed: FeedItem[]; colorFor: (p: string) => ProjectColor }) {
  const [now, setNow] = useState<NowRes>({ status: [], history: [] });
  const [open, setOpen] = useState(false);   // V1.3.7-3: on a phone the panel is one line until tapped (desktop ignores it)
  useEffect(() => {
    if (!data) return;
    let live = true;
    const arg = steps.map((s) => ({ project: s.project, step: s.step, round: s.round, since: s.since }));
    api.now(arg.length ? arg : null).then((r) => {
      const x = r as NowRes | null;
      if (live && x && Array.isArray(x.status)) setNow({ status: x.status, history: Array.isArray(x.history) ? x.history : [] });
    }).catch(() => {});
    return () => { live = false; };
  }, [data, steps]);

  const running = data ? data.projects.filter((p) => p.running || steps.some((s) => s.project === p.name)).length : 0;
  const load = Load.loadLevel(running);
  const first = steps[0];
  const head = now.status[0];
  const runLine = now.status.find((l) => l.kind === 'run' && l.roundTitle);
  const sub = runLine ? `${runLine.round}: ${runLine.roundTitle}` : now.status[1] ? now.status[1].text : running ? '' : 'Pick a node to see its details.';
  const color = first ? colorFor(first.project) : null;
  const pct = first ? PROGRESS[first.step] ?? 0.4 : 0;
  const items = [
    ...feed.slice(0, 10).map((f) => ({ key: 'f' + f.id, text: `${f.project}: ${f.text}`, dot: colorFor(f.project).base })),
    ...now.history.slice(0, 8).map((h, i) => ({ key: 'h' + i + h.text, text: h.text, dot: 'rgba(255,255,255,.35)' })),
  ];
  return (
    <section className={`glass g-now${open ? ' open' : ''}`} data-qa="safe" aria-label="Right now" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
      <header>
        <h2>Right now</h2>
        <span className="chip g-now-chip" title={`${running} run(s) in progress`}>{load.label}</span>
      </header>
      <AnimatePresence mode="wait">
        <motion.div key={head ? head.text : 'none'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={springs.slide}>
          <div className="g-now-head">{head ? head.text : data ? 'Nothing is running.' : 'Loading the vault…'}</div>
          {sub && <div className="g-now-sub">{sub}</div>}
        </motion.div>
      </AnimatePresence>
      <div className="g-bar" aria-hidden="true">
        <i style={{ width: `${Math.round(pct * 100)}%`, background: color ? color.base : '#fff', boxShadow: `0 0 12px ${color ? color.glow : 'transparent'}` }} />
      </div>
      <ul className="g-feed">
        {items.length === 0 && <li className="g-feed-empty">No events yet.</li>}
        {items.map((it) => (
          <li key={it.key} title={it.text}><i style={{ background: it.dot }} />{it.text}</li>
        ))}
      </ul>
    </section>
  );
}

export function Legend({ projects, focus, onFocus }: { projects: { name: string; color: ProjectColor }[]; focus: string | null; onFocus: (p: string | null) => void }) {
  if (!projects.length) return null;
  return (
    <nav className="glass g-legend" aria-label="Focus on a project">
      <button type="button" data-qa="safe" className={focus === null ? 'on' : ''} onClick={() => onFocus(null)} title="Show every project">
        <i style={{ background: 'rgba(255,255,255,.7)' }} />All
      </button>
      {projects.map((p) => (
        <button key={p.name} type="button" data-qa="safe" className={focus === p.name ? 'on' : ''} title={`Focus on ${p.name} (dims the others)`}
          onClick={() => onFocus(focus === p.name ? null : p.name)}>
          <i style={{ background: p.color.base, boxShadow: `0 0 8px ${p.color.glow}` }} />{p.name}
        </button>
      ))}
    </nav>
  );
}
