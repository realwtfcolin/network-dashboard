// V1.3.14: Roles & Skills tab. Top: the Assistant's 3D brain (internal: roles and vault skills) or plugin rack
// (external), with the thinking cards. Bottom: the ranked table. Clicking a node selects its row and back.
// Data: `brain:data` (src/main-brain.js), refreshed on vault changes; the thinking loop follows a live run step.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isRemote, type BrainDataResult } from '../api';
import { Toast } from '../components/Toast';
import { onVaultChange, useLive } from '../graph/useLive';
import { useMotionPrefs } from '../motionPrefs';
import { projectColor } from '../tokens';
import { BrainPanel } from '../brain/BrainPanel';
import { RankTable, type Tab } from '../brain/RankTable';
import type { Mode, RingInfo } from '../brain/engine';
import { liveThink } from '../brain/think';
import { useActivity } from '../runprogress';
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
  const { steps } = useLive({});
  const { running } = useActivity();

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

  // The live step of Right now, if a run is active (the first project that has one).
  const live = useMemo(() => [...steps.values()].sort((a, b) => b.since - a.since)[0] || null, [steps]);
  const liveRef = useRef(live); liveRef.current = live;
  const rolesRef = useRef(roles); rolesRef.current = roles;
  const nextStep = useCallback((m: Mode) => {
    const l = liveRef.current;
    if (l && m === 'internal') { const t = liveThink(l, rolesRef.current); if (t) return t; }
    return null;   // V1.3.19: nothing running means nothing animates (no sample loop)
  }, []);
  const liveKey = live ? `${live.project}|${live.step}|${live.since}` : '';

  const isExternal = useCallback((id: string) => id.startsWith('u:') || skills.some((k) => k.src === 'Plugin' && 's:' + k.n === id), [skills]);
  const selRef = useRef(sel); selRef.current = sel;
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
      <BrainPanel roles={roles} skills={skills} mode={mode} onMode={onMode} sel={sel} hov={hov} onSelect={onSelect}
        ring={ring} roleLine={roleLine} nextStep={nextStep} liveKey={liveKey} active={!!live || running.length > 0} reduce={reduce || !!mql?.matches} ringColors={ringColors} />
      <RankTable tab={tab} onTab={(t) => { setTab(t); setSel(null); }} q={q} onQ={setQ} roles={roles} skills={skills} usage={usage} colorOf={colorOf}
        sel={sel} onSelect={onSelect} onHover={setHov} canSuggest onSuggest={onSuggest} />
      {error && <div className="br-empty">{error}</div>}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
