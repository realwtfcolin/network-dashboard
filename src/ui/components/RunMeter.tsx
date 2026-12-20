// V1.3.19: the completion meter above the run bar: how far along the current round or task is, and how long it has taken.
// It is an estimate: elapsed time against the usual length of this project's last rounds (Run Log), held back by the phase
// reached. Shown only while the target project is running; takes the project color like the dock.
import { useEffect, useState, type CSSProperties } from 'react';
import { PHASE_LABELS, clock, estimate, useActivity, usualMinutes } from '../runprogress';
import liveMod from '../../core/livelevel.js';
import { Bolts } from './Bolts';
import { RunStepper } from './RunStepper';
import './runmeter.css';

export function RunMeter({ project, accent, reduce, auto, stopping, caption }: { project: string | undefined; accent: CSSProperties; reduce: boolean; auto: boolean; stopping?: boolean; caption?: string }) {
  const { progress } = useActivity();
  const p = project ? progress.get(project) : undefined;
  const [usual, setUsual] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { let on = true; if (project && p) void usualMinutes(project).then((m) => { if (on) setUsual(m); }); return () => { on = false; }; }, [project, !!p]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!p) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [!!p]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p || !project) return null;
  const e = estimate(p, usual, now);
  const liveLv = liveMod.liveLevel('auto', !p.approx, p.effort);   // V1.5.31: shown as "Builder (⚡⚡)"; null when idle or unknown
  const liveTxt = liveMod.liveText(liveLv, p.step, p.round);   // word form, tooltip only
  const pct = Math.round(e.frac * 100);
  const where = stopping ? 'Stopping' : p.approx ? 'Running' : PHASE_LABELS[e.phase];   // V1.4.5: a stop in progress replaces the phase
  const text = e.over ? `${clock(e.elapsedMs)} so far, ${clock(e.elapsedMs - e.usualMs)} over the usual ${Math.round(e.usualMs / 60000)}m` : `${clock(e.elapsedMs)} of about ${Math.round(e.usualMs / 60000)}m${e.known ? '' : ' (no history yet)'}`;
  return (
    <div className={`run-meter glass${reduce ? ' instant' : ''}`} style={accent} role="progressbar" aria-label={`${project} progress (estimate)`}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${pct} percent, ${text}`}>
      <div className="rm-top">
        <span className="rm-name">{auto ? 'Auto · ' : ''}{p.round ? p.round : project}</span>
        {liveTxt && <span className="rm-live" title={`The level this step is running on: ${liveTxt}`}><i className="seg-livedot" />{liveMod.stepRole(p.step, p.round)} <Bolts level={liveLv} /></span>}
        <span className="rm-time">{where} · {text}</span>
        <b className="rm-pct">{pct}%</b>
      </div>
      {!p.approx && p.stages.length > 0 && <RunStepper stages={p.stages} now={now} usualMs={e.usualMs} stopping={stopping} />}
      {(p.approx || !p.stages.length) && <div className="rm-track"><div className={`rm-fill${e.over ? ' over' : ''}`} style={{ width: `${pct}%` }} /></div>}
      {caption && <div className="rm-cap" title={caption}>{caption}</div>}{/* V1.5.20: the Auto run caption lives here, not in the dock */}
    </div>
  );
}
