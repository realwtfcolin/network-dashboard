// V1.5.40: one line above the usage row: what the numbers are, how old, and a clear message when they are stale or missing.
import type { UsageOverview } from '../api';

export function ago(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60e3));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.floor(h / 24)} days ago`;
}

export function UsageStatus({ res, error, now, est }: { res: UsageOverview | null; error: string; now: number; est: boolean }) {
  let tone = 'ok', text = '';
  if (error) {
    tone = 'bad';
    text = `Could not refresh usage: ${error}.` + (res ? ' Showing the last data received.' : '');
  } else if (res) {
    const st = res.state || 'none';
    // V1.5.86: every round, task, Vault check and Debugging run refreshes the reading when it starts and when it ends, so say where this one came from.
    const via = res.live?.source === 'headless run' ? ' (taken by a run)' : res.live?.source === 'status line' ? ' (from the open Claude Code session)' : '';
    if (st === 'live' && res.lastUpdated) text = `Updated ${ago(now - res.lastUpdated)}${via}`;
    else if (st === 'stale' && res.lastUpdated) { tone = 'warn'; text = `Stale: last live reading ${ago(now - res.lastUpdated)}${via}. It refreshes when any run starts or ends, or while a Claude Code session is open.`; }
    else if (st === 'error') { tone = 'bad'; text = `${res.liveError || 'usage-live.json cannot be read'}. Showing the Usage Log.`; }
    else { tone = 'warn'; text = 'No live reading yet. Showing the Usage Log' + (est ? ' and estimates' : '') + '. The next run (or an open Claude Code session) takes one.'; }
  } else text = 'Loading usage...';
  return (
    <div className={`ov-ustatus ${tone}`} role="status">
      <b>Plan usage (all Claude apps)</b>
      <span>{text}</span>
      {est && !error && <i className="ov-est">est.</i>}
    </div>
  );
}
