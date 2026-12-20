// V1.3.2 (R7c): the Overview. One screen, no page scroll: greeting, a top row (V1.3.5: the Inbox and the Activity
// tickers, src/ui/overview/), then the usage row: two ring gauges, the live chart and Usage per round.
// Live by events only (vault:changed covers usage-live.json and Usage Log.md); the one timer is the 1 s clock.
import { useEffect, useMemo, useState } from 'react';
import { useMotionPrefs } from '../motionPrefs';
import { api, type UsageOverview } from '../api';
import { projectColor } from '../tokens';
import type { LiveStep, VaultData } from '../graph/model';
import { useLive } from '../graph/useLive';
import { useNow, useUsage } from '../usage/hooks';
import { buildView, fmtDur, OTHER, roundBars, visible, type StackPoint } from '../usage/model';
import type { HandoffLine, UpdateItem } from '../api';
import { useFanout } from '../fanout/useFanout';
import { Inbox } from '../overview/Inbox';
import { Activity } from '../overview/Activity';
import { useRuns, useUpdates } from '../overview/hooks';
import { decisionRows } from '../overview/model';
import { OwnerInbox } from '../core';
import '../overview/overview.css';
import { Gauge, type Arc } from '../usage/Gauge';
import { LiveChart, type RangeKey } from '../usage/LiveChart';
import { RoundBars } from '../usage/RoundBars';
import { Greeting } from '../usage/Greeting';
import { TokenCard } from '../usage/TokenCard';
import '../usage/usage.css';

const OTHER_COLOR = '#B8BEC9';
const EMPTY: UsageOverview = { ok: true, points: [], live: null, resets: { five: null, week: null }, roundProject: {}, projects: [] };
const colorOf = (n: string) => (n === OTHER ? OTHER_COLOR : projectColor(n).base);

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
  const { res, error } = useUsage();
  const now = useNow();
  const minute = Math.floor(now / 60e3);
  const running = live.data ? live.data.projects.filter((p) => p.running && !p.general) : [];
  const liveProject = running.length === 1 ? running[0].name : null;
  // Recomputed when data changes and once a minute (window rollover); countdowns use `now` directly.
  const view = useMemo(() => buildView(res || EMPTY, Date.now(), liveProject), [res, minute, liveProject]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rangeKey, setRangeKey] = useState<RangeKey>('five');
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const toggle = (n: string) => setHidden((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });

  // V1.3.5: inbox (Decisions + Updates) and Activity tickers; reloads ride on vault:changed (no polling).
  const handoffs = live.data?.handoffs as HandoffLine[] | undefined;
  const projNames = useMemo(() => (live.data ? live.data.projects.filter((p) => !p.general).map((p) => p.name) : []), [live.data]);
  const { items: realUpdates, clear: clearUpdate } = useUpdates();
  // V1.3.10-4: a finished parallel run shows as one Update (never an approval); clearing saves it like any other.
  const { status: fo } = useFanout();
  const updates = useMemo(() => {
    if (!fo || fo.state !== 'done') return realUpdates;
    const line = fo.merge.result || fo.merge.line || fo.task;
    const item: UpdateItem = { key: `fanout:${fo.startedAt}`, project: 'Parallel workers', file: '', stamp: new Date(fo.endedAt || fo.startedAt).toISOString(), round: `${fo.workers.length} workers`, result: `Merged: ${line}`, ok: true, problem: false, plain: `${fo.workers.length} workers finished and were merged: ${line}` };
    return [item, ...realUpdates.filter((u) => u.key !== item.key)];
  }, [fo, realUpdates]);
  const rawRuns = useRuns(live.data?.projects);
  const pctOf = useMemo(() => {
    const m = new Map<string, number>();
    if (res) for (const r of roundBars((res.points || []).slice().sort((a, b) => a.t - b.t), () => OTHER, 100000).rounds) m.set(r.id, r.pct);
    return m;
  }, [res]);
  const runs = useMemo(() => rawRuns.map((r) => ({ ...r, pct: pctOf.has(r.version) ? pctOf.get(r.version)! : null })), [rawRuns, pctOf]);
  // V1.3.5-5: the greeting counts Decisions only and names the first one (same order as the inbox).
  const needs = useMemo(() => {
    const ds = decisionRows(handoffs, projNames, new Set());
    const first = ds[0] ? OwnerInbox.ownerItems(handoffs).items.find((i) => OwnerInbox.keyOf(i.handoff) === ds[0].key) : undefined;
    return { count: ds.length, first: first ? String(first.title || ds[0].subject).replace(/[.!?…]+$/, '') : '' };
  }, [handoffs, projNames]);

  const f = view.five, w = view.week;
  const hasReading = !!view.last;
  const fiveIn = f.reset != null ? fmtDur(f.reset - now) : null, weekIn = w.reset != null ? fmtDur(w.reset - now) : null;

  return (
    <div className="ov-root">
      <Greeting five={hasReading && f.current ? f.current.total : null} resetIn={fiveIn} needs={needs} step={step} reduce={reduce} />
      <div className="ov-top">
        <Inbox handoffs={handoffs} projects={projNames} updates={updates} clearUpdate={clearUpdate} reduce={reduce} />
        <div className="ov-side">
          <Activity handoffs={handoffs} runs={runs} projects={projNames} reduce={reduce} fanout={fo} />
        </div>
      </div>
      <div className="ov-usage">
        <div className="ov-gauges">
          <Gauge name="5-hour" value={hasReading ? visible(f.current, hidden) : null} arcs={arcsOf(f.current, view.names, hidden)} resetIn={fiveIn} reduce={reduce} />
          <Gauge name="Weekly" value={hasReading ? visible(w.current, hidden) : null} arcs={arcsOf(w.current, view.names, hidden)} resetIn={weekIn} reduce={reduce} />
        </div>
        <LiveChart r={rangeKey === 'five' ? f : w} rangeKey={rangeKey} onRange={setRangeKey} names={view.names} colorOf={colorOf}
          hidden={hidden} onToggle={toggle} now={now} last={view.last} reduce={reduce} />
        <div className="ov-right">
          <RoundBars rounds={view.rounds} avg={view.avg} colorOf={colorOf} reduce={reduce} />
          <TokenCard colorOf={colorOf} />
        </div>
      </div>
      {error && !res && <div className="ov-err">{error}</div>}
    </div>
  );
}
