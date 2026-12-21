// V1.3.11: Reports tab (V1.5.34: shown in Admin > History > Round reports, no longer in the sidebar). Left: Round Reports and Archive reports across projects (newest first) with filters and search;
// right: the reader. Live by events only (`vault:changed`, debounced); new reports slide in (not on the first load).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { api, isRemote, type ReportItem } from '../api';
import { Glass } from '../components/Glass';
import { Segmented } from '../components/Segmented';
import { onVaultChange } from '../graph/useLive';
import { projectColor } from '../tokens';
import { onJump, takeJump } from '../admin/jump';
import { ReportReader } from '../reports/ReportReader';
import { ResultIcon } from '../reports/ResultIcon';
import '../reports/reports.css';

type Result = 'all' | 'pass' | 'fail';
const timeOf = (stamp: string) => stamp.slice(11);
const dayOf = (stamp: string) => stamp.slice(0, 10);

export function Reports() {
  const [items, setItems] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState('');
  const [sel, setSel] = useState(takeJump);   // V1.3.15: Admin > History can open a report here
  useEffect(() => onJump(() => setSel(takeJump())), []);   // V1.5.34: a jump while the reader is already open
  const [project, setProject] = useState('All');
  const [result, setResult] = useState<Result>('all');
  const [q, setQ] = useState('');
  const seen = useRef<Set<string> | null>(null);
  const fresh = useRef<Set<string>>(new Set());

  const load = useCallback(() => {
    api.reportsAll().then((r) => {
      if (!r) { setError(isRemote ? 'Reports can only be read on the PC.' : 'Reports are not available here.'); setItems([]); return; }
      if (!r.ok) { setError(r.error); return; }
      setError('');
      if (seen.current) for (const it of r.items) if (!seen.current.has(it.key)) fresh.current.add(it.key);
      seen.current = new Set(r.items.map((i) => i.key));
      setItems(r.items);
    }).catch(() => setError('Could not read the reports.'));
  }, []);
  useEffect(() => {
    load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(load, 500); }, load);
    return () => { clearTimeout(t); off(); };
  }, [load]);

  const projects = useMemo(() => ['All', ...Array.from(new Set((items || []).map((i) => i.project))).sort()], [items]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (items || []).filter((i) => (project === 'All' || i.project === project)
      && (result === 'all' || (result === 'pass' ? i.ok && !i.problem : !(i.ok && !i.problem)))
      && (!s || `${i.project} ${i.round} ${i.stamp} ${i.result} ${i.plain}`.toLowerCase().includes(s)));
  }, [items, project, result, q]);
  const current = shown.find((i) => i.key === sel) || shown[0] || null;

  return (
    <div className="rp-root">
      <Glass className="rp-panel" aria-label="Reports list">
        <div className="rp-tools">
          <div className="rp-scroll-x">
            <Segmented<string> ariaLabel="Project" value={project} onChange={setProject} options={projects.map((p) => ({ value: p, label: p }))} />
          </div>
          <Segmented<Result> ariaLabel="Result" value={result} onChange={setResult} options={[
            { value: 'all', label: 'All' }, { value: 'pass', label: 'Passed', title: 'Rounds that finished' }, { value: 'fail', label: 'Not passed', title: 'Failed or stopped' },
          ]} />
          <input data-qa="safe" className="rp-search" type="search" placeholder="Search reports" aria-label="Search reports" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="rp-list">
          {error && <div className="rp-empty" style={{ color: 'var(--error)' }}>{error}</div>}
          {!error && items && !shown.length && <div className="rp-empty">{items.length ? 'No report matches.' : 'No reports yet.'}</div>}
          {shown.map((it) => {
            const c = projectColor(it.project), isNew = fresh.current.has(it.key);
            return (
              <motion.button
                key={it.key} type="button" className={`rp-row ${current && current.key === it.key ? 'on' : ''}`}
                initial={isNew ? { opacity: 0, x: -14 } : false} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3 }}
                onClick={() => setSel(it.key)} aria-pressed={!!current && current.key === it.key}
              >
                <ResultIcon item={it} />
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="rp-meta"><span className="rp-dot" style={{ background: c.base }} />{it.project}{it.round && <span>· {it.round}</span>}<span>· {dayOf(it.stamp)} {timeOf(it.stamp)}</span>{it.archived && <span className="rp-tag">Archive</span>}</span>
                  <span className="rp-sum">{it.plain || it.result || 'No summary.'}</span>
                </span>
              </motion.button>
            );
          })}
        </div>
      </Glass>
      <ReportReader item={current} />
    </div>
  );
}
