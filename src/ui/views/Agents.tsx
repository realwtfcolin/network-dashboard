// V1.6.0-2: the Agents tab (notes/Agents Tab Design.md): account limits across the top, then a status board. Read-only:
// nothing here starts a run; the only action is the existing Stop, in a card's side panel.
// V1.6.2-1: laid out like Roles & Skills: the board in a framed panel, a list of every agent right of a divider.
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { onVaultChange } from '../graph/useLive';
import { useUsageCtx } from '../usage/UsageProvider';
import { AccountStrip } from '../agents/AccountStrip';
import { AgentCard } from '../agents/AgentCard';
import { AgentPanel } from '../agents/AgentPanel';
import { COLUMNS, type Board, type Card, type RosterRole } from '../agents/model';
import { useSplit } from '../components/useSplit';
import '../brain/brain.css';
import '../agents/agents.css';

const POLL_MS = 5000;   // the live logs do not raise vault:changed

export function Agents() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [roles, setRoles] = useState<RosterRole[]>([]);
  const { now } = useUsageCtx();
  const split = useSplit('nd.agents.split', 0.25, 0.18, 0.45, { minFirst: 420 });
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
  const all = board ? COLUMNS.flatMap((c) => board[c.key]) : [];
  const live = board ? [...board.running, ...board.review] : [];
  const name = (c: Card) => c.role || 'Assistant';
  // Every role (idle ones too), plus any name a live run uses that has no role note.
  const extra = [...new Set(live.map(name))].filter((t) => !roles.some((r) => r.title === t));
  const agents = [...roles, ...extra.map((title): RosterRole => ({ title, purpose: '', model: '', state: 'running' }))].map((r) => {
    const own = live.filter((c) => name(c) === r.title);   // its subagents
    const sent = all.filter((c) => c.fromRole === r.title && name(c) !== r.title);   // its hand-offs
    const status = own.length ? 'running' : r.state === 'queued' ? 'queued' : 'idle';
    const self: Card = { key: `role:${r.title}`, role: r.title, model: r.model, project: '', step: status, startedAt: null, fromRole: '', waiting: false,
      detail: { job: r.purpose, log: [], chain: [], stop: null } };
    return { title: r.title, status, self, subs: [...own, ...sent] };
  });
  const picked = all.find((c) => c.key === open) || agents.find((a) => a.self.key === open)?.self || null;
  const row = (c: Card, title: string, line: string, sub = false) => (
    <button type="button" key={`${title}:${c.key}`} className={`br-row ag-row${sub ? ' ag-sub' : ''}`} onClick={() => setOpen(c.key)}>
      <span className="br-ic">{title.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span>
      <span className="nm"><b>{title}</b><span>{line}</span></span>
    </button>
  );
  return (
    <div className="ag-root">
      <AccountStrip />
      {error && <p className="ag-error" role="alert">{error}</p>}
      <div className="br-wrap ag-split" ref={split.box} style={{ '--br-list': `${split.frac * 100}%` } as CSSProperties}>
        <div className="br-panel glass ag-frame">
          {board && !all.length && <p className="ag-empty">No agents running.</p>}
          <div className="ag-board">
            {COLUMNS.map((col) => (
              <section key={col.key} className="ag-col" aria-label={col.title}>
                <h2>{col.title} <span>{board?.[col.key].length ?? 0}</span></h2>
                {board?.[col.key].map((c) => <AgentCard key={c.key} card={c} now={now} running={col.key === 'running' || col.key === 'review'} onOpen={() => setOpen(c.key)} />)}
              </section>
            ))}
          </div>
        </div>
        <div className="br-grip" {...split.grip} aria-label="Resize the agent list" />
        <aside className="br-table glass" aria-label="Agents">
          <div className="br-th"><h2>Agents</h2></div>
          <div className="br-body">
            {agents.flatMap((a) => [
              row(a.self, a.title, [a.self.model, a.status].filter(Boolean).join(' · ')),
              ...a.subs.map((c) => row(c, name(c), [c.model, c.waiting ? 'waiting' : 'running', c.project].filter(Boolean).join(' · '), true)),
            ])}
          </div>
        </aside>
      </div>
      <AgentPanel card={picked} onClose={() => setOpen(null)} onStopped={() => { void load(); }} />
    </div>
  );
}
