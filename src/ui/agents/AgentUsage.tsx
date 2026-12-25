// V1.6.17: the left panel's agent slots per provider (add, remove, connect), which replace the − / + control.
// Rules: core/agentcount.js.
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Bot, Plus, X } from 'lucide-react';
import { api } from '../api';
import { Modal } from '../components/Modal';
import { agentAccent } from './AgentCard';
import type { AgentSlot, Board, UsageRow } from './model';

const MAX = 5, ASK_ABOVE = 3;
const num = (x: number) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
const predict = (r: UsageRow) => `about ${num(r.five)}% of the 5-hour window per hour, ${num(r.hours)} hours until the 90% stop, ${num(r.week)}% of the week per hour (${r.verdict})`;

interface GroupProps { board: Board | null; row: (slot: AgentSlot) => ReactNode; onChanged: () => void }

export function AgentGroups({ board, row, onChanged }: GroupProps) {
  const [ask, setAsk] = useState<{ provider: string; n: number } | null>(null);
  const [note, setNote] = useState<{ provider: string; text: string } | null>(null);
  const change = async (provider: string, what: { add: true } | { remove: number }, confirmed = false) => {
    setAsk(null);
    const r = (await api.agentsCount?.(provider, what, confirmed)) as { ok?: boolean; error?: string } | null | undefined;
    setNote(r?.ok ? null : { provider, text: r?.error || 'Agents can only be added or removed on the PC.' });
    onChanged();
  };
  const predicted = ask && board?.usageTables?.[ask.provider]?.rows.find((r) => r.n === ask.n);
  return (
    <>
      {board?.providers?.map((p) => {
        const have = board.counts?.[p.id] || 0;
        return (
          <section key={p.id} className="ag-group" aria-label={`${p.name} agents`} style={agentAccent(p.name) as CSSProperties}>
            <h3>{p.name}</h3>
            {p.connected ? (
              <>
                {board.agents.filter((a) => a.provider === p.id).map((a) => {
                  const why = a.removed ? 'Removed: goes when its job ends.' : board.lastWhy || '';
                  return (
                    <div key={a.name} className="ag-slot">
                      {row(a)}
                      <button type="button" className="ag-step-btn" aria-label={`Remove ${a.name}`} title={why || `Remove ${a.name}`} disabled={!!why} onClick={() => void change(p.id, { remove: a.n })}><X size={14} aria-hidden="true" /></button>
                      {why && <span className="ag-muted ag-slot-why">{why}</span>}
                    </div>
                  );
                })}
                {have < MAX && (
                  <button type="button" className="ag-ghost" onClick={() => (have + 1 > ASK_ABOVE ? setAsk({ provider: p.id, n: have + 1 }) : void change(p.id, { add: true }))}>
                    <Plus size={16} aria-hidden="true" />Click to add
                  </button>
                )}
              </>
            ) : (
              <button type="button" className="ag-ghost" onClick={() => setNote({ provider: p.id, text: `Connecting ${p.name} is not built yet.` })}>
                <Bot size={16} aria-hidden="true" />Click to connect
              </button>
            )}
            {note?.provider === p.id && <span className="ag-muted" role="status">{note.text}</span>}
          </section>
        );
      })}
      <Modal open={!!ask} onClose={() => setAsk(null)} title={`Run ${ask?.n ?? ''} agents?`}>
        <p>More than {ASK_ABOVE} at once uses your limits faster.{predicted ? ` Predicted: ${predict(predicted)}.` : ''}</p>
        <div className="ag-head">
          <button type="button" className="ag-btn" autoFocus onClick={() => setAsk(null)}>Cancel</button>
          <button type="button" className="ag-btn ag-stop" onClick={() => { if (ask) void change(ask.provider, { add: true }, true); }}>Run {ask?.n} agents</button>
        </div>
      </Modal>
    </>
  );
}

