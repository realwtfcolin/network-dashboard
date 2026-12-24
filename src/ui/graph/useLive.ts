// V1.3.1 (R7b): live data for the graph, event-driven (no polling). Vault reloads on `vault:changed` (debounced 300 ms);
// run steps come from `run:line` events and runs started outside the dashboard from `live` events, like the old app.js.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type RunExit } from '../api';
import { Gate, type GateCheck } from '../core';
import { isVault, projectOf, stepWord, type LiveStep, type VaultData } from './model';

export interface FeedItem { id: number; text: string; project: string; t: number }
interface RunEvent { type?: string; step?: string; round?: string; effort?: string; edge?: { from: string; to: string } }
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
// V1.5.61: every vault listener also joins the Refresh list. `now` is the loader to run at once (no debounce); without it the
// debounced listener itself is called. So any panel that reloads on vault changes is refreshed by the Refresh button too.
const refreshers = new Set<{ run: () => unknown }>();
export function onRefresh(now: () => unknown): () => void { const e = { run: now }; refreshers.add(e); return () => { refreshers.delete(e); }; }
export const onVaultChange = (f: () => void, now?: () => unknown) => { const off = join(bus.vault, f); const offR = onRefresh(now || f); return () => { off(); offR(); }; };
/** Runs every registered loader once; resolves when all have settled. Reads only. */
export function runRefreshers(): Promise<PromiseSettledResult<unknown>[]> {
  return Promise.allSettled([...refreshers].map((e) => Promise.resolve().then(() => e.run())));
}

/** V1.3.15: listen to `run:line` / `run:exit` (shared listeners); return the unsubscribe. */
export const onRunLineEvent = (f: (m: RunLine) => void) => join(bus.line, f);
export const onRunExitEvent = (f: (r: RunExit) => void) => join(bus.exit, f);

let feedId = 0;
const DEBOUNCE_MS = 300;

export interface LiveHooks { onExit?: (r: RunExit) => void }

// V1.5.8: the per-run state is ONE module-level store, so every view (Graph, Projects, Overview, Roles) sees the same running
// projects, steps and feed. Cause of the old bug: each useLive() kept its own `mine`/`steps`, so a run started in Projects was
// only known to Projects. Events update the store once (not once per view); views subscribe and re-render.
interface Shared { steps: Map<string, LiveStep>; feed: FeedItem[]; mine: Set<string> }
let shared: Shared = { steps: new Map(), feed: [], mine: new Set() };
let lastData: VaultData | null = null;
let storeWired = false;
const subs = new Set<() => void>();
const levels = new Map<string, string>();
const patch = (p: Partial<Shared>) => { shared = { ...shared, ...p }; subs.forEach((f) => f()); };
/** Store access for the selfTest and subscribers. */
export const liveStore = {
  get: () => shared,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  setData: (d: VaultData | null) => { lastData = d; },
  reset: () => { shared = { steps: new Map(), feed: [], mine: new Set() }; lastData = null; levels.clear(); subs.forEach((f) => f()); },
};

function sharedNote(project: string, text: string) {
  patch({ feed: [{ id: ++feedId, text, project, t: Date.now() }, ...shared.feed].slice(0, 40) });
}
function findProject(d: VaultData | null, name: string) {
  return projectOf(d, name) || (name.startsWith('General tasks') ? d?.projects.find((x) => x.general) : undefined);
}
/** A step event moves that project's pulse to the step's edge; `end` removes it. */
export function applyRunEvent(ev: RunEvent | null | undefined, name: string, d: VaultData | null = lastData) {
  if (!ev) return;
  const p = findProject(d, name);
  if (!p) return;
  if (ev.type === 'step' && ev.edge) {
    const r = (n: string) => (n === '{project}' ? p.id : n);
    const lv = levels.get(name) || (d?.priorities && d.priorities[p.name]) || 'medium';
    const next = new Map(shared.steps), old = next.get(name);
    next.set(name, { project: name, step: ev.step || '', round: ev.round || old?.round || p.currentRound || '', since: Date.now(), from: r(ev.edge.from), to: r(ev.edge.to), level: lv === 'auto' ? 'medium' : lv, text: (ev as { text?: string }).text });
    patch({ steps: next });
    sharedNote(name, `${stepWord(ev.step || '')} step started${ev.round ? ' · ' + ev.round : ''}`);
  } else if (ev.type === 'round') {
    const o = shared.steps.get(name); if (!o) return;
    const n = new Map(shared.steps); n.set(name, { ...o, round: ev.round || o.round }); patch({ steps: n });
  } else if (ev.type === 'end') {
    if (!shared.steps.has(name)) return;
    const n = new Map(shared.steps); n.delete(name); patch({ steps: n });
  }
}
export function sharedMarkStarted(name: string, level: string) { levels.set(name, level); patch({ mine: new Set(shared.mine).add(name) }); }
export function sharedMarkEnded(name: string) {
  if (!shared.mine.has(name)) return;
  const n = new Set(shared.mine); n.delete(name); patch({ mine: n });
}
export function sharedExit(r: RunExit) {
  const name = String(r.project || '');
  if (shared.steps.has(name)) { const n = new Map(shared.steps); n.delete(name); patch({ steps: n }); }
  sharedMarkEnded(name);
  sharedNote(name, r.error ? `Failed to run: ${String(r.error)}` : r.stopped ? 'Stopped (forced)' : r.code === 0 ? 'Run finished OK' : r.code === 4 ? 'Stopped by you at a safe point' : `Run ended (exit ${String(r.code)})`);
}
let wasLive = false;
function wireStore() {
  if (storeWired) return;
  storeWired = true;
  join(bus.line, (m) => {
    const name = m.project || '';
    if (!name) return;
    applyRunEvent(m.event, name);
    const line = String(m.line || '');
    if (/^(Parked|Left): /.test(line)) sharedNote(name, line.slice(0, 140));
  });
  join(bus.exit, sharedExit);
  // Runs started outside the dashboard: the log tail cannot tell projects apart, so only one lock is followed.
  join(bus.live, ({ events = [], locks = [] }) => {
    const d = lastData;
    if (!d) return;
    const live = locks.length > 0;
    const p = locks.length === 1 ? d.projects.find((x) => locks.includes((x as { slug?: string }).slug || '')) : undefined;
    if (p && !shared.mine.has(p.name)) for (const ev of events) applyRunEvent(ev, p.name, d);
    if (wasLive && !live) { const n = new Map(shared.steps); for (const k of n.keys()) if (!shared.mine.has(k)) n.delete(k); patch({ steps: n }); }
    wasLive = live;
  });
}
/** A reload that shows a project no longer running drops its stale pulse (unless this window is running it). */
function pruneStale(data: VaultData) {
  let changed = false; const n = new Map(shared.steps);
  for (const k of shared.steps.keys()) {
    const p = findProject(data, k);
    const slot = k === 'General tasks debug' ? 'debug' : k === 'General tasks vault' ? 'vault' : '';   // V1.5.136-1
    if (!shared.mine.has(k) && (!p || !(slot ? p.slots?.[slot] : p.running))) { n.delete(k); changed = true; }
  }
  if (changed) patch({ steps: n });
}

/** V1.5.8-3: a run started in one place is seen by another subscriber, and ends clear it. Returns failures. */
export function selfTest(): string[] {
  const f: string[] = [];
  const saved = { s: shared, d: lastData };
  liveStore.reset();
  const d = { projects: [{ name: 'P', id: 'p:P', running: true, currentRound: 'R1' }], priorities: {} } as unknown as VaultData;
  liveStore.setData(d);
  let seen: Shared | null = null;
  const off = liveStore.subscribe(() => { seen = liveStore.get(); });
  sharedMarkStarted('P', 'high');
  applyRunEvent({ type: 'step', step: 'build', edge: { from: 'Assistant', to: '{project}' } }, 'P', d);
  if (!seen || !(seen as Shared).mine.has('P') || !(seen as Shared).steps.has('P')) f.push('a started run is not visible to another subscriber');
  sharedExit({ project: 'P', code: 0 } as RunExit);
  if (liveStore.get().steps.has('P') || liveStore.get().mine.has('P')) f.push('an ended run is not cleared');
  off(); liveStore.reset(); shared = saved.s; lastData = saved.d;
  return f;
}

export function useLive(hooks: LiveHooks) {
  const [data, setData] = useState<VaultData | null>(lastData);
  const [error, setError] = useState('');
  const [snap, setSnap] = useState<Shared>(shared);
  const hooksRef = useRef(hooks); hooksRef.current = hooks;

  const load = useCallback(async () => {
    try {
      const d = await api.loadVault();
      if (isVault(d)) { lastData = d; setData(d); setError(''); pruneStale(d); return; }
      const msg = d && typeof d === 'object' ? (d as VaultData).error : '';
      setError(msg || 'Could not read the vault (open this view inside the dashboard window).');
    } catch (e) { setError(String((e as Error).message || e)); }
  }, []);

  useEffect(() => {
    wire(); wireStore();
    setSnap(shared);
    const off = liveStore.subscribe(() => setSnap(shared));
    void load();
    let t: ReturnType<typeof setTimeout> | undefined;
    let lastWasLive = false;
    const offVault = onVaultChange(() => { clearTimeout(t); t = setTimeout(() => void load(), DEBOUNCE_MS); }, load);
    const offExit = join(bus.exit, (r) => { hooksRef.current.onExit?.(r); void load(); });
    const offLive = join(bus.live, ({ locks = [] }) => {
      const live = locks.length > 0;
      if (lastWasLive && !live) void load();
      lastWasLive = live;
    });
    return () => { clearTimeout(t); off(); offVault(); offExit(); offLive(); };
  }, [load]);

  const note = useCallback((project: string, text: string) => sharedNote(project, text), []);
  const markStarted = useCallback((name: string, level: string) => { wireStore(); sharedMarkStarted(name, level); }, []);
  const markEnded = useCallback((name: string) => sharedMarkEnded(name), []);

  return { data, error, steps: snap.steps, feed: snap.feed, mine: snap.mine, note, markStarted, markEnded, reload: load };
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
