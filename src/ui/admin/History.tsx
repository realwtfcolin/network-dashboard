// V1.3.15: Admin > History. Left: the run timeline (pass/fail icon, version, project, when, usage, link to its report).
// Right: Errors and warnings, every WARN, FAILED, parked and needs-you line of the reports grouped by cause with counts;
// filter by severity, project and date; a group opens the list of its reports. "Open report" opens History > Round reports.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Minus, X } from 'lucide-react';
import { api, isRemote, type AdminGroup, type AdminRun } from '../api';
import { Glass } from '../components/Glass';
import { Segmented } from '../components/Segmented';
import { onVaultChange } from '../graph/useLive';
import { projectColor } from '../tokens';
import { hasJump, jumpToReport, onJump } from './jump';
import { Reports } from '../views/Reports';

type Sev = 'all' | AdminGroup['severity'];
type Range = 'all' | 'day' | 'week';
const SEV_WORD: Record<AdminGroup['severity'], string> = { failed: 'Failed', warn: 'Warning', parked: 'Parked', needs: 'Needs you' };
const SEV_COLOR: Record<AdminGroup['severity'], string> = { failed: 'var(--error)', warn: 'var(--warn)', parked: 'var(--warn)', needs: 'var(--muted)' };
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function RunIcon({ result }: { result: string }) {
  const r = result.toUpperCase();
  const [Icon, color, word] = r === 'OK' ? [Check, 'var(--ok)', 'Passed'] as const : r === 'WARN' ? [Minus, 'var(--warn)', 'Warning'] as const : r === 'FAILED' ? [X, 'var(--error)', 'Failed'] as const : [Minus, 'var(--faint)', 'Unknown'] as const;
  return <span className="rp-ico" title={word} style={{ color, display: 'inline-flex' }}><Icon size={16} strokeWidth={2.4} aria-label={word} /></span>;
}

// V1.5.34: History has two parts: the runs and errors (as before) and the Round reports reader (summaries plus the
// Raw toggle) that was the sidebar Reports tab. "Open report" switches to the reader with that report selected.
type Mode = 'runs' | 'reports';
export function History() {
  const [mode, setMode] = useState<Mode>(() => (hasJump() ? 'reports' : 'runs'));
  useEffect(() => onJump(() => setMode('reports')), []);
  return (
    <div className="ad-hist">
      <div className="ad-tabs"><Segmented<Mode> ariaLabel="History part" value={mode} onChange={setMode} options={[{ value: 'runs', label: 'Runs and errors' }, { value: 'reports', label: 'Round reports' }]} /></div>
      {mode === 'reports' ? <Reports /> : <RunsAndErrors openReport={jumpToReport} />}
    </div>
  );
}

function RunsAndErrors({ openReport }: { openReport: (project: string, file: string, archived: boolean) => void }) {
  const [runs, setRuns] = useState<AdminRun[] | null>(null);
  const [groups, setGroups] = useState<AdminGroup[]>([]);
  const [scanned, setScanned] = useState(0);
  const [error, setError] = useState('');
  const [sev, setSev] = useState<Sev>('all');
  const [project, setProject] = useState('All');
  const [range, setRange] = useState<Range>('all');
  const [open, setOpen] = useState('');

  const load = useCallback(() => {
    api.adminHistory().then((r) => {
      if (!r) { setError(isRemote ? 'History can only be read on the PC.' : 'History is not available here.'); setRuns([]); return; }
      if (!r.ok) { setError(r.error); return; }
      setError(''); setRuns(r.runs); setGroups(r.groups); setScanned(r.reportsScanned);
    }).catch(() => setError('Could not read the history.'));
  }, []);
  useEffect(() => {
    load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(load, 800); }, load);
    return () => { clearTimeout(t); off(); };
  }, [load]);

  const projects = useMemo(() => ['All', ...Array.from(new Set((runs || []).map((r) => r.project))).sort()], [runs]);
  const since = range === 'all' ? '' : dayKey(Date.now() - (range === 'day' ? 1 : 7) * 86400000);
  // A group is shown with only the reports that match the project and date filters; empty groups drop out.
  const shownGroups = useMemo(() => groups.map((g) => {
    const reports = g.reports.filter((x) => (project === 'All' || x.project === project) && (!since || x.stamp.slice(0, 10) >= since));
    return { ...g, reports, count: reports.length ? g.count : 0 };
  }).filter((g) => g.reports.length && (sev === 'all' || g.severity === sev)), [groups, sev, project, since]);
  const shownRuns = useMemo(() => (runs || []).filter((r) => (project === 'All' || r.project === project) && (!since || r.stamp.slice(0, 10) >= since)), [runs, project, since]);

  return (
    <div className="ad-two">
      <Glass className="ad-panel">
        <div className="ad-head"><h2>Runs and rounds</h2><span className="ad-count">{shownRuns.length}</span></div>
        <div className="rp-list">
          {error && <div className="rp-empty" style={{ color: 'var(--error)' }}>{error}</div>}
          {!error && runs && !shownRuns.length && <div className="rp-empty">No runs yet.</div>}
          {shownRuns.map((r, i) => (
            <div key={`${r.project}|${r.stamp}|${r.version}|${i}`} className="rp-row" style={{ cursor: 'default' }}>
              <RunIcon result={r.result} />
              <span style={{ minWidth: 0, flex: 1 }}>
                <span className="rp-meta"><span className="rp-dot" style={{ background: projectColor(r.project).base }} />{r.project}<span>· {r.version !== 'n/a' ? r.version : 'no version'}</span><span>· {r.stamp}</span></span>
                <span className="rp-meta" style={{ marginTop: 3 }}>
                  <span>{r.usage != null ? `usage ${r.usage}%` : r.cost !== 'n/a' ? `cost ${r.cost}` : 'usage n/a'}</span>
                  {r.minutes !== 'n/a' && <span>· {r.minutes} min</span>}
                  {r.file && <button type="button" className="ad-link" onClick={() => openReport(r.project, r.file, false)}>Open report</button>}
                </span>
              </span>
            </div>
          ))}
        </div>
      </Glass>

      <Glass className="ad-panel">
        <div className="ad-head"><h2>Errors and warnings</h2><span className="ad-count">{scanned} reports read</span></div>
        <div className="rp-tools">
          <Segmented<Sev> ariaLabel="Severity" value={sev} onChange={setSev} options={[
            { value: 'all', label: 'All' }, { value: 'failed', label: 'Failed' }, { value: 'warn', label: 'Warnings' }, { value: 'parked', label: 'Parked' }, { value: 'needs', label: 'Needs you' },
          ]} />
          <div className="rp-scroll-x"><Segmented<string> ariaLabel="Project" value={project} onChange={setProject} options={projects.map((p) => ({ value: p, label: p }))} /></div>
          <Segmented<Range> ariaLabel="Date" value={range} onChange={setRange} options={[{ value: 'all', label: 'Any time' }, { value: 'week', label: 'Last 7 days' }, { value: 'day', label: 'Last 24 h' }]} />
        </div>
        <div className="rp-list">
          {!error && runs && !shownGroups.length && <div className="rp-empty">{groups.length ? 'Nothing matches these filters.' : 'No errors or warnings found in the reports.'}</div>}
          {shownGroups.map((g) => (
            <div key={g.key}>
              <button type="button" className={`rp-row ${open === g.key ? 'on' : ''}`} aria-expanded={open === g.key} onClick={() => setOpen(open === g.key ? '' : g.key)}>
                <span className="ad-sev" style={{ color: SEV_COLOR[g.severity] }}>{SEV_WORD[g.severity]}</span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="rp-sum">{g.cause}</span>
                  <span className="rp-meta" style={{ marginTop: 3 }}><span>{g.reports.length} {g.reports.length === 1 ? 'report' : 'reports'}</span><span>· {g.count} {g.count === 1 ? 'line' : 'lines'}</span><span>· last {g.latest.slice(0, 16)}</span></span>
                </span>
              </button>
              {open === g.key && (
                <ul className="ad-sub">
                  {g.reports.map((x) => (
                    <li key={`${x.project}|${x.file}|${x.archived}`}>
                      <span className="rp-dot" style={{ background: projectColor(x.project).base }} />
                      <span style={{ flex: 1 }}>{x.project} · {x.stamp.slice(0, 16)}{x.archived ? ' · Archive' : ''}</span>
                      <button type="button" className="ad-link" onClick={() => openReport(x.project, x.file, x.archived)}>Open report</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </Glass>
    </div>
  );
}
