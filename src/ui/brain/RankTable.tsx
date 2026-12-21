// V1.3.14: the ranked table under the brain. Roles (by share of this week's estimated usage) and Skills (by runs this
// week), search, expandable rows, click linking with the brain both ways, and "Suggest a change" which only appends a
// line to Handoffs.md for the Project Manager (brain:suggest); it never edits a role or skill note.
import { useEffect, useRef, useState } from 'react';
import { FileText, Puzzle } from 'lucide-react';
import type { BrainRole, BrainSkill, BrainUsage } from '../api';
import { Segmented } from '../components/Segmented';
import { Button } from '../components/Button';
import { RoleIcon } from '../components/RoleIcon';
import { initials, primaryRoles } from './scene';

export type Tab = 'roles' | 'skills';
interface Props {
  tab: Tab; onTab: (t: Tab) => void; q: string; onQ: (q: string) => void;
  roles: BrainRole[]; skills: BrainSkill[]; usage: BrainUsage | null; colorOf: (project: string) => string;
  sel: string | null; onSelect: (id: string) => void; onHover: (id: string | null) => void;
  canSuggest: boolean; onSuggest: (target: string, kind: 'role' | 'skill', text: string) => Promise<string | null>;
}

function Suggest({ target, kind, onSuggest }: { target: string; kind: 'role' | 'skill'; onSuggest: Props['onSuggest'] }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  return (
    <div className="br-sug" onClick={(e) => e.stopPropagation()}>
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label={`Suggest a change to ${target}`}
        placeholder={`What should change about ${target}? It goes to the Project Manager on Handoffs.`} />
      <div className="flex flex-col gap-1">
        <Button variant="primary" disabled={busy || !text.trim()} onClick={() => {
          setBusy(true); setErr('');
          void onSuggest(target, kind, text).then((e) => { setBusy(false); if (e) setErr(e); else setText(''); });
        }}>Send</Button>
        {err && <span className="text-[11.5px]" style={{ color: '#F29A94' }}>{err}</span>}
      </div>
    </div>
  );
}

export function RankTable(p: Props) {
  const body = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => {
    const row = body.current?.querySelector('.br-row.sel');
    if (row) row.scrollIntoView({ block: 'nearest', behavior: document.body.classList.contains('reduce') ? 'auto' : 'smooth' });
  }, [p.sel, p.tab]);
  const q = p.q.trim().toLowerCase();
  const U = p.usage, hasUsage = !!U && U.reports > 0;
  const row = (id: string, i: number, hit: boolean) => ({
    'data-id': id, style: { animationDelay: `${i * 35}ms`, display: hit ? undefined : 'none' },
    className: `br-row ${p.sel === id ? 'sel' : ''}`,
    onClick: () => p.onSelect(id), onPointerEnter: () => p.onHover(id), onPointerLeave: () => p.onHover(null),
  });
  const suggestBtn = (id: string) => p.canSuggest
    ? <Button title="Adds a line to Handoffs.md for the Project Manager" onClick={(e) => { e.stopPropagation(); if (p.sel !== id) p.onSelect(id); setAsking(asking === id ? null : id); }}>Suggest a change</Button>
    : <span title="Only on the PC" />;

  let rows;
  if (p.tab === 'roles') {
    const list = p.roles.map((r) => ({ r, u: U?.roles[r.n] })).sort((a, b) => (b.u?.pct || 0) - (a.u?.pct || 0) || a.r.n.localeCompare(b.r.n));
    const mx = Math.max(1, ...list.map((x) => x.u?.pct || 0));
    rows = list.map(({ r, u }, i) => {
      const id = 'r:' + r.n, hit = !q || `${r.n} ${r.d} ${r.sk}`.toLowerCase().includes(q);
      const top = p.skills.filter((k) => k.src === 'Vault' && (primaryRoles(k, p.roles)[0] === r.n || k.by.includes(r.n))).slice(0, 3);
      const parts = Object.entries(u?.split || {}).sort((a, b) => b[1] - a[1]);
      return (
        <div key={id} {...row(id, i, hit)}>
          <div className="rk">{i + 1}</div>
          <RoleIcon className="br-ic" role={r.n} size={30} fallback={initials(r.n)} />
          <div className="nm"><b>{r.n}</b><span>{r.kind}{r.me ? ' · ' + r.me : ''}</span></div>
          <div className="us" title={u ? `About $${u.usd} of this week's estimated $${U!.totalUsd}` : 'No finished round used this role this week'}>
            <div className="ub"><div className="f" style={{ width: `${((u?.pct || 0) / mx) * 100}%` }}>{parts.map(([pr, s]) => <i key={pr} style={{ flex: s, background: p.colorOf(pr) }} />)}</div></div>
            <span>{u ? `${u.pct}%` : '—'}</span>
          </div>
          <div className="tk3" title="The skill this role uses most"><em>Top skill</em>{top.slice(0, 1).map((k) => <span key={k.n}>{k.n}</span>)}{!top.length && <span>—</span>}</div>
          {suggestBtn(id)}
          {p.sel === id && (
            <div className="more" onClick={(e) => e.stopPropagation()}>
              <p>{r.d}</p>
              {parts.length > 0 && <><h4>Project split (est.)</h4><p>{parts.map(([pr, s]) => `${pr} ${Math.round(s * 100)}%`).join(' · ')}</p></>}
              {r.sk && <><h4>Skills it uses</h4><p>{r.sk}</p></>}
              {r.rules.length > 0 && <><h4>Key rules</h4><ul>{r.rules.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {r.hands.length > 0 && <><h4>Hands off to</h4><ul>{r.hands.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {asking === id && <Suggest target={r.n} kind="role" onSuggest={p.onSuggest} />}
            </div>
          )}
        </div>
      );
    });
  } else {
    const list = p.skills.map((k) => ({ k, s: U?.skills[k.n], rs: primaryRoles(k, p.roles) })).sort((a, b) => (b.s?.runs || 0) - (a.s?.runs || 0) || a.k.n.localeCompare(b.k.n));
    const mx = Math.max(1, ...list.map((x) => x.s?.runs || 0));
    rows = list.map(({ k, s, rs }, i) => {
      const id = 's:' + k.n, hit = !q || `${k.n} ${k.d} ${k.by}`.toLowerCase().includes(q);
      const by = Object.entries(s?.by || {}).sort((a, b) => b[1] - a[1]), tot = by.reduce((a, b) => a + b[1], 0);
      const top = by.length ? by.map(([n, c]) => ({ n, pct: Math.round((c / tot) * 100) })) : rs.map((n) => ({ n, pct: null as number | null }));
      return (
        <div key={id} {...row(id, i, hit)}>
          <div className="rk">{i + 1}</div>
          <div className="br-ic">{k.src === 'Plugin' ? <Puzzle size={16} strokeWidth={1.7} /> : <FileText size={16} strokeWidth={1.7} />}</div>
          <div className="nm"><b>{k.n}</b><span>{k.src}</span></div>
          <div className="us" title={s ? `${s.runs} "Skill:" lines in this week's reports` : 'No report named this skill this week'}>
            <div className="ub"><div className="f" style={{ width: `${((s?.runs || 0) / mx) * 100}%` }}><i style={{ flex: 1, background: '#fff', opacity: 0.8 }} /></div></div>
            <span>{s ? s.runs : '—'}</span>
          </div>
          <div className="tk3">{top.slice(0, 3).map((t, j) => <span key={t.n}>{j === 0 ? <><b>{t.n}</b>{t.pct != null ? ` ${t.pct}%` : ''}</> : t.n}</span>)}</div>
          {k.src === 'Vault' ? suggestBtn(id) : <span />}
          {p.sel === id && (
            <div className="more" onClick={(e) => e.stopPropagation()}>
              <p>{k.d}</p>
              {k.steps.length > 0 && <><h4>Steps</h4><ol>{k.steps.map((x) => <li key={x}>{x}</li>)}</ol></>}
              <h4>Used by</h4><p>{k.by}</p>
              {asking === id && <Suggest target={k.n} kind="skill" onSuggest={p.onSuggest} />}
            </div>
          )}
        </div>
      );
    });
  }

  return (
    <div className="br-table glass">
      <div className="br-th">
        <div className="br-tabs"><Segmented<Tab> ariaLabel="Table" value={p.tab} onChange={p.onTab}
          options={[{ value: 'roles', label: `Roles (${p.roles.length})` }, { value: 'skills', label: `Skills (${p.skills.length})` }]} /></div>
        <input data-qa="safe" value={p.q} onChange={(e) => p.onQ(e.target.value)} placeholder="Search" autoComplete="off" aria-label="Search roles and skills" />
        <span className="hint hide-narrow">Click a row or a node to link them.</span>
        <span className="est" title="From the cost and Skill: lines of this week's Round Reports, and the Usage Log">
          {hasUsage ? `Estimates from ${U!.reports} report${U!.reports === 1 ? '' : 's'} this week${U!.weekly != null ? ` · week ${U!.weekly}% used` : ''}` : 'Usage estimates'}
        </span>
      </div>
      {!hasUsage && <div className="br-empty">No finished round this week yet, so there is no usage to rank. The numbers fill in after the next round report.</div>}
      {p.tab === 'roles' && <div className="br-head"><span /><span /><span>Role</span><span>Usage this week (est.)</span><span>Top skill</span><span /></div>}
      {p.tab === 'skills' && <div className="br-head"><span /><span /><span>Skill</span><span>Runs this week</span><span>Most used by</span><span /></div>}
      <div className="br-body" ref={body}>{rows}</div>
    </div>
  );
}
