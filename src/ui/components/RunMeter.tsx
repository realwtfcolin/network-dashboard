// V1.3.19: the completion meter above the run bar: how far along the current round or task is, and how long it has taken.
// It is an estimate: elapsed time against the usual length of this project's last rounds (Run Log), held back by the phase
// reached. Shown only while the target project is running; takes the project color like the dock.
import { useEffect, useState, type CSSProperties } from 'react';
import { clock, estimate, quietOf, useActivity, usualMinutes } from '../runprogress';
import { goTo } from '../nav';
import liveMod from '../../core/livelevel.js';
import { Bolts } from './Bolts';
import { RunStepper } from './RunStepper';
import stepsMod from '../../core/runsteps.js';
import './runmeter.css';

export function RunMeter({ project, accent, reduce, auto, stopping, caption }: { project: string | undefined; accent: CSSProperties; reduce: boolean; auto: boolean; stopping?: boolean; caption?: string }) {
  const { progress } = useActivity();
  const p = project ? progress.get(project) : undefined;
  const [usual, setUsual] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { let on = true; if (project && p) void usualMinutes(project, p.role).then((m) => { if (on) setUsual(m); }); return () => { on = false; }; }, [project, !!p]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!p) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [!!p]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p || !project) return null;
  const e = estimate(p, usual, now);
  const liveLv = liveMod.liveLevel('auto', !p.approx, p.effort);   // V1.5.31: shown as "Builder (⚡⚡)"; null when idle or unknown
  const liveTxt = liveMod.liveText(liveLv, p.step, p.round);   // word form, tooltip only
  const pct = Math.round(e.frac * 100);
  const where = stopping ? 'Stopping' : p.approx ? 'Running' : e.where || 'Running';   // V1.4.5: a stop replaces the stage; V1.5.70: always the OPEN stage (Delegated to <role> while it runs)
  const usualM = e.usualMs ? Math.max(1, Math.round(e.usualMs / 60000)) : 0;
  const text = !e.known ? `${clock(e.elapsedMs)} so far (no estimate yet)` : e.over ? `${clock(e.elapsedMs)} so far, taking longer than usual (about ${usualM}m)` : `${clock(e.elapsedMs)} of about ${usualM}m`;
  const q = quietOf(p, now);
  return (
    <div className={`run-meter glass${reduce ? ' instant' : ''}`} style={accent} role="progressbar" aria-label={`${project} progress (estimate)`}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={e.known ? pct : undefined} aria-valuetext={e.known ? `${pct} percent, ${text}` : text}>
      <div className="rm-top">
        <span className="rm-name">{auto ? 'Auto · ' : ''}{p.round ? p.round : project}</span>
        {liveTxt && <span className="rm-live" title={`The level this step is running on: ${liveTxt}`}><i className="seg-livedot" />{liveMod.stepRole(p.step, p.round)} <Bolts level={liveLv} /></span>}
        <span className="rm-time">{where} · {text}</span>
        <b className="rm-pct" title={e.known ? undefined : 'No estimate yet: there are not enough finished runs of this kind'}>{e.known ? `${pct}%` : '…'}</b>
      </div>
      {q.quiet && <div className="rm-quiet" role="status">No activity for {Math.floor(q.ms / 60000)}m <button type="button" className="rm-log" onClick={() => goTo('Admin')}>Open log</button></div>}
      {!p.approx && p.stages.length > 0 && <RunStepper stages={p.stages} now={now} usualMs={e.usualMs ?? 12 * 60000} stopping={stopping} kind={stepsMod.typeOfRun(p.stages, p.role, p.task)} />}
      {(p.approx || !p.stages.length) && <div className="rm-track"><div className={`rm-fill${e.over ? ' over' : ''}`} style={{ width: `${pct}%` }} /></div>}
      {caption && <div className="rm-cap" title={caption}>{caption}</div>}{/* V1.5.20: the Auto run caption lives here, not in the dock */}
    </div>
  );
}
