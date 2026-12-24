// V1.3.2 (R7c): the Overview. One screen, no page scroll: greeting, a top row (V1.3.5: the Inbox and the Activity
// tickers, src/ui/overview/), then the usage row: two ring gauges, the live chart and Usage per round.
// Live by events only (vault:changed covers usage-live.json and Usage Log.md); the one timer is the 1 s clock.
import { useEffect, useMemo, useState } from 'react';
import { useMotionPrefs } from '../motionPrefs';
import { api, type UsageOverview } from '../api';
import { categoryColor } from '../usage/categories';
import type { LiveStep, VaultData } from '../graph/model';
import { useLive } from '../graph/useLive';
import { useRunState } from '../projects/runState';
import { useUsageCtx } from '../usage/UsageProvider';
import { UsageStatus } from '../usage/UsageStatus';
import { buildView, fmtDur, OTHER, roundBars, visible, type StackPoint } from '../usage/model';
import { UNCLEAR } from '../usage/windows';
import type { HandoffLine } from '../api';
import { useFanout } from '../fanout/useFanout';
import { Inbox } from '../overview/Inbox';
import { useInbox } from '../inbox/useInbox';
import { Activity } from '../overview/Activity';
import { useRuns } from '../overview/hooks';
import '../overview/overview.css';
import { Gauge, type Arc } from '../usage/Gauge';
import { LiveChart, type RangeKey } from '../usage/LiveChart';
import { RoundBars } from '../usage/RoundBars';
import { Greeting } from '../usage/Greeting';
import { TokenCard } from '../usage/TokenCard';
import '../usage/usage.css';

const OTHER_COLOR = '#B8BEC9';
const RANGE_KEY = 'nd.usageRange';
const EMPTY: UsageOverview = { ok: true, points: [], live: null, resets: { five: null, week: null }, roundProject: {}, projects: [] };
const colorOf = (n: string) => (n === OTHER || n === UNCLEAR ? OTHER_COLOR : categoryColor(n));

/** The current step, as the Right now panel words it (only while something runs). */
function useStepText(data: VaultData | null, steps: LiveStep[]): string | null {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    if (!steps.length && !data.projects.some((p) => p.running)) { setText(null); return; }
    let live = true;
    const arg = steps.map((s) => ({ project: s.project, step: s.step, round: s.round, since: s.since }));
    api.now(arg.length ? arg : null).then((r) => {
      const x = r as { status?: { text?: string }[] } | null;
      if (live) setText(x && x.status && x.status[0] && x.status[0].text ? String(x.status[0].text) : null);
    }).catch(() => {});
    return () => { live = false; };
  }, [data, steps]);
  return text;
}

const arcsOf = (p: StackPoint | null, names: string[], hidden: Set<string>): Arc[] =>
  p ? names.filter((n) => !hidden.has(n) && (p.parts[n] || 0) > 0).map((n) => ({ name: n, color: colorOf(n), value: p.parts[n] })) : [];

export function Overview() {
  const { reduce: flag } = useMotionPrefs();
  const osReduce = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const reduce = flag || osReduce;
  const live = useLive({});
  const steps = useMemo(() => [...live.steps.values()], [live.steps]);
  const step = useStepText(live.data, steps);
  const { res, error, now } = useUsageCtx();
  const minute = Math.floor(now / 60e3);
  const rs = useRunState(live.data);   // V1.5.138-1
  const running = live.data ? live.data.projects.filter((p) => !p.general && rs.has(p.name)) : [];
  const liveProject = running.length === 1 ? running[0].name : null;
  // Recomputed when data changes and once a minute (window rollover); countdowns use `now` directly.
  const view = useMemo(() => buildView(res || EMPTY, Date.now(), liveProject), [res, minute, liveProject]); // eslint-disable-line react-hooks/exhaustive-deps
  // V1.5.134: the gauges pick what the graph shows; the choice is remembered.
  const [rangeKey, setRangeKey] = useState<RangeKey>(() => { try { return localStorage.getItem(RANGE_KEY) === 'week' ? 'week' : 'five'; } catch { return 'five'; } });
  const pickRange = (k: RangeKey) => { setRangeKey(k); try { localStorage.setItem(RANGE_KEY, k); } catch { /* not remembered */ } };
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const toggle = (n: string) => setHidden((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });

  // V1.5.19: inbox (decisions only) and Activity tickers; reloads ride on vault:changed (no polling).
  const handoffs = live.data?.handoffs as HandoffLine[] | undefined;
  const projNames = useMemo(() => (live.data ? live.data.projects.filter((p) => !p.general).map((p) => p.name) : []), [live.data]);
  const { status: fo } = useFanout();
  const rawRuns = useRuns(live.data?.projects);
  const pctOf = useMemo(() => {
    const m = new Map<string, number>();
    if (res) for (const r of roundBars((res.points || []).slice().sort((a, b) => a.t - b.t), () => OTHER, 100000).rounds) m.set(r.id, r.pct);
    return m;
  }, [res]);
  const runs = useMemo(() => rawRuns.map((r) => ({ ...r, pct: pctOf.has(r.version) ? pctOf.get(r.version)! : null })), [rawRuns, pctOf]);
  // V1.5.34: the greeting counts what the Inbox card shows (items that need Colin) and names the newest one.
  const inbox = useInbox();
  const needs = useMemo(() => {
    const first = inbox.items.find((i) => { const s = inbox.state[i.key]; return !i.usage && !i.thread && !(s && (s.arch ||(s.snooze && s.snooze > inbox.now))); });
    return { count: inbox.counts.total, first: first ? first.subject.replace(/[.!?…]+$/, '') : '' };
  }, [inbox.items, inbox.state, inbox.now, inbox.counts.total]);

  const f = view.five, w = view.week;
  const hasReading = !!view.last;
  const fiveIn = f.reset != null ? fmtDur(f.reset - now) : null, weekIn = w.reset != null ? fmtDur(w.reset - now) : null;

  // V1.5.55: greeting on top; then Inbox (left) and Activity (right of it) in one row; then the usage row:
  // gauges, Usage over time, and Usage per round with Tokens used on the right of the chart.
  return (
    <div className="ov-root">
      <Greeting five={hasReading && f.current ? f.current.total : null} resetIn={fiveIn} needs={needs} step={step} reduce={reduce} />
      <div className="ov-top">
        <Inbox handoffs={handoffs} projects={projNames} reduce={reduce} />
        <Activity handoffs={handoffs} runs={runs} projects={projNames} reduce={reduce} fanout={fo} />
      </div>
      <UsageStatus res={res} error={error} now={now} est={!!view.last && view.last.est && !view.last.live} />
      <div className="ov-usage">
        <div className="ov-gauges">
          <Gauge name="5-hour" value={hasReading ? visible(f.current, hidden) : null} arcs={arcsOf(f.current, view.names, hidden)} resetIn={fiveIn} reduce={reduce} selected={rangeKey === 'five'} onSelect={() => pickRange('five')} />
          <Gauge name="Weekly" value={hasReading ? visible(w.current, hidden) : null} arcs={arcsOf(w.current, view.names, hidden)} resetIn={weekIn} reduce={reduce} selected={rangeKey === 'week'} onSelect={() => pickRange('week')} />
        </div>
        <LiveChart r={rangeKey === 'five' ? f : w} rangeKey={rangeKey} names={view.names} colorOf={colorOf}
          hidden={hidden} onToggle={toggle} now={now} last={view.last} reduce={reduce} />
        <div className="ov-right">
          <RoundBars rounds={view.rounds}colorOf={colorOf} reduce={reduce} />
          <TokenCard colorOf={colorOf} />
        </div>
      </div>
    </div>
  );
}
