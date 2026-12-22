// V1.5.61: the top-bar Refresh button (circular arrow). Spins and is disabled while it runs; "Updated just now" fades after.
// F5 and Ctrl+R do the same (Ctrl+R and F5 come from the main window as `window:refreshKey`, so the window never reloads).
import { useEffect, type CSSProperties } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../api';
import { refreshAll, useRefresh } from '../refresh';
import { checkBuild, useRestartNeeded } from '../appbuild';

const NO_DRAG = { WebkitAppRegion: 'no-drag' } as CSSProperties;

export function RefreshButton() {
  const s = useRefresh();
  const busy = s.phase === 'running';
  const restart = useRestartNeeded();   // V1.5.76: the app's own code changed since it started
  useEffect(() => { const first = setTimeout(() => { void checkBuild(); }, 2500), every = setInterval(() => { void checkBuild(); }, 60000); return () => { clearTimeout(first); clearInterval(every); }; }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const ctrlR = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'r';
      if (e.key === 'F5' || ctrlR) { e.preventDefault(); void refreshAll(); }
    };
    window.addEventListener('keydown', key);
    api.onRefreshKey(() => { void refreshAll(); });
    return () => window.removeEventListener('keydown', key);
  }, []);
  const tip = busy ? 'Refreshing…' : 'Refresh (F5)';
  return (
    <div className="refresh-wrap" style={NO_DRAG}>
      <span className={`refresh-note ${s.phase === 'done' ? 'on' : ''} ${s.phase === 'error' ? 'err' : ''}`} role="status" aria-live="polite">
        {s.phase === 'done' ? s.note || 'Updated just now' : s.phase === 'error' ? s.error : ''}
      </span>
      {restart && <button type="button" className="refresh-restart" title="The app's own code changed since it started. Click to close and reopen the Network Dashboard." onClick={() => { void api.restartApp(); }}>Restart to update</button>}
      <button type="button" className={`nav-btn refresh-btn ${busy ? 'spin' : ''}`} style={{ width: 34, height: 34 }} data-tip={tip} title={tip} aria-label="Refresh" disabled={busy} aria-busy={busy}
        onClick={() => { void refreshAll(); }}>
        <span className="relative z-[1]"><RefreshCw size={17} strokeWidth={1.7} /></span>
      </button>
    </div>
  );
}
