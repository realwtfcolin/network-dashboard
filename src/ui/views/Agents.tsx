// V1.6.0-2: the Agents tab (notes/Agents Tab Design.md): account limits across the top, then a status board.
// Actions: the existing Stop, in a card's side panel, and V1.6.15's Start of a queued card with a chosen Standby agent.
// V1.6.8-1: the list of every agent sits left, next to the sidebar, at full window height (App.tsx's #ag-side slot);
// the account box and the framed board are right of the divider. On a phone everything stacks.
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Bot } from 'lucide-react';
import { api } from '../api';
import { onVaultChange } from '../graph/useLive';
import { useUsageCtx } from '../usage/UsageProvider';
import { roundBars } from '../usage/model';
import { Bolts } from '../components/Bolts';
import { AccountStrip } from '../agents/AccountStrip';
import { AgentBadge, AgentCard, agentAccent, agentColor } from '../agents/AgentCard';
import { AgentGroups } from '../agents/AgentUsage';
import { UsageBar } from '../agents/UsageBar';
import { AgentPanel } from '../agents/AgentPanel';
import liveMod from '../../core/livelevel.js';
import { COLUMNS, type Board, type Card, type RosterRole } from '../agents/model';
import { useSplit } from '../components/useSplit';
import { useStart } from '../agents/useStart';
import '../brain/brain.css';
import '../agents/agents.css';

const POLL_MS = 5000;   // the live logs do not raise vault:changed
const PHONE = '(max-width: 759px)';

export function Agents() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);   // V1.6.12-3: the highlighted card and row
  const pick = (key: string) => { setSel(key); setOpen(key); };
  const [roles, setRoles] = useState<RosterRole[]>([]);
  const { res, now } = useUsageCtx();
  // The split's share is the part right of the divider; 326px is the list's minimum plus the 86px of sidebar and margin.
  const split = useSplit('nd.agents.main', 0.76, 0.55, 0.85, { minFirst: 326 });
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const q = window.matchMedia(PHONE), on = () => setPhone(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  useLayoutEffect(() => {
    split.box.current = document.querySelector<HTMLDivElement>('.app-shell');
    setSlot(document.getElementById('ag-side'));
  }, [split.box]);
  useLayoutEffect(() => { slot?.style.setProperty('--ag-share', String(1 - split.frac)); }, [slot, split.frac]);
  // V1.6.8-2: each round's estimated share of a 5-hour window, from the Usage Log points.
  const rounds = useMemo(() => (res ? roundBars(res.points || [], (label, p) => p?.project || res.roundProject[label] || '', 100000, res.live?.fiveResets ?? res.resets.five).rounds : []), [res]);
  const usageOf = (c: Card) => rounds.find((r) => r.id === c.round && r.project === c.project)?.pct ?? null;
  const load = useCallback(async () => {
    const r = (await api.agentsBoard().catch((e) => ({ ok: false, error: String(e) }))) as (Board & { ok: boolean; error?: string }) | null;
    if (r && r.ok) { setBoard(r); setError(''); } else setError(r?.error || 'The agents board is not available here.');
    const list = (await api.agentsList().catch(() => null)) as { ok?: boolean; roles?: RosterRole[] } | null;
    if (list?.ok && list.roles) setRoles(list.roles);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { void load(); }, POLL_MS);
    const off = onVaultChange(() => { void load(); }, load);
    return () => { clearInterval(t); off(); };
  }, [load]);
  const start = useStart(board, () => { void load(); });
  const all = board ? COLUMNS.flatMap((c) => board[c.key]) : [];
  const name = (c: Card) => c.role || 'Assistant';
  const picked = all.find((c) => c.key === open) || null;
  const icon = <span className="br-ic"><Bot size={18} aria-hidden="true" /></span>;
  const row = (agent: string, key: string | null) => {
    const c = key ? all.find((x) => x.key === key) : undefined;
    if (!c) return (
      <button type="button" key={agent} className={`br-row ag-row${start.agent === agent ? ' ag-picked' : ''}`} style={agentAccent(agent) as CSSProperties} aria-pressed={start.agent === agent} onClick={() => start.pickAgent(agent)}>
        <AgentBadge agent={agent} />{icon}<span className="nm"><b>{agent}</b><span>Standby</span></span>
      </button>
    );
    const role = roles.find((r) => r.title === name(c));
    const model = c.model || role?.model || '', effort = c.effort || role?.effort || '';
    const level = ['Low', 'Medium', 'High'][liveMod.boltsOf(effort) - 1];
    const color = agentColor(c.project);
    return (
      <button type="button" key={agent} className={`br-row ag-row${color ? ' ag-proj' : ''}${sel === c.key ? ' ag-picked' : ''}`} style={{ ...color, ...agentAccent(agent) } as CSSProperties} onClick={() => pick(c.key)}>
        <AgentBadge agent={agent} />{icon}
        <span className="nm">
          <b>{agent}</b>
          <span>{[name(c), model, c.waiting ? 'waiting' : ''].filter(Boolean).join(' · ')}</span>
          <span>{level ? <><Bolts level={effort} /> {level} effort</> : 'effort unknown'}</span>
          <span>{[c.project, [c.round, c.title || c.detail.job || c.step].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    );
  };
  const list = (
    <aside className="br-table glass ag-list" aria-label="Agents">
      <div className="br-th"><h2>Agents</h2></div>
      <div className="br-body">
        <AgentGroups board={board} row={(a) => row(a.name, a.key)} onChanged={() => { void load(); }} />
      </div>
    </aside>
  );
  return (
    <div className="ag-root">
      <AccountStrip />
      {board?.usageTables && <UsageBar counts={board.counts || {}} tables={board.usageTables} />}
      {error && <p className="ag-error" role="alert">{error}</p>}
      <div className="glass ag-frame">
        {board && !all.length && <p className="ag-empty">No agents running.</p>}
        <div className="ag-board">
          {COLUMNS.map((col) => (
            <section key={col.key} className="ag-col" aria-label={col.title}>
              <h2>{col.title} <span>{board?.[col.key].length ?? 0}</span></h2>
              {board?.[col.key].map((c) => {
                const role = roles.find((r) => r.title === name(c));
                const choosing = col.key === 'queued' && !!start.agent;
                const card = <AgentCard key={c.key} card={c} now={now} model={c.model || role?.model || ''} effort={c.effort || role?.effort || ''} usage={usageOf(c)}
                  running={col.key === 'running' || col.key === 'review'} picked={choosing ? start.card === c.key : sel === c.key}
                  onOpen={() => (choosing ? start.pickCard(c.key) : pick(c.key))} />;
                return choosing && start.card === c.key ? <div key={c.key} className="ag-startbox">{card}{start.button(c)}</div> : card;
              })}
            </section>
          ))}
        </div>
      </div>
      {phone ? list : slot && createPortal(<>
        {list}
        <div className="br-grip" {...split.grip} aria-label="Resize the agent list" />
      </>, slot)}
      {start.extras}
      <AgentPanel card={picked} onClose={() => setOpen(null)} onStopped={() => { void load(); }} />
    </div>
  );
}
