// V1.3.8: the shared run dock (moved from src/ui/graph/Dock.tsx, V1.3.1), shown on the Graph and Projects views.
// Priority (Low, Medium, High), Run round and Stop. Same calls, confirms and safety as
// src/renderer/runui.js: the startup gate must be open, a run on High asks first (unless the round recommends High),
// Stop is two-stage (then forced). A paused target shows Resume first
// (api.clearPause, as the old card's Resume); the accents take the target project's color.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Square } from 'lucide-react';
import { api, armConfirmed } from '../api';
import { useDockSize } from './dockSize';
import './dockstack.css';
import { UsageLog } from '../core';
import { Button } from './Button';
import { HoldRun } from './HoldRun';
import { RunMeter } from './RunMeter';
import { RunRing } from '../projects/RunRing';
import { setShownRun } from '../projects/runColor';
import { Modal, originOf, type Origin } from './Modal';
import { Segmented } from './Segmented';
import { priorityOptions } from './priorityOptions';
import { runRule, queuedCount } from './runRule';
import { startTaskAuto, haltTaskAuto, useTaskAuto, GtAuto } from './taskAuto';
import { useActivity } from '../runprogress';
import liveMod from '../../core/livelevel.js';
import { blockFor, openBlocker, useBlockers } from '../blockers/useBlockers';
import '../blockers/blockers.css';
import { goTo } from '../nav';
import { useRunState } from '../projects/runState';
import { isRoleTarget, queueRole, QSlots, DEBUG_ROLE, VAULT_ROLE } from '../projects/taskRole';

const BLOCKED_TIP = 'Blocked: resolve, dismiss or send to the Debugger first';
import type { ProjectColor } from '../tokens';
import type { Project, VaultData } from '../graph/model';

type Lv = 'low' | 'medium' | 'high' | 'auto';
const LV_LABEL: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', auto: 'Auto' };
const STOP_WAIT_MS = 60000;
interface Res { ok?: boolean; error?: string; graceful?: boolean }
type PProject = Project & { pauseText?: string | null; slug?: string; waiting?: number };

interface Ask { title: string; body: ReactNode; ok: string; done: (v: boolean) => void; from: Origin | null }
export function useConfirm() {
  const [ask, setAsk] = useState<Ask | null>(null);
  // V1.3.13-3: the confirm grows out of the button that was just pressed (the focused element).
  const confirm = (title: string, body: ReactNode, ok: string) => new Promise<boolean>((done) => setAsk({ title, body, ok, done, from: originOf(document.activeElement) }));
  const close = (v: boolean) => { if (v) armConfirmed(); if (ask) ask.done(v); setAsk(null); };   // V1.4.1: in a browser, a pressed confirm lets the change through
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

/** The round Run round would run, or why there is none. */
export function nextRun(p: Project | undefined): { label: string; can: boolean; why: string } {
  if (!p) return { label: 'Run round', can: false, why: 'No project' };
  // V1.5.64: the Nightly vault check and the Debugger cards are targets too (General tasks lane, one role).
  if (isRoleTarget(p)) return { label: p.taskRole === DEBUG_ROLE ? 'Run task' : 'Run check', can: p.canRun, why: p.runWhy || (p.taskRole === DEBUG_ROLE ? 'No debugging task waiting' : 'Nothing to run') };
  if (p.general) return ((p as PProject & { ownWaiting?: number }).ownWaiting ?? (p as PProject).waiting) ? { label: 'Run task', can: true, why: '' } : { label: 'Run task', can: false, why: 'No task waiting' };
  const r = p.currentRound && !/^none$/i.test(p.currentRound) ? p.currentRound : p.nextRound || '';
  return r ? { label: `Run ${r}`, can: true, why: '' } : { label: 'Run round', can: false, why: 'No round queued' };
}
export const pauseWhy = (p: Project | undefined) => String((p as PProject | undefined)?.pauseText || '').trim().split('\n')[0].slice(0, 160);

interface DockProps {
  data: VaultData | null;
  target: Project | undefined;
  targetColor: ProjectColor;
  mine: Set<string>;
  gate: { unlocked: boolean; line: string };
  toast: (msg: string) => void;
  markStarted: (name: string, level: string) => void;
  markEnded: (name: string) => void;
  reload: () => void | Promise<void>;
  reduce: boolean;
  hint?: string;
}

export function RunDock({ data, target, targetColor, mine, gate, toast, markStarted, markEnded, reload, reduce, hint }: DockProps) {
  const [picks, setPicks] = useState<Record<string, Lv>>({});
  const [stopping, setStopping] = useState<Set<string>>(() => new Set());
  // V1.3.18: Auto run state comes from the main process (data.autoRuns); these bridge the moment until the next reload.
  const [autoOnLocal, setAutoOnLocal] = useState<Set<string>>(() => new Set());
  const [autoOffLocal, setAutoOffLocal] = useState<Set<string>>(() => new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const { confirm, el: confirmEl } = useConfirm();
  const { rows: blockers } = useBlockers(data);
  const stackRef = useRef<HTMLDivElement>(null), dockRef = useRef<HTMLDivElement>(null);
  useDockSize(stackRef, dockRef);   // V1.5.20
  // V1.5.5: how many rounds are queued for the target (queue:list, full) decides whether holding may turn on Auto run.
  const [qRows, setQRows] = useState<{ name: string; rows: { id: string }[]; current: string } | null>(null);
  const tName = target && !target.general ? target.name : '';
  useEffect(() => {
    if (!tName) { setQRows(null); return; }
    let live = true;
    void Promise.resolve(api.queueList(true)).then((r) => {
      const it = r && r.ok ? r.items[tName] : null;
      if (live) setQRows(it ? { name: tName, rows: it.rows, current: it.current } : null);
    }).catch(() => { if (live) setQRows(null); });
    return () => { live = false; };
  }, [tName, data, target?.currentRound]);

  // V1.5.136-1: a task card's name is its run slot key; its priority is still the General tasks one.
  const prioName = (p: Project) => (p.general ? 'General tasks' : p.name);
  const levelOf = (p: Project): Lv => picks[prioName(p)] || ((data?.priorities && data.priorities[prioName(p)]) as Lv) || 'auto';
  const rs = useRunState(data, { autoOn: autoOnLocal, autoOff: autoOffLocal });
  const isRunning = (p: Project) => rs.has(p.name);
  const runningNames = rs.running;
  const autoOn = (p: Project) => rs.auto(p.name);

  // A run that ended is no longer stopping (nor on Auto).
  useEffect(() => {
    setStopping((s) => {
      const keep = new Set([...s].filter((n) => runningNames.includes(n)));
      for (const n of s) if (!keep.has(n)) { clearTimeout(timers.current.get(n)); timers.current.delete(n); }
      return keep.size === s.size ? s : keep;
    });
    // Once the main process reports a name, its own list is the truth again (other windows and the remote link agree).
    const known = data?.autoRuns;
    const drop = (s: Set<string>, gone: (n: string) => boolean) => { const k = new Set([...s].filter((n) => !gone(n))); return k.size === s.size ? s : k; };
    setAutoOnLocal((s) => drop(s, (n) => !runningNames.includes(n) || !!known?.includes(n)));
    setAutoOffLocal((s) => drop(s, (n) => !runningNames.includes(n) || (!!known && !known.includes(n))));
  }, [data, mine]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const t of timers.current.values()) clearTimeout(t); }, []);

  const sugHigh = (p: Project) => !!(p.suggested && p.suggested.level === 'high');
  async function highOk(p: Project) {
    if (levelOf(p) !== 'high') return true;
    const pts = data?.usagePoints || [];
    const warn = UsageLog.highWarning(pts[pts.length - 1] || null, Date.now());
    if (warn) return confirm('Run on High?', <><p className="g-warn">{warn}</p><p>{p.name}: High uses more of your usage. Continue?</p></>, 'Run on High');
    if (sugHigh(p)) return true;
    return confirm('Run on High?', <p>{p.name}: High uses more of your usage (stronger models, more effort). Continue?</p>, 'Run on High');
  }

  async function startOne(p: Project) {
    if (isRunning(p)) return;
    const level = levelOf(p);
    markStarted(p.name, level);
    const r = (await api.runStart({ project: p.name, dryRun: false, level })) as Res | null;
    if (!r || !r.ok) { markEnded(p.name); toast(`Could not start ${p.name}: ${(r && r.error) || 'no answer'}`); return; }
    toast(`Run round started: ${p.name}`);
  }

  // V1.5.64: one task of a role (queue it, then the normal one-task run with that role). Same gate and High confirm as every run.
  async function runRoleOnce(p: Project & { label: string; taskRole: string }) {
    if (isRunning(p)) return;
    const level = levelOf(p);
    markStarted(p.name, level);
    const q = await queueRole(p.taskRole);
    if (!q.ok) { markEnded(p.name); toast(q.error || 'Could not queue it'); return; }
    const r = (await api.runStart({ project: p.name, dryRun: false, level, kinds: [], role: p.taskRole, ...(p.taskRole === VAULT_ROLE ? { queue: 'vault' } : {}) })) as Res | null;
    if (!r || !r.ok) { markEnded(p.name); toast(`Could not start ${p.label}: ${(r && r.error) || 'no answer'}`); return; }
    toast(`${p.label} started`);
  }

  async function run() {
    if (!target) return;
    if (!gate.unlocked) { toast(gate.line); return; }
    if (queueMore) {   // V1.5.113-1: main remembers it and starts it when this run ends
      const q = await queueRole(VAULT_ROLE);
      toast(q.ok ? 'One more Vault check will start after this run' : q.error || 'Could not queue it');
      return;
    }
    if (isRoleTarget(target)) { if (await highOk(target)) await runRoleOnce(target); return; }
    if (await highOk(target)) await startOne(target);
  }

  // V1.3.18: a full hold turns Auto run on: the existing Run until done (src/renderer/runui.js startUntilDone), with its
  // one confirm and the High confirm, and every stop rule of the run script unchanged.
  async function autoStart() {
    if (!target || isRunning(target)) return;
    if (!gate.unlocked) { toast(gate.line); return; }
    if (target.general) { await taskAutoStart(target, isRoleTarget(target) ? target.taskRole : ''); return; }
    const ok = await confirm(`Turn on Auto run: ${target.name}?`, <>
      <p>The Project Manager plans a round, the Builder builds and checks it, and the Project Manager compares the result with the definition of done, round after round, until no round is left.</p>
      <p className="g-muted">Before each round the run script makes a local git checkpoint (commit and tag, never a push).</p>
      <p className="g-muted">It stops and asks you when the definition of done is met, after 8 rounds, at the 5-hour usage stop, after 2 failed rounds in a row, when it is paused or locked, or before any push, deploy or delete. A summary goes to your Owner Inbox.</p>
      <p className="g-muted">A round that fails is parked and handed to the Debugger once; Auto goes on with the next round and never runs the failed one again on its own.</p>
      <p className="g-muted">Click the button again to turn Auto run off. Priority: {LV_LABEL[levelOf(target)]}.</p>
    </>, 'Turn on Auto run');
    if (!ok || !(await highOk(target)) || isRunning(target)) return;
    const p = target, level = levelOf(p);
    markStarted(p.name, level);
    const r = (await api.runStart({ project: p.name, dryRun: false, level, untilDone: true })) as Res | null;
    if (!r || !r.ok) { markEnded(p.name); toast(`Could not turn on Auto run for ${p.name}: ${(r && r.error) || 'no answer'}`); return; }
    setAutoOffLocal((s) => { if (!s.has(p.name)) return s; const n = new Set(s); n.delete(p.name); return n; });
    setAutoOnLocal((s) => new Set(s).add(p.name));
    toast(`Auto run on: ${p.name} runs rounds until none are left`);
    void reload();   // V1.5.104: the card's running border follows data.autoRuns
  }

  // V1.5.15: Auto run for the General tasks: one confirm (same wording as the classic card), then the taskAuto loop.
  async function taskAutoStart(p: Project, role = '') {
    const waiting = GtAuto.queuedFor(p);
    const what = role ? (isRoleTarget(p) ? p.label : role) : 'the General tasks';
    const max = Number((data?.config as { GT_AUTO_MAX_TASKS?: number } | undefined)?.GT_AUTO_MAX_TASKS) || 25;
    const ok = await confirm(`Auto run ${what}?`, <>
      <p>Works through the {waiting} waiting task{waiting === 1 ? '' : 's'} one after another, until none are left.</p>
      <p className="g-muted">It stops when no task is left, after {max} tasks, at about 90% of the 5-hour usage (real or recently calibrated numbers; otherwise it asks you to log a reading), or when Claude Code cannot run at all. Before any push, deploy or real delete it asks you first.</p>
      <p className="g-muted">A task that fails is parked and handed to the Debugger once, and the run goes on with the next task; it is never run again on its own. One summary goes to your Owner Inbox. Click the button again to turn Auto run off. Priority: {LV_LABEL[levelOf(p)]}.</p>
    </>, 'Auto run');
    if (!ok || !(await highOk(p)) || isRunning(p)) return;
    toast(`Auto run on: ${role ? what : 'General tasks'} run one after another`);
    await startTaskAuto({ level: levelOf(p), reload, toast, role });
  }

  // Clicking while Auto is on: the existing graceful stop (Stop stays the hard stop).
  async function autoStop() {
    if (!target) return;
    const name = target.name;
    if (target.general) {
      haltTaskAuto(isRoleTarget(target) ? target.taskRole : '');
      const r0 = (await (mine.has(name) ? api.runStop(name) : api.runStopExternal(name))) as Res | null;
      if (r0 && r0.graceful) setStopping((s) => new Set(s).add(name));
      toast('Auto run off: the task in progress finishes, then it stops');
      return;
    }
    const r = (await (mine.has(name) ? api.runStop(name) : api.runStopExternal(name))) as Res | null;
    if (!r || !r.ok) { toast(`Could not turn off Auto run for ${name}: ${(r && r.error) || 'not running'}`); return; }
    if (r.graceful) setStopping((s) => new Set(s).add(name));   // V1.4.5: the meter reads Stopping until the run ends
    setAutoOffLocal((s) => new Set(s).add(name));
    setAutoOnLocal((s) => { if (!s.has(name)) return s; const n = new Set(s); n.delete(name); return n; });
    toast(r.graceful ? `Auto run off: ${name} finishes the step in progress, then stops` : `Auto run off: stop requested for ${name}. A partial round may exist; check the project before running again.`);
    void reload();
  }

  // Same as the old card's Resume (src/renderer/runui.js doResume): confirm, clear the pause, say so, reload.
  async function resume() {
    if (!target) return;
    if (!gate.unlocked) { toast(gate.line); return; }
    const slug = (target as PProject).slug || target.name;
    const ok = await confirm(`Resume ${target.name}?`, <p>Clear the pause (delete PAUSED-{slug}.txt). Then {nextRun(target).label} is available again at priority {LV_LABEL[levelOf(target)]}.</p>, 'Resume');
    if (!ok) return;
    const r = (await api.clearPause(target.name)) as Res | null;
    if (!r || !r.ok) { toast(`Resume failed, pause not cleared: ${(r && r.error) || 'no answer'}`); await reload(); return; }
    toast(`Pause cleared: ${target.name}`);
    await reload();
  }

  async function forceStop(name: string) {
    clearTimeout(timers.current.get(name)); timers.current.delete(name);
    const r = (await (mine.has(name) ? api.runStop(name, true) : api.runStopExternal(name, true))) as Res | null;
    toast(r && r.ok ? `Stop now: ${name}` : `Could not stop ${name}: ${(r && r.error) || 'not running'}`);
  }

  // V1.5.136-1: with a task card picked, Stop is that card's own and never touches another queue; otherwise it stops every run.
  const stopList = target?.general ? runningNames.filter((n) => n === target.name) : runningNames;
  const stoppingNow = [...stopping].filter((n) => stopList.includes(n));
  async function stopAll() {
    if (stoppingNow.length) { for (const n of stoppingNow) void forceStop(n); return; }
    const external = stopList.filter((n) => !mine.has(n));
    if (external.length && !(await confirm('Stop the runs in progress?', <p>{stopList.join(', ')}: each finishes its current step, saves where it was, then stops. Click Stop now to end it right away.</p>, 'Stop'))) return;
    for (const r of ['', DEBUG_ROLE, VAULT_ROLE]) if (stopList.includes(QSlots.keyOfRole(r))) haltTaskAuto(r);
    for (const name of stopList) {
      const r = (await (mine.has(name) ? api.runStop(name) : api.runStopExternal(name))) as Res | null;
      if (!r || !r.ok) { toast(`Could not stop ${name}: ${(r && r.error) || 'not running'}`); continue; }
      if (!r.graceful) { toast(`Stop requested for ${name}. A partial round may exist; check the project before running again.`); continue; }
      setStopping((s) => new Set(s).add(name));
      timers.current.set(name, setTimeout(() => void forceStop(name), STOP_WAIT_MS));
      toast(`Stopping ${name} after its current step…`);
    }
  }

  const tRun = target ? isRunning(target) : false;
  const shownName = target?.name || '';
  useEffect(() => { setShownRun(shownName); }, [shownName]);   // V1.5.137-2: the run color follows what the run bar shows
  const taskAuto = useTaskAuto();
  // V1.5.136-1: each task card has its own run slot and Auto loop.
  const autoProgress = target?.general ? taskAuto.runs[isRoleTarget(target) ? target.taskRole : ''] : undefined;
  const tAuto = target ? (target.general ? !!autoProgress : autoOn(target)) : false;
  const shown = tRun;
  // V1.5.16-5: while a run is on, the level its current step really uses is marked (a manual pick marks the chosen one).
  const act = useActivity();
  const prog = target ? act.progress.get(target.name) : undefined;
  const liveLv = (tRun && target ? liveMod.liveLevel(levelOf(target), true, prog?.effort) : null) as Lv | null;
  const liveTipText = liveMod.liveTip(target ? levelOf(target) : 'auto', liveLv, prog?.step, prog?.round);
  const paused = !!target && !!target.paused && !tRun;
  const queueMore = !!target && tRun && !tAuto && isRoleTarget(target) && target.taskRole === VAULT_ROLE;
  const next = nextRun(target);
  const vaultCard = !!target && isRoleTarget(target) && target.taskRole === VAULT_ROLE;   // V1.5.118-2: always reads Run check
  const qn = target?.general ? GtAuto.queuedFor(target) : qRows && qRows.name === target?.name ? queuedCount(qRows.rows, qRows.current) : null;
  const rule = runRule(qn, !!target?.general);
  const lv = target ? levelOf(target) : 'auto';
  const gateTip = gate.unlocked ? '' : gate.line;
  const noTarget = !target || !data;
  const why = paused ? pauseWhy(target) : '';
  // V1.5.60-4: an open blocker (not resolved, dismissed or sent) stops Run and Auto from offering this round again.
  const bk = target && !target.general && !tRun ? blockFor(blockers, target.name, target.currentRound && !/^none$/i.test(target.currentRound) ? target.currentRound : '') : null;
  const blocked = !!bk && !paused;
  const goToItem = () => { if (!bk) return; goTo('Projects'); setTimeout(() => openBlocker(bk.id), 300); };
  // V1.5.57-4: the Graph status box's Run button runs through this dock (same gate, blocker, pause and hold rules).
  const boxRun = useRef<(auto: boolean, name: string) => void>(() => {});
  boxRun.current = (auto, name) => {
    if (!target || target.name !== name || tRun || tAuto || paused || blocked || !gate.unlocked || !next.can) return;
    void (auto && rule.many ? autoStart() : run());
  };
  useEffect(() => {
    const f = (e: Event) => { const d = ((e as CustomEvent).detail || {}) as { project?: string; auto?: boolean }; boxRun.current(!!d.auto, String(d.project || '')); };
    window.addEventListener('nd:dock-run', f);
    return () => window.removeEventListener('nd:dock-run', f);
  }, []);
  const tinted = targetColor.key !== 'neutral';
  const accent = { '--dc': targetColor.base, '--dt': targetColor.tint, '--dx': targetColor.text } as CSSProperties;
  const caption = tAuto ? (target?.general ? `Auto run: ${autoProgress}` : 'Auto run: runs rounds until none are left') : undefined;
  // The confirm pop-up sits outside the dock: the dock's transform and blur would trap a fixed overlay.
  // V1.5.20: meter and dock share one bottom-center column (dockstack.css), meter above, --dock-gap apart.
  return (
    <>
    <div className="g-dockstack" ref={stackRef}>
    {shown && <RunMeter project={target?.name} accent={accent} reduce={reduce} auto={tAuto} stopping={!!target && stopping.has(target.name)} caption={caption} />}
    <div ref={dockRef} className={`glass g-dock${tinted ? ' tinted' : ''}${reduce ? ' instant still' : ''}${shown ? ' is-running' : ''}${tAuto ? ' is-auto' : ''}`} style={{ ...accent, '--rc': targetColor.base } as CSSProperties} role="toolbar" aria-label="Run controls">
      {/* V1.5.132-1: the body scrolls on the phone, so the ring outside it is never clipped */}
      <div className="g-dock-body">
      <span className="g-dock-target" title={target ? `The buttons act on ${isRoleTarget(target) ? target.label : target.name} (${hint || 'click a project node or a Focus button to change'})` : 'No project'}>
        <i />{target ? (isRoleTarget(target) ? target.label : target.name) : 'No project'}
      </span>
      {paused && <span className="g-dock-why" title={why || 'Paused'}>Paused{why ? `: ${why}` : ''}</span>}
      {blocked && <span className="bk-strip" title={bk!.reasonText}><span>Blocked: {bk!.why}</span><Button onClick={goToItem}>Go to item</Button></span>}
      <Segmented<Lv>
        ariaLabel="Priority"
        value={lv}
        disabled={noTarget || tRun}
        live={liveLv}
        liveTitle={liveTipText}
        onChange={(v) => { if (!target) return; setPicks((m) => ({ ...m, [prioName(target)]: v })); void api.setPriority(prioName(target), v); }}
        options={priorityOptions(tRun, lv, target?.suggested?.level, reduce, targetColor.base)}
      />
      {paused ? (
        <Button variant="primary" disabled={noTarget || !gate.unlocked} title={gateTip || `Clear the pause of ${target!.name}; then ${next.label} is available`} onClick={() => void resume()}>Resume</Button>
      ) : (
        <HoldRun disabled={tAuto ? false : noTarget || (tRun && !queueMore) || !gate.unlocked || !next.can || blocked} auto={tAuto} reduce={reduce} holdAuto={rule.many && !queueMore}
          title={tAuto ? 'Auto run is on. Click to turn it off (the step in progress finishes).' : gateTip || (blocked ? BLOCKED_TIP : '') || (queueMore ? 'Queue one more Vault check to start after this run' : tRun ? `A round is running${target?.currentRound && !/^none$/i.test(target.currentRound) ? ` (${target.currentRound})` : ''}. Add rounds to the queue now; the next one starts after it, or press Stop.` : next.can ? rule.title : next.why)}
          ariaLabel={tAuto ? `Auto run is on for ${target!.name}. Click to turn it off.` : queueMore ? 'Queue one more Vault check' : rule.aria}
          onRun={() => void run()} onAutoOn={() => void autoStart()} onAutoOff={() => void autoStop()}>
          {vaultCard ? 'Run check' : tAuto ? (target!.general ? 'Running…' : target!.currentRound && !/^none$/i.test(target!.currentRound) ? target!.currentRound : 'Running…') : tRun ? 'Running…' : next.can || noTarget ? <>{next.label}{next.can && !noTarget && rule.hint && <small className="hr-hint">{rule.hint}</small>}</> : next.why}
        </HoldRun>
      )}
      <Button className="g-dock-ic" aria-label={stoppingNow.length ? 'Stop now' : 'Stop'} disabled={!stopList.length} title={stoppingNow.length ? 'Stop now: end it right away (forced stop)' : target?.general ? 'Stop: stop this card\'s run after its current step' : 'Stop: stop every run after its current step'} onClick={() => void stopAll()}>
        <Square size={14} aria-hidden="true" /><span className="g-dock-lbl">{stoppingNow.length ? 'Stop now' : 'Stop'}</span>
      </Button>
      </div>
      <RunRing on={shown} auto={tAuto} />
    </div>
    </div>
    {confirmEl}
    </>
  );
}
