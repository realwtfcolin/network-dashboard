// V1.5.82: ONE place that decides how an on-screen notification behaves. Two levels (Colin, 2026-12-21):
//  info    general notifications ("Loaded new build", "Run all: 2 running together", a stopped run): fade away on their own after a few seconds (pause while the mouse is over them); still closable.
//  urgent  anything that needs him or went wrong (a decision, an Allow/Decline, a failed, parked or refused action, an error, "Restart to update", usage at its limit): stays until he acts or closes it, and looks different.
// Callers never pick the level: a plain toast text is classified here, a run notice has a kind (stopped = info; ok / needs / failed = urgent).
export type Level = 'info' | 'urgent';
export const INFO_MS = 5000;

const URGENT = /\b(could not|couldn'?t|can'?t|cannot|failed|failure|errors?|denied|refused|blocked|needs? (you|colin|your)|permission|allow or decline|parked|nothing changed|not written|restart to update|restart the dashboard|stopped by colin|partial round|usage (is )?(at|near)|limit reached|ended \(exit)\b/i;
/** The level of a plain toast text. */
export const severityOf = (text: string): Level => (URGENT.test(String(text || '')) ? 'urgent' : 'info');
/** The level of a run notice by its kind. */
export const levelOfKind = (kind: 'ok' | 'needs' | 'stopped' | 'failed' | string): Level => (kind === 'ok' || kind === 'needs' || kind === 'failed' ? 'urgent' : 'info');   // V1.5.157: a completed run stays too
/** Milliseconds until a notification goes by itself; 0 = stays until acted on or closed. */
export const fadeMs = (level: Level, infoMs = INFO_MS): number => (level === 'urgent' ? 0 : infoMs);

export function selfTest(): string[] {
  const f: string[] = [];
  const urgent = ['Could not start Clip N Farm: no answer', 'The Hive: push failed: x', 'Nothing changed: A run is going', 'Owner Inbox summary not written: x', 'Restart to update', 'Stop requested for The Hive. A partial round may exist; check the project', 'Network Dashboard: ended (exit 3)', 'Clip N Farm: failed to run', 'Needs you: allow npm run lint'];
  const info = ['Loaded new build', 'Run round started: Clip N Farm', 'Run all: 2 running together', 'Dry run started: The Hive', 'Updated just now', 'Debugging tasks started', 'Pause cleared: The Hive', 'Auto run on: General tasks run one after another', 'V1.5.74 removed from the queue', 'Clip N Farm: finished OK'];
  for (const t of urgent) if (severityOf(t) !== 'urgent') f.push('must be urgent: ' + t);
  for (const t of info) if (severityOf(t) !== 'info') f.push('must fade: ' + t);
  if (levelOfKind('needs') !== 'urgent' || levelOfKind('failed') !== 'urgent' || levelOfKind('ok') !== 'urgent' || levelOfKind('stopped') !== 'info') f.push('notice kinds');
  if (fadeMs('urgent') !== 0 || fadeMs('info') <= 0) f.push('urgent stays, info fades');
  return f;
}
