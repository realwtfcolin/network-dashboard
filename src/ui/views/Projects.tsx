// V1.3.8: the Projects view (mockup notes/mockup/R7 Mockup.html, Projects tab). One glass card per project in its fixed
// color; clicking a card makes it the run dock's target (shared with the Graph). The cards scroll inside; the dock
// stays on screen. Live by events only (vault:changed, run:line, run:exit), like the Graph.
import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronDown, Pin } from 'lucide-react';
import { useMotionPrefs } from '../motionPrefs';
import { api, isRemote, LOCAL_ONLY_NOTE } from '../api';
import { Toast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { Button } from '../components/Button';
import { RunDock, useConfirm } from '../components/RunDock';
import { WorkerList } from '../fanout/WorkerList';
import { SplitButton } from '../fanout/SplitButton';
import { NEUTRAL_COLOR, VAULT_COLOR, DEBUGGER_COLOR, projectColor } from '../tokens';
import { useGate, useLive } from '../graph/useLive';
import { useUsage } from '../usage/hooks';
import { CardUsage } from '../projects/CardShell';
import { StatusIcon } from '../overview/StatusIcon';
import { useSelection } from '../selection';
import { CardIcon } from '../projects/cardIcon';
import { attentionOf, markLabel, markOf, markSeen, useMarks, useSeen } from '../projects/attention';
import { jumpToReport } from '../admin/jump';
import { goTo } from '../nav';
import { GitRow, type GitLimits } from '../projects/GitRow';
import { FoldButton, isFolded, useFoldTick } from '../projects/fold';
import { QueueList, useQueues } from '../projects/QueueList';
import { useTileHeight } from '../projects/useTileHeight';
import { RunRing } from '../projects/RunRing';
import { useTaskAuto } from '../components/taskAuto';
import { VaultCheckLine, type RoleInfo } from '../projects/VaultCheckLine';
import { TaskQueue } from '../projects/TaskQueue';
import { GeneralCurrentTask } from '../projects/CurrentTask';
import { VAULT_CARD, DEBUG_CARD, VAULT_ROLE, DEBUG_ROLE, roleOfCard, useActiveRole, type RoleTarget } from '../projects/taskRole';
import { useActivity } from '../runprogress';
import stepsMod from '../../core/runsteps.js';
import { HiveAvatar } from '../projects/HiveTile';
import { LiveSiteAvatar } from '../projects/LiveSiteTile';
import { SiteToggle } from '../projects/SiteToggle';
import { DebuggerCard } from '../projects/DebuggerCard';
import { BlockerRow } from '../blockers/BlockerRow';
import { blockFor, useBlockers } from '../blockers/useBlockers';
import { nextColor, pct, reportOf, roundLine, statusOf, usageByProject, usageTip, versionOf, type PProject } from '../projects/model';
import '../graph/graph.css';
import '../overview/overview.css';
import '../projects/projects.css';

const PINNED = 'Network Dashboard';

/** A collapsible section (Projects, Tasks). Open or shut is remembered. */
function Section({ id, title, count, reduce, names, children }: { id: string; title: string; count: number; reduce: boolean; names?: string[]; children: ReactNode }) {
  const key = 'nd-pj-open-' + id;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) !== '0'; } catch { return true; } });
  const flip = () => { const v = !open; setOpen(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* not remembered */ } };
  return (
    <section className={`pj-sec${open ? '' : ' shut'}${reduce ? ' instant' : ''}`} aria-label={title}>
      <div className="pj-sec-top">
        <button type="button" className="pj-sec-hd" aria-expanded={open} aria-controls={'pj-sec-' + id} onClick={flip}>
          <ChevronDown size={16} strokeWidth={1.8} />{title}<span className="pj-sec-n">{count}</span>
        </button>
      </div>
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
      setToast(r.error ? `${name}: failed to run` : r.code === 0 ? `${name}: finished OK` : r.code === 4 || r.stopped ? `${name}: stopped` : r.code === 3 ? '' : `${name}: ended (exit ${String(r.code)})`);   // exit 3 = a round parked items: not an alert (Colin, 2026-12-21)
    },
  });
  const gate = useGate();
  const { res } = useUsage();
  const { data } = live;
  const { selected, setSelected } = useSelection();
  const { queues, reload: reloadQueues } = useQueues();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [idea, setIdea] = useState('');
  const [addErr, setAddErr] = useState('');

  const runningName = data ? data.projects.find((p) => p.running)?.name || null : null;
  const usage = useMemo(() => usageByProject(res, Date.now(), runningName), [res, runningName]);
  const list = (data ? data.projects : []) as PProject[];
  // V1.5.105: the Network Dashboard card is pinned first; the others keep their order (stable sort).
  const projectCards = list.filter((p) => !p.general).sort((a, b) => Number(b.name === PINNED) - Number(a.name === PINNED)), taskCards = list.filter((p) => p.general);
  const tileRef = useTileHeight(projectCards.map((p) => p.name).join('|'));   // V1.5.101
  const limits = (data?.config as { GIT_LIMITS?: GitLimits } | undefined)?.GIT_LIMITS || { aheadRed: 5, changedRed: 15 };
  const { confirm, el: confirmEl } = useConfirm();
  const { rows: blockers } = useBlockers(data);   // V1.5.60: a paused or blocked card shows the shared action row
  // V1.5.64: the Nightly vault check and the Debugger are run-dock targets: the General tasks project plus a label and a role.
  const activeRole = useActiveRole();
  const [vaultInfo, setVaultInfo] = useState<RoleInfo>({ canRun: false, why: 'Not loaded yet' });
  const [debugInfo, setDebugInfo] = useState<RoleInfo>({ canRun: false, why: 'Not loaded yet', waiting: 0 });
  const gtProject = list.find((p) => p.general);
  const gtRunning = !!gtProject && (!!gtProject.running || live.mine.has(gtProject.name));
  // V1.5.80 (Colin): a Debugging tasks run or a Vault check run lights ONLY its own card; General tasks never lights for them. What is running comes from the run itself
  // (the role and the task text of its "> Task for <Role>:" line, so a run started by the schedule counts too), or from the card the run bar started it from.
  useFoldTick();   // V1.5.81: redraw the cards when one is folded or unfolded
  const taskAuto = useTaskAuto().active;   // V1.5.104: Auto run on the task cards (projects: data.autoRuns)
  const act = useActivity(), gtRun = act.progress.get('General tasks');
  const runType: string = gtRunning ? (activeRole ? stepsMod.typeOfRole(activeRole) : gtRun && gtRun.role ? stepsMod.typeOfRole(gtRun.role, gtRun.task) : 'unknown') : 'none';
  const generalRunning = gtRunning && (runType === 'task' || runType === 'unknown'), vaultRunning = gtRunning && runType === 'vault', debugRunning = gtRunning && runType === 'debug';
  const roleTarget = (label: string): RoleTarget | undefined => {
    if (!gtProject) return undefined;
    const isV = label === VAULT_CARD, info = isV ? vaultInfo : debugInfo;
    return { ...gtProject, label, taskRole: roleOfCard(label), waiting: isV ? (info.canRun ? 1 : 0) : (info.waiting || 0), canRun: info.canRun, runWhy: info.why };
  };
  const target = selected === VAULT_CARD || selected === DEBUG_CARD ? roleTarget(selected) : list.find((p) => p.name === selected);
  const color = (p: PProject) => (p.general ? NEUTRAL_COLOR : projectColor(p.name));
  const fresh = nextColor();
  const seen = useSeen();
  const marks = useMarks();
  const att = useMemo(() => attentionOf(list, seen), [list, seen, seen.size]);   // eslint-disable-line react-hooks/exhaustive-deps
  // V1.5.34: a needs-you or failed report opens its Inbox item; any other opens the summary in Admin > History.
  const openReport = (project: string, file: string) => {
    markSeen(project, file);
    const p = list.find((x) => x.name === project), k = p ? reportOf(p)?.kind : undefined;
    if (k === 'needs' || k === 'fail') { goTo('Inbox'); return; }
    jumpToReport(project, file, false); goTo('Admin');
  };

  const renderCard = (p: PProject, i: number) => {
    const folded = isFolded(p.name);
    const notMine = p.general && gtRunning && !generalRunning;   // a Debugging tasks or Vault check run is going: it is theirs, General tasks stays calm
    const c = color(p), rep = reportOf(p), u = usage.get(p.name), ver = versionOf(p);
    const why = String(p.pauseText || '').trim().split('\n')[0];
    const style = { '--c': c.base,'--t': c.tint, animationDelay: reduce ? '0ms' : `${i * 90}ms` } as CSSProperties;
    const on = selected === p.name;
    const attn = att.projects.get(p.name);   // V1.5.23: needs you or failed, not opened yet
    const mk = rep && rep.file && (rep.kind === 'needs' || rep.kind === 'fail') ? markOf(marks, p.name, rep.file) : null;   // V1.5.67-5: handled or read: check mark, no blinking
    const st = statusOf(notMine ? { ...p, running: false } : p, live.mine.has(p.name) && !notMine, !!mk);
    const bk = p.general ? null : blockFor(blockers, p.name, p.currentRound && !/^none$/i.test(p.currentRound) ? p.currentRound : '');
    const site = p as { publish?: { can?: boolean } | null; deploy?: unknown; deploying?: boolean; siteState?: string };
    return (
      <div key={p.name} className={`glass pcard${folded ? ' folded' : ''}${bk ? ' pcard-blocked' : ''}${on ? ' sel' : ''}${reduce ? ' still' : ''}${attn ? ` attn ${attn}` : ''}${st === 'Running' ? ' is-working' : ''}`} style={style} role="button" tabIndex={0} aria-pressed={on}
        title={`Pick ${p.name} as the run dock's target`}
        onClick={() => setSelected(p.name)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(p.name); } }}>
        {ver && <span className="pcard-ver">{ver}</span>}
        <div className="pcard-hd">
          {p.name === 'The Hive' ? <HiveAvatar icon={<CardIcon name={p.name} />} toast={setToast} /> : p.name === 'Clip N Farm' ? <LiveSiteAvatar name={p.name} offline={site.siteState === 'offline'} icon={<CardIcon name={p.name} />} toast={setToast} /> : <div className="pcard-ic"><CardIcon name={p.name} /></div>}
          <div className="min-w-0 pcard-tt">
            <h3>{p.name}</h3>
            <div className={`pcard-st st-${st.replace(' ', '-').toLowerCase()}`} title={st === 'Paused' && why ? `Paused: ${why}` : st}>{st}{st === 'Paused' && why ? `: ${why}` : ''}</div>
          </div>
          {p.name === PINNED && <span className="pcard-pin" role="img" aria-label="Pinned first" title="Pinned first" style={{ flex: 'none', display: 'flex', opacity: 0.6 }}><Pin size={13} strokeWidth={1.8} aria-hidden="true" /></span>}
          <FoldButton name={p.name} folded={folded} />
        </div>
        <div className="pcard-body" inert={folded ? true : undefined}><div className="pcard-in">
        <dl>
          {p.general
            ? <><dt>Current task</dt><dd><GeneralCurrentTask tasks={((p as { tasks?: { text: string; role?: string; parked?: string }[] }).tasks || []).filter((t) => !t.parked && t.role !== DEBUG_ROLE && t.role !== VAULT_ROLE)} /></dd></>
            : <><dt>Current round</dt><dd title={roundLine(p)}>{roundLine(p)}</dd></>}
          {!p.general && <><dt>Latest report</dt><dd title={rep ? rep.label : undefined}>{rep ? (
            <span className="pcard-rep" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
              {rep.title && <span className="pcard-rw" title={rep.title}>{rep.title}</span>}
              {rep.round && <b className="pcard-rn">{rep.round}</b>}
              {!mk && <StatusIcon kind={rep.kind} label={rep.label} reduce={reduce} />}
              {attn && <i className={`pcard-dot ${rep.kind}`} aria-hidden="true" />}
              {mk && <span className={`pcard-done ${mk.how}`} role="img" aria-label={markLabel(mk)} title={`${markLabel(mk)}: this report no longer needs you`}><Check size={13} strokeWidth={2.6} aria-hidden="true" /></span>}
              <button type="button" data-qa="safe" className={`pcard-open ${mk ? 'done' : rep.kind}`} disabled={!rep.file}
                title={!mk && (rep.kind === 'needs' || rep.kind === 'fail') ? 'This report needs you: open it' : 'Open the latest report'}
                aria-label={`Open the latest report of ${p.name}${!mk && (rep.kind === 'needs' || rep.kind === 'fail') ? ' (needs you)' : ''}`}
                onClick={() => openReport(p.name, rep.file)}>Open</button>
            </span>
          ) : '—'}</dd></>}
          <dt>Usage this week</dt><dd title="Estimated share of the weekly limit">{pct(u?.week)}</dd>
          <dt>Avg per 5-hour window</dt><dd title={usageTip(u)}>{pct(u?.avgFive)}</dd>
        </dl>
        {bk && <BlockerRow b={bk} layout="stack" slim running={!!p.running} />}
        {p.name === 'Clip N Farm' && site.publish?.can && !site.deploy && <SiteToggle name={p.name} siteState={site.siteState} busy={st === 'Running' || !!site.deploying} confirm={confirm}
          onStart={() => live.markStarted(p.name, 'publish')} onRefused={() => live.markEnded(p.name)} />}
        {p.general && ((p as { tasks?: { text: string }[] }).tasks || []).filter((t) => /\bSplit:/i.test(t.text)).slice(0, 1).map((t, k) => (
          <div key={'split-' + k} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><SplitButton task={t.text} /></div>
        ))}
        {!p.general && <QueueList name={p.name} info={queues[p.name]} busy={st === 'Running'} toast={setToast} reload={reloadQueues} />}
        {p.general && <TaskQueue title={p.name} kind="general" role="" busy={gtRunning} toast={setToast} pick={() => setSelected(p.name)} />}
        <GitRow p={p} busy={st === 'Running'} limits={limits} toast={setToast} reload={live.reload} confirm={confirm} />
        </div></div>
        <RunRing on={st === 'Running'} auto={p.general ? taskAuto : !!data?.autoRuns?.includes(p.name)} />
      </div>
    );
  };

  async function copyAsk() {
    const n = name.trim();
    if (!n) return;
    try { await navigator.clipboard.writeText(`Add a project called ${n}`); setToast('Copied. Paste it to Claude to add the project.'); }
    catch { setToast(`Ask Claude: "add a project called ${n}"`); }
    setAdding(false); setName(''); setIdea(''); setAddErr('');
  }

  // V1.5.22: open Claude Code in the vault with the interview as the first message (built and checked in the main process).
  async function startInterview() {
    const n = name.trim();
    if (!n) return;
    setAddErr('');
    try {
      const r = (await api.openClaude({ interview: { name: n, idea: idea.trim() } })) as { ok?: boolean; error?: string } | undefined;
      if (r && r.ok === false) { setAddErr(r.error || 'Claude Code could not be started. Use "Copy the request" instead.'); return; }
    } catch { setAddErr('Claude Code could not be started. Use "Copy the request" instead.'); return; }
    setToast('Interview started in Claude Code; the project appears here when it is created');
    setAdding(false); setName(''); setIdea(''); setAddErr('');
  }

  return (
    <CardUsage.Provider value={usage}>
    <div className="pj-view">
      <div className="pj-scroll">
        {!data && <div className="g-empty">{live.error || 'Loading the vault…'}</div>}
        <Section id="projects" title="Projects" count={projectCards.length} reduce={reduce} names={projectCards.map((p) => p.name)}>
          <div className="pj-grid">
            {projectCards.map((p, i) => renderCard(p, i))}
            {data && (
              <button type="button" ref={tileRef} className={`padd${reduce ? ' still' : ''}`}onClick={() => setAdding(true)}><div><span>+</span>Add a project</div></button>
            )}
            </div>
        </Section>
        {taskCards.length > 0 && (
          <Section id="tasks" title="Tasks" count={taskCards.length * 3} reduce={reduce} names={[...taskCards.map((p) => p.name), VAULT_CARD, DEBUG_CARD]}>
            <div className="pj-grid">
              {taskCards.map((p, i) => renderCard(p, i))}
              {/* V1.5.58: the Nightly vault check and the Debugger are their own cards next to General tasks (same shell, no GitHub row) */}
              {taskCards.map((p, i) => (
                <Fragment key={'aux-' + p.name}>
                  <VaultCheckLine tick={`${p.running ? 1 : 0}|${JSON.stringify((p as { vaultCheck?: unknown }).vaultCheck ?? null)}`} index={taskCards.length + i} reduce={reduce}
                    running={vaultRunning} selected={selected === VAULT_CARD} onSelect={() => setSelected(VAULT_CARD)} onInfo={setVaultInfo} />
                  <DebuggerCard tick={`${p.running ? 1 : 0}|${(data?.handoffs || []).length}|${((p as { tasks?: unknown[] }).tasks || []).length}`} toast={setToast} index={taskCards.length + i + 1} reduce={reduce}
                    running={debugRunning} selected={selected === DEBUG_CARD} onSelect={() => setSelected(DEBUG_CARD)} onInfo={setDebugInfo} busy={gtRunning} />
                </Fragment>
              ))}
            </div>
          </Section>
        )}
      </div>
      <WorkerList />
      <RunDock data={data} target={target} targetColor={target && !target.general ? projectColor(target.name) : selected === VAULT_CARD ? VAULT_COLOR : selected === DEBUG_CARD ? DEBUGGER_COLOR : NEUTRAL_COLOR} mine={live.mine} gate={gate}
        toast={setToast} markStarted={live.markStarted} markEnded={live.markEnded} reload={live.reload} reduce={reduce} hint="click a project card to change" />
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a project" width={420}>
        <div className="pj-add">
          <label>Name<input autoFocus value={name} placeholder="For example: Recipe Box" autoComplete="off"
            onChange={(e) => { setName(e.target.value); setAddErr(''); }} maxLength={40} onKeyDown={(e) => { if (e.key === 'Enter' && !isRemote) void startInterview(); }} /></label>
          <label>Idea (optional)<input value={idea} placeholder="One line about what it is for" autoComplete="off" maxLength={120}
            onChange={(e) => { setIdea(e.target.value); setAddErr(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && !isRemote) void startInterview(); }} /></label>
          <div className="pj-swatch"><i style={{ background: fresh.base }} />Its color: {fresh.key}</div>
          <p className="g-muted">The color comes next from the fixed palette and never changes. Claude Code will ask you a few questions one at a time, then create the project after you confirm.</p>
          {addErr && <p className="g-muted" role="alert" style={{ color: 'var(--bad, #f87171)' }}>{addErr}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setAdding(false)}>Cancel</Button>
            <Button disabled={!name.trim()} onClick={() => void copyAsk()}>Copy the request</Button>
            <Button variant="primary" disabled={!name.trim() || isRemote} title={isRemote ? LOCAL_ONLY_NOTE : undefined} onClick={() => void startInterview()}>Start the interview</Button>
          </div>
        </div>
      </Modal>
      {confirmEl}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
    </CardUsage.Provider>
  );
}
