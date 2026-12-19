// V1.3.1 (R7b): live data for the graph, event-driven (no polling). Vault reloads on `vault:changed` (debounced 300 ms);
// run steps come from `run:line` events and runs started outside the dashboard from `live` events, like the old app.js.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type RunExit } from '../api';
import { Gate, type GateCheck } from '../core';
import { isVault, projectOf, stepWord, type LiveStep, type VaultData } from './model';

export interface FeedItem { id: number; text: string; project: string; t: number }
interface RunEvent { type?: string; step?: string; round?: string; edge?: { from: string; to: string } }
interface RunLine { line?: string; project?: string | null; event?: RunEvent | null }
interface LiveMsg { events?: RunEvent[]; locks?: string[] }

// One IPC listener per channel for the whole window (ipcRenderer.on has no unsubscribe); hooks join and leave the sets.
const bus = { vault: new Set<() => void>(), line: new Set<(m: RunLine) => void>(), exit: new Set<(r: RunExit) => void>(), live: new Set<(m: LiveMsg) => void>() };
let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  api.onVaultChanged(() => bus.vault.forEach((f) => f()));
  api.onRunLine((m) => bus.line.forEach((f) => f((m || {}) as RunLine)));
  api.onRunExit((r) => bus.exit.forEach((f) => f(r || {})));
  api.onLive((m) => bus.live.forEach((f) => f((m || {}) as LiveMsg)));
}
function join<T>(set: Set<T>, f: T) { wire(); set.add(f); return () => { set.delete(f); }; }
/** V1.3.2: listen to `vault:changed` (shared listener); returns the unsubscribe. */
export const onVaultChange = (f: () => void) => join(bus.vault, f);

/** V1.3.15: listen to `run:line` / `run:exit` (shared listeners); return the unsubscribe. */
export const onRunLineEvent = (f: (m: RunLine) => void) => join(bus.line, f);
export const onRunExitEvent = (f: (r: RunExit) => void) => join(bus.exit, f);

let feedId = 0;
const DEBOUNCE_MS = 300;

export interface LiveHooks { onExit?: (r: RunExit) => void }

export function useLive(hooks: LiveHooks) {
  const [data, setData] = useState<VaultData | null>(null);
  const [error, setError] = useState('');
  const [steps, setSteps] = useState<Map<string, LiveStep>>(() => new Map());
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [mine, setMine] = useState<Set<string>>(() => new Set());
  const dataRef = useRef(data); dataRef.current = data;
  const mineRef = useRef(mine); mineRef.current = mine;
  const hooksRef = useRef(hooks); hooksRef.current = hooks;
  const levels = useRef(new Map<string, string>());

  const load = useCallback(async () => {
    try {
      const d = await api.loadVault();
      if (isVault(d)) { setData(d); setError(''); return; }
      const msg = d && typeof d === 'object' ? (d as VaultData).error : '';
      setError(msg || 'Could not read the vault (open this view inside the dashboard window).');
    } catch (e) { setError(String((e as Error).message || e)); }
  }, []);

  const note = useCallback((project: string, text: string) => {
    setFeed((f) => [{ id: ++feedId, text, project, t: Date.now() }, ...f].slice(0, 40));
  }, []);

  // A step event moves that project's pulse to the step's edge; `end` removes it.
  const apply = useCallback((ev: RunEvent | null | undefined, name: string) => {
    if (!ev) return;
    const d = dataRef.current;
    const p = projectOf(d, name) || (name.startsWith('General tasks') ? d?.projects.find((x) => x.general) : undefined);
    if (!p) return;
    if (ev.type === 'step' && ev.edge) {
      const r = (n: string) => (n === '{project}' ? p.id : n);
      const lv = levels.current.get(name) || (d?.priorities && d.priorities[p.name]) || 'medium';
      setSteps((m) => {
        const old = m.get(name), next = new Map(m);
        next.set(name, { project: name, step: ev.step || '', round: ev.round || old?.round || p.currentRound || '', since: Date.now(), from: r(ev.edge!.from), to: r(ev.edge!.to), level: lv === 'auto' ? 'medium' : lv });
        return next;
      });
      note(name, `${stepWord(ev.step || '')} step started${ev.round ? ' · ' + ev.round : ''}`);
    } else if (ev.type === 'round') {
      setSteps((m) => { const o = m.get(name); if (!o) return m; const n = new Map(m); n.set(name, { ...o, round: ev.round || o.round }); return n; });
    } else if (ev.type === 'end') {
      setSteps((m) => { if (!m.has(name)) return m; const n = new Map(m); n.delete(name); return n; });
    }
  }, [note]);

  useEffect(() => {
    void load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const offVault = join(bus.vault, () => { clearTimeout(t); t = setTimeout(() => void load(), DEBOUNCE_MS); });
    const offLine = join(bus.line, (m) => {
      const name = m.project || '';
      if (!name) return;
      apply(m.event, name);
      const line = String(m.line || '');
      if (/^(Parked|Left): /.test(line)) note(name, line.slice(0, 140));
    });
    const offExit = join(bus.exit, (r) => {
      const name = String(r.project || '');
      setSteps((m) => { if (!m.has(name)) return m; const n = new Map(m); n.delete(name); return n; });
      setMine((s) => { if (!s.has(name)) return s; const n = new Set(s); n.delete(name); return n; });
      note(name, r.error ? `Failed to run: ${String(r.error)}` : r.stopped ? 'Stopped (forced)' : r.code === 0 ? 'Run finished OK' : r.code === 4 ? 'Stopped by you at a safe point' : `Run ended (exit ${String(r.code)})`);
      hooksRef.current.onExit?.(r);
      void load();
    });
    // Runs started outside the dashboard: the log tail cannot tell projects apart, so only one lock is followed.
    let wasLive = false;
    const offLive = join(bus.live, ({ events = [], locks = [] }) => {
      const d = dataRef.current;
      if (!d) return;
      const live = locks.length > 0;
      const p = locks.length === 1 ? d.projects.find((x) => locks.includes((x as { slug?: string }).slug || '')) : undefined;
      if (p && !mineRef.current.has(p.name)) for (const ev of events) apply(ev, p.name);
      if (wasLive && !live) { setSteps((m) => { const n = new Map(m); for (const k of n.keys()) if (!mineRef.current.has(k)) n.delete(k); return n; }); void load(); }
      wasLive = live;
    });
    return () => { clearTimeout(t); offVault(); offLine(); offExit(); offLive(); };
  }, [load, apply, note]);

  // A reload that shows a project no longer running drops its stale pulse (unless this window is running it).
  useEffect(() => {
    if (!data) return;
    setSteps((m) => {
      let changed = false; const n = new Map(m);
      for (const k of m.keys()) {
        const p = projectOf(data, k) || (k.startsWith('General tasks') ? data.projects.find((x) => x.general) : undefined);
        if (!mineRef.current.has(k) && (!p || !p.running)) { n.delete(k); changed = true; }
      }
      return changed ? n : m;
    });
  }, [data]);

  const markStarted = useCallback((name: string, level: string) => {
    levels.current.set(name, level);
    setMine((s) => new Set(s).add(name));
  }, []);

  const markEnded = useCallback((name: string) => {
    setMine((s) => { if (!s.has(name)) return s; const n = new Set(s); n.delete(name); return n; });
  }, []);

  return { data, error, steps, feed, mine, note, markStarted, markEnded, reload: load };
}

/** Startup gate (same rule as the old Setup tab): runs stay locked until every check has finished and none failed. */
export function useGate() {
  const [gate, setGate] = useState(() => Gate.gate(null, false));
  useEffect(() => {
    let live = true;
    const rows = api.setupCheck().then((r) => {
      const x = r as { ok?: boolean; rows?: unknown[]; error?: string } | null;
      return x && x.ok && Array.isArray(x.rows) ? x.rows.map(Gate.fromRow) : [{ id: 'err', label: 'Setup check failed', level: 'fail', text: (x && x.error) || '' } as GateCheck];
    }).catch(() => [{ id: 'err', label: 'Setup check failed', level: 'fail', text: 'could not run' } as GateCheck]);
    const git = api.setupGit().then((r) => {
      const x = r as { ok?: boolean; facts?: unknown } | null;
      return Gate.gitChecks(x && x.ok ? x.facts : { installed: false });
    }).catch(() => [{ id: 'git:err', label: 'Git check', level: 'fail', text: 'could not run' } as GateCheck]);
    void Promise.all([rows, git]).then(([a, b]) => { if (live) setGate(Gate.gate([...a, ...b], true)); });
    return () => { live = false; };
  }, []);
  return gate;
}
