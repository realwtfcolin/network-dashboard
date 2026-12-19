// V1.3.1 (R7b): the run dock under the graph: priority (Low, Medium, High), Run round, Dry run, Run all and Stop.
// Same calls, confirms and safety as src/renderer/runui.js: the startup gate must be open, a real run on High asks first
// (unless the round recommends High), Run all lists every project and asks, Stop is two-stage (then forced).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, armConfirmed } from '../api';
import { UsageLog } from '../core';
import { Button } from '../components/Button';
import { Modal, originOf, type Origin } from '../components/Modal';
import { Segmented } from '../components/Segmented';
import type { ProjectColor } from '../tokens';
import type { Project, VaultData } from './model';

type Lv = 'low' | 'medium' | 'high' | 'auto';
const LV_LABEL: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', auto: 'Auto' };
const STOP_WAIT_MS = 60000;
interface Res { ok?: boolean; error?: string; graceful?: boolean }

interface Ask { title: string; body: ReactNode; ok: string; done: (v: boolean) => void; from: Origin | null }
function useConfirm() {
  const [ask, setAsk] = useState<Ask | null>(null);
  // V1.3.13-3: the confirm grows out of the button that was just pressed (the focused element).
  const confirm = (title: string, body: ReactNode, ok: string) => new Promise<boolean>((done) => setAsk({ title, body, ok, done, from: originOf(document.activeElement) }));
  const close = (v: boolean) => { if (v) armConfirmed(); if (ask) ask.done(v); setAsk(null); };
  const el = (
    <Modal open={!!ask} onClose={() => close(false)} title={ask?.title} width={440} from={ask?.from}>
      <div className="g-confirm">{ask?.body}</div>
      <div className="flex justify-end gap-2">
        <Button onClick={() => close(false)}>Cancel</Button>
        <Button variant="primary" onClick={() => close(true)}>{ask?.ok}</Button>
      </div>
    </Modal>
  );
  return { confirm, el };
}

interface DockProps {
  data: VaultData | null;
  target: Project | undefined;
  targetColor: ProjectColor;
  mine: Set<string>;
  gate: { unlocked: boolean; line: string };
  toast: (msg: string) => void;
  markStarted: (name: string, level: string) => void;
  markEnded: (name: string) => void;
}

export function Dock({ data, target, targetColor, mine, gate, toast, markStarted, markEnded }: DockProps) {
  const [picks, setPicks] = useState<Record<string, Lv>>({});
  const [stopping, setStopping] = useState<Set<string>>(() => new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const { confirm, el: confirmEl } = useConfirm();

  const levelOf = (p: Project): Lv => picks[p.name] || ((data?.priorities && data.priorities[p.name]) as Lv) || 'auto';
  const isRunning = (p: Project) => !!p.running || mine.has(p.name);
  const runningNames = data ? data.projects.filter(isRunning).map((p) => p.name) : [];
  for (const n of mine) if (!runningNames.includes(n)) runningNames.push(n);

  // A run that ended is no longer stopping.
  useEffect(() => {
    setStopping((s) => {
      const keep = new Set([...s].filter((n) => runningNames.includes(n)));
      for (const n of s) if (!keep.has(n)) { clearTimeout(timers.current.get(n)); timers.current.delete(n); }
      return keep.size === s.size ? s : keep;
    });
  }, [data, mine]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const t of timers.current.values()) clearTimeout(t); }, []);

  const sugHigh = (p: Project) => !!(p.suggested && p.suggested.level === 'high');
  async function highOk(p: Project, dryRun: boolean) {
    if (dryRun || levelOf(p) !== 'high') return true;
    const pts = data?.usagePoints || [];
    const warn = UsageLog.highWarning(pts[pts.length - 1] || null, Date.now());
    if (warn) return confirm('Run on High?', <><p className="g-warn">{warn}</p><p>{p.name}: High uses more of your usage. Continue?</p></>, 'Run on High');
    if (sugHigh(p)) return true;
    return confirm('Run on High?', <p>{p.name}: High uses more of your usage (stronger models, more effort). Continue?</p>, 'Run on High');
  }

  async function startOne(p: Project, dryRun: boolean, rounds?: number) {
    if (isRunning(p)) return;
    const level = levelOf(p);
    markStarted(p.name, level);
    const r = (await api.runStart({ project: p.name, dryRun, level, ...(rounds ? { rounds } : {}) })) as Res | null;
    if (!r || !r.ok) { markEnded(p.name); toast(`Could not start ${p.name}: ${(r && r.error) || 'no answer'}`); return; }
    toast(`${dryRun ? 'Dry run' : 'Run round'} started: ${p.name}`);
  }

  async function run(dryRun: boolean) {
    if (!target) return;
    if (!gate.unlocked) { toast(gate.line); return; }
    if (await highOk(target, dryRun)) await startOne(target, dryRun);
  }

  async function runAll() {
    if (!data) return;
    if (!gate.unlocked) { toast(gate.line); return; }
    const list = data.projects.filter((p) => !p.general && p.hasWork && !p.paused && !isRunning(p));
    if (!list.length) { toast('Run all: no project has work.'); return; }
    const caps: { builderUsd?: number; pmUsd?: number } = (data.config && data.config.CAPS) || {};
    const ok = await confirm('Run all projects?', <>
      <p className="g-muted">One round each. All of these start at the same time and run together.</p>
      <ul className="g-list">{list.map((p) => <li key={p.name}>{p.name} ({p.roundNum || 'Round: N/A'}, Pending notes: {p.inboxNew ?? 0}) - {LV_LABEL[levelOf(p)]}</li>)}</ul>
      {list.some((p) => levelOf(p) === 'high' && !sugHigh(p)) && <p className="g-warn">At least one project is on High: stronger models and more effort use more of your usage.</p>}
      {caps.builderUsd != null && <p>Spending caps per step: Builder ${caps.builderUsd}, Project Manager ${caps.pmUsd}.</p>}
      <p className="g-warn">Running together uses more of your usage window at once: it fills about {list.length + runningNames.length} times as fast.</p>
    </>, 'Run all');
    if (!ok) return;
    toast(`Run all: ${list.length} running together`);
    await Promise.all(list.map((p) => startOne(p, false, 1)));
  }

  async function forceStop(name: string) {
    clearTimeout(timers.current.get(name)); timers.current.delete(name);
    const r = (await (mine.has(name) ? api.runStop(name, true) : api.runStopExternal(name, true))) as Res | null;
    toast(r && r.ok ? `Stop now: ${name}` : `Could not stop ${name}: ${(r && r.error) || 'not running'}`);
  }

  async function stopAll() {
    if (stopping.size) { for (const n of stopping) void forceStop(n); return; }
    const external = runningNames.filter((n) => !mine.has(n));
    if (external.length && !(await confirm('Stop the runs in progress?', <p>{runningNames.join(', ')}: each finishes its current step, saves where it was, then stops. Click Stop now to end it right away.</p>, 'Stop'))) return;
    for (const name of runningNames) {
      const r = (await (mine.has(name) ? api.runStop(name) : api.runStopExternal(name))) as Res | null;
      if (!r || !r.ok) { toast(`Could not stop ${name}: ${(r && r.error) || 'not running'}`); continue; }
      if (!r.graceful) { toast(`Stop requested for ${name}. A partial round may exist; check the project before running again.`); continue; }
      setStopping((s) => new Set(s).add(name));
      timers.current.set(name, setTimeout(() => void forceStop(name), STOP_WAIT_MS));
      toast(`Stopping ${name} after its current step…`);
    }
  }

  const tRun = target ? isRunning(target) : false;
  const lv = target ? levelOf(target) : 'auto';
  const gateTip = gate.unlocked ? '' : gate.line;
  const noTarget = !target || !data;
  // The confirm pop-up sits outside the dock: the dock's transform and blur would trap a fixed overlay.
  return (
    <>
    <div className="glass g-dock" role="toolbar" aria-label="Run controls">
      <span className="g-dock-target" title={target ? `The buttons act on ${target.name} (click a project node or a Focus button to change)` : 'No project'}>
        <i style={{ background: targetColor.base, boxShadow: `0 0 8px ${targetColor.glow}` }} />{target ? target.name : 'No project'}
      </span>
      <Segmented<Lv>
        ariaLabel="Priority"
        value={lv}
        disabled={noTarget || tRun}
        onChange={(v) => { if (!target) return; setPicks((m) => ({ ...m, [target.name]: v })); void api.setPriority(target.name, v); }}
        options={(['low', 'medium', 'high'] as Lv[]).map((v) => ({
          value: v, label: LV_LABEL[v],
          title: tRun ? 'The level is locked until this run finishes' : target && target.suggested && target.suggested.level === v ? `${LV_LABEL[v]} (suggested for this round)` : LV_LABEL[v],
        }))}
      />
      <Button variant="primary" className={tRun ? 'g-running' : ''} disabled={noTarget || tRun || !gate.unlocked} title={gateTip || (tRun ? 'Running…' : 'Run one round of this project')} onClick={() => void run(false)}>
        {tRun ? 'Running…' : 'Run round'}
      </Button>
      <Button disabled={noTarget || tRun || !gate.unlocked} title={gateTip || 'Test run: nothing is changed'} onClick={() => void run(true)}>Dry run</Button>
      <Button disabled={!data || !gate.unlocked} title={gateTip || 'One round of every project with work, together'} onClick={() => void runAll()}>Run all</Button>
      <Button disabled={!runningNames.length} title={stopping.size ? 'End the runs right away (forced stop)' : 'Stop every run after its current step'} onClick={() => void stopAll()}>
        {stopping.size ? 'Stop now' : 'Stop'}
      </Button>
    </div>
    {confirmEl}
    </>
  );
}
