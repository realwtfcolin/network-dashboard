// V1.3.8: the Projects view (mockup notes/mockup/R7 Mockup.html, Projects tab). One glass card per project in its fixed
// color; clicking a card makes it the run dock's target (shared with the Graph). The cards scroll inside; the dock
// stays on screen. Live by events only (vault:changed, run:line, run:exit), like the Graph.
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useMotionPrefs } from '../motionPrefs';
import { Toast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { Button } from '../components/Button';
import { RunDock, useConfirm } from '../components/RunDock';
import { WorkerList } from '../fanout/WorkerList';
import { SplitButton } from '../fanout/SplitButton';
import { NEUTRAL_COLOR, projectColor } from '../tokens';
import { useGate, useLive } from '../graph/useLive';
import { useUsage } from '../usage/hooks';
import { StatusIcon } from '../overview/StatusIcon';
import { useSelection } from '../selection';
import { initials } from '../overview/model';
import { GitRow, type GitLimits } from '../projects/GitRow';
import { QueueList, useQueues } from '../projects/QueueList';
import { nextColor, pct, reportOf, roundLine, statusOf, usageByProject, versionOf, type PProject } from '../projects/model';
import '../graph/graph.css';
import '../overview/overview.css';
import '../projects/projects.css';

/** A collapsible section (Projects, Tasks). Open or shut is remembered. */
function Section({ id, title, count, reduce, children }: { id: string; title: string; count: number; reduce: boolean; children: ReactNode }) {
  const key = 'nd-pj-open-' + id;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) !== '0'; } catch { return true; } });
  const flip = () => { const v = !open; setOpen(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* not remembered */ } };
  return (
    <section className={`pj-sec${open ? '' : ' shut'}${reduce ? ' instant' : ''}`} aria-label={title}>
      <button type="button" className="pj-sec-hd" aria-expanded={open} aria-controls={'pj-sec-' + id} onClick={flip}>
        <ChevronDown size={16} strokeWidth={1.8} />{title}<span className="pj-sec-n">{count}</span>
      </button>
      <div className="pj-sec-body" id={'pj-sec-' + id} inert={open ? undefined : true}><div className="pj-sec-in">{children}</div></div>
    </section>
  );
}

export function Projects() {
  const { reduce: flag } = useMotionPrefs();
  const osReduce = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const reduce = flag || osReduce;
  const [toast, setToast] = useState<string | null>(null);
  const live = useLive({
    onExit: (r) => {
      const name = String(r.project || 'Run');
      setToast(r.error ? `${name}: failed to run` : r.code === 0 ? `${name}: finished OK` : r.code === 4 || r.stopped ? `${name}: stopped` : `${name}: ended (exit ${String(r.code)})`);
    },
  });
  const gate = useGate();
  const { res } = useUsage();
  const { data } = live;
  const { selected, setSelected } = useSelection();
  const { queues, reload: reloadQueues } = useQueues();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');

  const runningName = data ? data.projects.find((p) => p.running)?.name || null : null;
  const usage = useMemo(() => usageByProject(res, Date.now(), runningName), [res, runningName]);
  const list = (data ? data.projects : []) as PProject[];
  const projectCards = list.filter((p) => !p.general), taskCards = list.filter((p) => p.general);
  const limits = (data?.config as { GIT_LIMITS?: GitLimits } | undefined)?.GIT_LIMITS || { aheadRed: 5, changedRed: 15 };
  const { confirm, el: confirmEl } = useConfirm();
  const target = list.find((p) => p.name === selected);
  const color = (p: PProject) => (p.general ? NEUTRAL_COLOR : projectColor(p.name));
  const fresh = nextColor();

  const renderCard = (p: PProject, i: number) => {
    const c = color(p), st = statusOf(p, live.mine.has(p.name)), rep = reportOf(p), u = usage.get(p.name), ver = versionOf(p);
    const why = String(p.pauseText || '').trim().split('\n')[0];
    const style = { '--c': c.base, '--g': c.glow, '--t': c.tint, animationDelay: reduce ? '0ms' : `${i * 90}ms` } as CSSProperties;
    const on = selected === p.name;
    return (
      <div key={p.name} className={`glass pcard${on ? ' sel' : ''}${reduce ? ' still' : ''}`} style={style} role="button" tabIndex={0} aria-pressed={on}
        title={`Pick ${p.name} as the run dock's target`}
        onClick={() => setSelected(p.name)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(p.name); } }}>
        {ver && <span className="pcard-ver">{ver}</span>}
        <div className="pcard-hd">
          <div className="pcard-ic">{initials(p.name)}</div>
          <div className="min-w-0">
            <h3>{p.name}</h3>
            <div className={`pcard-st st-${st.replace(' ', '-').toLowerCase()}`} title={st === 'Paused' && why ? `Paused: ${why}` : st}>{st}{st === 'Paused' && why ? `: ${why}` : ''}</div>
          </div>
        </div>
        <dl>
          <dt>{p.general ? 'Tasks' : 'Current round'}</dt><dd title={roundLine(p)}>{roundLine(p)}</dd>
          {!p.general && <><dt>Latest report</dt><dd>{rep ? <StatusIcon kind={rep.kind} label={rep.label} reduce={reduce} /> : '—'}</dd></>}
          <dt>Usage this week</dt><dd title="Estimated share of the weekly limit">{pct(u?.week)}</dd>
          <dt>Avg per 5-hour window</dt><dd title="Estimated, averaged over the 5-hour windows this project used">{pct(u?.avgFive)}</dd>
        </dl>
        {p.general && ((p as { tasks?: { text: string }[] }).tasks || []).filter((t) => /\bSplit:/i.test(t.text)).slice(0, 1).map((t, k) => (
          <div key={'split-' + k} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><SplitButton task={t.text} /></div>
        ))}
        {p.general && (() => {
          const vc = (p as { vaultCheck?: { date: string; state: string; summary: string; ideas: number } | null }).vaultCheck;
          if (!vc) return null;
          const line = vc.state === 'done' ? `Vault check ${vc.date}: ${vc.summary || 'done'}. ${vc.ideas} optimization idea${vc.ideas === 1 ? '' : 's'} handed off.` : `Vault check ${vc.date}: waiting in the queue.`;
          return <div className="muted" style={{ fontSize: 12, marginTop: 6 }} title={line}>{line}</div>;
        })()}
        <div className={`pcard-bar${st === 'Running' ? ' run' : ''}`} title={st === 'Running' ? 'Running' : `Usage this week: ${pct(u?.week)}`}>
          <i style={{ width: st === 'Running' ? '100%' : `${Math.min(100, Math.max(0, u?.week || 0))}%` }} />
        </div>
        {!p.general && <QueueList name={p.name} info={queues[p.name]} busy={st === 'Running'} toast={setToast} reload={reloadQueues} />}
        {!p.general && <GitRow p={p} busy={st === 'Running'} limits={limits} toast={setToast} reload={live.reload} confirm={confirm} />}
      </div>
    );
  };

  async function copyAsk() {
    const n = name.trim();
    if (!n) return;
    try { await navigator.clipboard.writeText(`Add a project called ${n}`); setToast('Copied. Paste it to Claude to add the project.'); }
    catch { setToast(`Ask Claude: "add a project called ${n}"`); }
    setAdding(false); setName('');
  }

  return (
    <div className="pj-view">
      <div className="pj-scroll">
        {!data && <div className="g-empty">{live.error || 'Loading the vault…'}</div>}
        <Section id="projects" title="Projects" count={projectCards.length} reduce={reduce}>
          <div className="pj-grid">
            {projectCards.map((p, i) => renderCard(p, i))}
            {data && (
              <button type="button" className="padd" onClick={() => setAdding(true)}><div><span>+</span>Add a project</div></button>
            )}
            </div>
        </Section>
        {taskCards.length > 0 && (
          <Section id="tasks" title="Tasks" count={taskCards.length} reduce={reduce}>
            <div className="pj-grid">{taskCards.map((p, i) => renderCard(p, i))}</div>
          </Section>
        )}
      </div>
      <WorkerList />
      <RunDock data={data} target={target} targetColor={target && !target.general ? projectColor(target.name) : NEUTRAL_COLOR} mine={live.mine} gate={gate}
        toast={setToast} markStarted={live.markStarted} markEnded={live.markEnded} reload={live.reload} reduce={reduce} hint="click a project card to change" />
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a project" width={420}>
        <div className="pj-add">
          <label>Name<input autoFocus value={name} placeholder="For example: Recipe Box" autoComplete="off"
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void copyAsk(); }} /></label>
          <div className="pj-swatch"><i style={{ background: fresh.base, boxShadow: `0 0 10px ${fresh.glow}` }} />Its color: {fresh.key}</div>
          <p className="g-muted">The color comes next from the fixed palette and never changes. To add it, ask Claude: "add a project called {name.trim() || 'Recipe Box'}". This copies that line for you.</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setAdding(false)}>Cancel</Button>
            <Button variant="primary" disabled={!name.trim()} onClick={() => void copyAsk()}>Copy the request</Button>
          </div>
        </div>
      </Modal>
      {confirmEl}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
