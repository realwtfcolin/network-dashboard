// V1.5.61: ONE shared refresh for the whole dashboard (top-bar button, F5, Ctrl+R; later the nightly check or a finished round).
// It re-runs every loader the views registered (onVaultChange / onRefresh in graph/useLive.ts) and lets each update its own state
// in place: no window reload, so the tab, scroll position and any open pop-up stay. It only reads; it never starts, stops or changes a round.
import { useSyncExternalStore } from 'react';
import { runRefreshers } from './graph/useLive';
import { checkBuild, reloadForNewBuild } from './appbuild';   // V1.5.76

export interface RefreshState { phase: 'idle' | 'running' | 'done' | 'error'; at: number; error: string; note?: string }
let state: RefreshState = { phase: 'idle', at: 0, error: '' };
const subs = new Set<() => void>();
const set = (s: RefreshState) => { state = s; subs.forEach((f) => f()); };
let flight: Promise<void> | null = null;   // a second call while one runs joins it: no double loads
let clearT: ReturnType<typeof setTimeout> | undefined;
const MIN_MS = 700;   // the icon spins long enough to be seen

/** Re-read everything. Resolves when done; the outcome is in useRefresh(). Safe to call from anywhere. */
export function refreshAll(): Promise<void> {
  if (flight) return flight;
  clearTimeout(clearT);
  set({ phase: 'running', at: Date.now(), error: '' });
  const t0 = Date.now();
  flight = (async () => {
    let failed = 0, first = '';
    try {
      const res = await runRefreshers();
      for (const r of res) if (r.status === 'rejected') { failed++; if (!first) first = String((r.reason as Error)?.message || r.reason); }
    } catch (e) { failed++; first = String((e as Error)?.message || e); }
    // V1.5.76: a newer UI build on disk than the one this window loaded: say so, then reload the window (the open tab is kept). Otherwise: data-only refresh as before.
    let newer = false;
    // V1.5.138-1: when the app's own code changed too, a reloaded UI would not match the old main process: keep it and ask for a restart.
    if (!failed) { try { const b = await checkBuild(); const mainChanged = b.mainChanged; newer = b.newer && !mainChanged; } catch { /* data refresh stands */ } } else { void checkBuild(); }
    const wait = MIN_MS - (Date.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    set(failed ? { phase: 'error', at: Date.now(), error: `Refresh failed for ${failed} part${failed === 1 ? '' : 's'}${first ? `: ${first.slice(0, 120)}` : ''}` } : { phase: 'done', at: Date.now(), error: '' });
    if (newer && !failed) { set({ phase: 'done', at: Date.now(), error: '', note: 'Loaded new build' }); await new Promise((r) => setTimeout(r, 450)); await reloadForNewBuild(); }
    clearT = setTimeout(() => { if (state.phase === 'done') set({ ...state, phase: 'idle' }); }, 3500);   // errors stay until the next try
    flight = null;
  })();
  return flight;
}

export const getRefreshState = () => state;
export function useRefresh(): RefreshState {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
}
