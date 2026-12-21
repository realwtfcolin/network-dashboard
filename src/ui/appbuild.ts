// V1.5.76: Refresh shows the latest build. The window knows which build it loaded (the module script name in its own page); main knows which build is on disk now.
// When they differ, Refresh reloads the whole window (after refreshing the data) and keeps the open tab. Also: has the app's own (main process) code changed since launch?
import { useSyncExternalStore } from 'react';
import { api } from './api';
import { saveViewForReload } from './nav';

/** The build this window loaded, e.g. "index-BYr9rBUi.js"; '' under the dev server or a plain browser (never reloads). */
export function loadedBuild(): string {
  try {
    const s = document.querySelector('script[type="module"][src*="index-"]') as HTMLScriptElement | null;
    const m = s && /(index-[A-Za-z0-9_-]+\.js)/.exec(s.getAttribute('src') || '');
    return m ? m[1] : '';
  } catch { return ''; }
}

let restart = false;
const subs = new Set<() => void>();
export const useRestartNeeded = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => restart);

/** Ask main. newer = a newer UI build is on disk. Updates the "Restart to update" flag. Never throws. */
export async function checkBuild(): Promise<{ newer: boolean; mainChanged: boolean }> {
  try {
    const s = await api.appStatus();
    if (!s || !s.ok) return { newer: false, mainChanged: restart };
    if (s.mainChanged !== restart) { restart = s.mainChanged; subs.forEach((f) => f()); }
    const mine = loadedBuild();
    return { newer: !!mine && !!s.uiBuild && s.uiBuild !== mine, mainChanged: s.mainChanged };
  } catch { return { newer: false, mainChanged: restart }; }
}

/** Reload the whole window from the built UI, keeping the open tab. */
export async function reloadForNewBuild(): Promise<void> {
  saveViewForReload();
  const r = await api.reloadWindow();
  if (!r || !r.ok) { try { location.reload(); } catch { /* nothing more to try */ } }
}
