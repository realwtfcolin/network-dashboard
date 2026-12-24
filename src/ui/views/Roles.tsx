// V1.3.14: Roles & Skills tab. Top: the Assistant's 3D brain (internal: roles and vault skills) or plugin rack
// (external), with the live run progress and the run bar. The ranked table: clicking a node selects its row and back.
// Data: `brain:data` (src/main-brain.js), refreshed on vault changes; the brain follows the shown run's current step.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isRemote, type BrainDataResult } from '../api';
import { Toast } from '../components/Toast';
import { onVaultChange, useGate, useLive } from '../graph/useLive';
import { Legend } from '../graph/Panels';
import { RunDock } from '../components/RunDock';
import { RunFlow } from '../brain/RunFlow';
import { flowRuns } from '../brain/flowModel';
import { useSelection } from '../selection';
import { useMotionPrefs } from '../motionPrefs';
import { NEUTRAL_COLOR, projectColor } from '../tokens';
import { colorOfRun, useRunColor } from '../projects/runColor';
import { useRunState } from '../projects/runState';
import { BrainPanel } from '../brain/BrainPanel';
import { RankTable, type Tab } from '../brain/RankTable';
import type { Mode, RingInfo } from '../brain/engine';
import { useActivity } from '../runprogress';
import '../graph/graph.css';
import '../brain/brain.css';

type Data = Extract<BrainDataResult, { ok: true }>;
const mql = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export function Roles() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('internal');
  const [sel, setSel] = useState<string | null>(null);
  const [hov, setHov] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('roles');
  const [q, setQ] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const { reduce } = useMotionPrefs();
  const live = useLive({
    onExit: (r) => {
      const name = String(r.project || 'Run');
      setToast(r.error ? `${name}: failed to run` : r.code === 0 ? `${name}: finished OK` : r.code === 4 || r.stopped ? `${name}: stopped` : r.code === 3 ? '' : `${name}: ended (exit ${String(r.code)})`);
    },
  });
  const { running, progress } = useActivity();
  const gate = useGate();
  const { selected, setSelected } = useSelection();
  const [pick, setPick] = useState('');

  const load = useCallback(() => {
    api.brainData().then((r) => {
      if (!r) { setError(isRemote ? 'Roles & Skills can only be read on the PC.' : 'Roles & Skills are not available here.'); return; }
      if (!r.ok) { setError(r.error); return; }
      setError(''); setData(r);
    }).catch(() => setError('Could not read the roles and skills.'));
  }, []);
  useEffect(() => {
    load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(load, 400); }, load);
    return () => { clearTimeout(t); off(); };
  }, [load]);

  const roles = useMemo(() => data?.roles || [], [data]);
  const skills = useMemo(() => data?.skills || [], [data]);
  const usage = data?.usage || null;
  const maxPct = useMemo(() => Math.max(1, ...Object.values(usage?.roles || {}).map((u) => u.pct)), [usage]);
  const colorOf = useCallback((p: string) => projectColor(p).base, []);

  const ring = useCallback((role: string): RingInfo | null => {
    const u = usage?.roles[role];
    if (!u) return null;
    return { w: u.pct / maxPct, parts: Object.entries(u.split).map(([p, s]) => ({ color: colorOf(p), share: s })) };
  }, [usage, maxPct, colorOf]);
  const roleLine = useCallback((role: string) => {
    const u = usage?.roles[role];
    return u ? `${u.pct}% of usage this week (est.)` : 'No usage this week yet';
  }, [usage]);

  // V1.5.121: every run going on; one is shown at a time and the brain follows its current step.
  const rs = useRunState(live.data);   // V1.5.138-1
  const going = [...new Set([...rs.running, ...running])].join('|');
  const runs = useMemo(() => flowRuns(live.steps, progress, going ? going.split('|') : [], roles), [live.steps, progress, going, roles]);
  const shared = useRunColor(live.data).name;   // V1.5.137-2: unless picked here, the run whose color the rest of the app shows
  const run = runs.find((r) => r.key === pick) || runs.find((r) => r.key === shared) || runs[0] || null;
  const cur = run?.rows.find((r) => r.kind === 'current');
  const stepRef = useRef({ run, cur }); stepRef.current = { run, cur };
  const nextStep = useCallback(() => {
    const { run: r, cur: c } = stepRef.current;
    return r && c ? { task: r.name, role: c.role, skill: c.skill, color: r.color } : null;   // nothing running: nothing animates
  }, []);
  const liveKey = run && cur ? `${run.key}|${cur.id}|${cur.role}|${cur.skill}` : '';

  // The run bar's target: the same rule as on the Graph tab.
  const vault = live.data;
  const target = useMemo(() => {
    if (!vault) return undefined;
    const real = vault.projects.filter((p) => !p.general);
    return vault.projects.find((p) => p.name === selected) || real.find((p) => rs.has(p.name)) || real.find((p) => p.hasWork) || real[0];
  }, [vault, selected, going]); // eslint-disable-line react-hooks/exhaustive-deps
  const targets = useMemo(() => (vault?.projects || []).map((p) => ({ name: p.name, color: p.general ? NEUTRAL_COLOR : projectColor(p.name) })), [vault]);

  const isExternal = useCallback((id: string) => id.startsWith('u:') || skills.some((k) => k.src === 'Plugin' && 's:' + k.n === id), [skills]);
  const selRef = useRef(sel); selRef.current = sel;
  // V1.5.125: the overlays on the brain stay clear of the floating run bar, whatever its height.
  const runBar = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => el.parentElement?.style.setProperty('--br-run-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const onSelect = useCallback((id: string) => {
    if (selRef.current === id) { setSel(null); return; }
    if (id !== 'core') setMode(isExternal(id) ? 'external' : 'internal');
    if (id.startsWith('s:')) setTab('skills'); else if (id.startsWith('r:')) setTab('roles');
    setSel(id);
  }, [isExternal]);
  const onMode = useCallback((m: Mode) => { setMode(m); setSel(null); setHov(null); }, []);

  const onSuggest = useCallback(async (target: string, kind: 'role' | 'skill', text: string) => {
    const r = await api.brainSuggest(target, kind, text).catch(() => null);
    if (!r) return 'Could not save the suggestion.';
    if (!r.ok) return (r as { cancelled?: boolean }).cancelled ? 'Cancelled. Nothing was sent.' : r.error || 'Could not save the suggestion.';
    setToast(`Suggestion about ${target} added to Handoffs for the Project Manager`);
    return null;
  }, []);

  const ringColors = useMemo(() => (data?.projects || []).map(colorOf), [data, colorOf]);

  if (!data) {
    return <div className="br-wrap"><div className="glass p-6 text-[13px]" style={{ color: 'var(--muted)' }}>{error || 'Reading roles and skills…'}</div></div>;
  }
  return (
    <div className="br-wrap">
      <div className="br-main">
        <BrainPanel side={<RunFlow runs={runs} run={run} onPick={setPick} />} roles={roles} skills={skills} mode={mode} onMode={onMode} sel={sel} hov={hov} onSelect={onSelect}
          ring={ring} roleLine={roleLine} nextStep={nextStep} liveKey={liveKey} active={runs.length > 0} reduce={reduce || !!mql?.matches} ringColors={ringColors} />
        <div className="br-run" ref={runBar}>
          <Legend pick projects={targets} focus={target?.name || null} onFocus={(n) => { if (n) setSelected(n); }} />
          <RunDock data={live.data} target={target} targetColor={colorOfRun(target?.name || '')} mine={live.mine} gate={gate}
            toast={setToast} markStarted={live.markStarted} markEnded={live.markEnded} reload={live.reload} reduce={reduce || !!mql?.matches} hint="pick it above the run bar" />
        </div>
      </div>
      <RankTable tab={tab} onTab={(t) => { setTab(t); setSel(null); }} q={q} onQ={setQ} roles={roles} skills={skills} usage={usage} colorOf={colorOf}
        sel={sel} onSelect={onSelect} onHover={setHov} canSuggest onSuggest={onSuggest} />
      {error && <div className="br-empty">{error}</div>}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
