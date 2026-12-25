// V1.6.8-2: project colour, the role's avatar, model, effort in words and bolts, and the job's estimated usage.
import type { CSSProperties } from 'react';
import { RunRing } from '../projects/RunRing';
import { RoleIcon } from '../components/RoleIcon';
import { Bolts } from '../components/Bolts';
import { useMotionPrefs } from '../motionPrefs';
import { fmtDur } from '../usage/model';
import { projectColor } from '../tokens';
import liveMod from '../../core/livelevel.js';
import cfg from '../../core/config.js';
import type { Card } from './model';

// V1.6.14-3: one colour per AI provider (core/config.js); agents of one provider are told apart by their number.
const agentNo = (agent: string) => Number(agent.split(' ').pop()) || 1;
export const agentAccent = (agent: string) => ({ '--a': cfg.CONFIG.AGENT_COLORS[agent.split(' ')[0].toLowerCase()] || cfg.CONFIG.COLORS.agent });
/** The number badge of "Claude 2". */
export function AgentBadge({ agent }: { agent: string }) {
  return <span className="ag-badge" style={agentAccent(agent) as CSSProperties} aria-hidden="true">{agentNo(agent)}</span>;
}

/** A card's or row's project colour; null (neutral) for work with no project. */
export function agentColor(project: string): CSSProperties | null {
  if (!project || project === 'General tasks') return null;
  const c = projectColor(project);
  return { '--c': c.base, '--tint': c.tint, '--ct': c.text } as CSSProperties;
}

export const initials = (title: string) => title.split(' ').map((w) => w[0]).join('').slice(0, 2);

interface Props { card: Card; now: number; model: string; effort: string; usage: number | null; running: boolean; picked: boolean; onOpen: () => void }

export function AgentCard({ card: c, now, model, effort, usage, running, picked, onOpen }: Props) {
  const { reduce } = useMotionPrefs();
  const live = running && !c.waiting;
  const role = c.role || 'Assistant';
  const color = agentColor(c.project);
  const level = ['Low', 'Medium', 'High'][liveMod.boltsOf(effort) - 1];
  return (
    <button type="button" className={`glass pcard ag-card${color ? ' ag-proj' : ''}${live ? ' is-working' : ''}${reduce ? ' still' : ''}${picked ? ' ag-picked' : ''}`} style={{ ...color, ...(c.agent ? agentAccent(c.agent) : null) } as CSSProperties} onClick={onOpen}>
      <RunRing on={live} auto={false} />
      <span className="ag-who">
        <RoleIcon role={role} size={28} className="ag-ic" fallback={initials(role)} />
        <b>{role}</b>{c.waiting && <i className="ag-wait">Waiting</i>}
        {c.agent && <><AgentBadge agent={c.agent} /><span className="ag-muted">{c.agent}</span></>}
      </span>
      {c.project && <span className={color ? 'ag-pname' : undefined}>{c.project}</span>}
      <span className="ag-step">{c.step}</span>
      <span className="ag-muted ag-effort">
        {model && <span>{model}</span>}
        {level ? <span><Bolts level={effort} /> {level} effort</span> : <span>effort unknown</span>}
      </span>
      {usage == null ? <span className="ag-muted">Usage: no data yet</span> : (
        <>
          <span className="ag-muted">{usage < 1 ? 'under 1%' : `${Math.round(usage)}%`} of a 5-hour window, est.</span>
          <span className="ag-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (usage / 12) * 100)}%` }} /></span>
        </>
      )}
      {(c.startedAt || c.fromRole) && (
        <span className="ag-muted ag-head">
          {running && c.startedAt ? <span>{fmtDur(Math.max(0, now - c.startedAt))} elapsed</span> : null}
          {c.fromRole && <span>from {c.fromRole}</span>}
        </span>
      )}
    </button>
  );
}
