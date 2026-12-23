// Top bar chip: `5h X% · week Y%`, live from the shared usage context (usage-live.json via vault:changed).
import { useMemo } from 'react';
import { Clock } from 'lucide-react';
import { Chip } from '../components/Chip';
import { useMotionPrefs } from '../motionPrefs';
import { goTo } from '../nav';
import { useUsageCtx } from './UsageProvider';
import { useCountUp } from './hooks';
import { buildView } from './model';
import { ago } from './UsageStatus';
import type { UsageOverview } from '../api';

const EMPTY: UsageOverview = { ok: true, points: [], live: null, resets: { five: null, week: null }, roundProject: {}, projects: [] };
const level = (n: number | null) => (n == null ? undefined : n >= 90 ? 'var(--error)' : n >= 70 ? 'var(--p-amber)' : undefined);

function Num({ n, reduce }: { n: number | null; reduce: boolean }) {
  const v = useCountUp(n ?? 0, reduce, 600);
  return <span style={{ color: level(n) ?? 'var(--text)', fontWeight: 700, fontSize: '1.1em', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{n == null ? '—' : Math.round(v)}%</span>;
}

const LABEL = { color: 'var(--muted)', fontWeight: 400, fontSize: '0.85em', lineHeight: 1 };
const PAIR = { display: 'inline-flex', gap: 3, alignItems: 'baseline' };

export function TopUsage() {
  const { res, error, now } = useUsageCtx();
  const { reduce } = useMotionPrefs();
  const minute = Math.floor(now / 60e3);
  const view = useMemo(() => buildView(res || EMPTY, Date.now(), null), [res, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  const st = res?.state || 'none';
  const none = (!!error && !res) || st === 'error' || !view.last;
  const five = none ? null : view.five.current?.total ?? null;
  const week = none ? null : view.week.current?.total ?? null;
  const stale = st === 'stale';
  const via = res?.live?.source === 'headless run' ? 'taken by a run' : 'from the open Claude Code session';
  const title = error ? `Could not refresh usage: ${error}`
    : st === 'error' ? (res?.liveError || 'usage-live.json cannot be read')
    : res?.lastUpdated ? `Last reading ${ago(now - res.lastUpdated)} (${via}). It refreshes when any run starts or ends.`
    : 'No reading yet. The next run (or an open Claude Code session) takes one.';
  return (
    <Chip onClick={() => goTo('Overview')} title={title}>
      <span style={{ opacity: stale ? 0.6 : 1, display: 'inline-flex', gap: 9, alignItems: 'center' }}>
        <span style={PAIR}><span style={LABEL}>5h</span><Num n={five} reduce={reduce} /></span>
        <span aria-hidden="true" style={{ width: 1, height: 12, background: 'var(--line)' }} />
        <span style={PAIR}><span style={LABEL}>week</span><Num n={week} reduce={reduce} /></span>
        {stale && <Clock size={12} aria-label="stale" />}
      </span>
    </Chip>
  );
}
