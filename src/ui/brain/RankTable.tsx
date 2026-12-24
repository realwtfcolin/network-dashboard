// V1.3.14: the ranked table under the brain. Roles (by share of this week's estimated usage) and Skills (by runs this
// week), search, expandable rows and click linking with the brain both ways. Read-only: changes are asked in chat.
// V1.5.154-1: one compact card per entry (icon, name, one meta line; usage only when there is an estimate).
import { useEffect, useRef } from 'react';
import { FileText, Puzzle } from 'lucide-react';
import type { BrainRole, BrainSkill, BrainUsage } from '../api';
import { Segmented } from '../components/Segmented';
import { Bolts } from '../components/Bolts';
import { RoleIcon } from '../components/RoleIcon';
import { initials, primaryRoles } from './scene';

export type Tab = 'roles' | 'skills';
interface Props {
  tab: Tab; onTab: (t: Tab) => void; q: string; onQ: (q: string) => void;
  roles: BrainRole[]; skills: BrainSkill[]; usage: BrainUsage | null; colorOf: (project: string) => string;
  sel: string | null; onSelect: (id: string) => void; onHover: (id: string | null) => void;
}

export function RankTable(p: Props) {
  const body = useRef<HTMLDivElement>(null);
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
  let rows;
  if (p.tab === 'roles') {
    const list = p.roles.map((r) => ({ r, u: U?.roles[r.n] })).sort((a, b) => (b.u?.pct || 0) - (a.u?.pct || 0) || a.r.n.localeCompare(b.r.n));
    const mx = Math.max(1, ...list.map((x) => x.u?.pct || 0));
    rows = list.map(({ r, u }, i) => {
      const id = 'r:' + r.n, hit = !q || `${r.n} ${r.d} ${r.sk}`.toLowerCase().includes(q);
      const top = p.skills.find((k) => k.src === 'Vault' && (primaryRoles(k, p.roles)[0] === r.n || k.by.includes(r.n)));
      const [model, effort] = (r.me || '').split(', ');
      const parts = Object.entries(u?.split || {}).sort((a, b) => b[1] - a[1]);
      return (
        <div key={id} {...row(id, i, hit)}>
          <RoleIcon className="br-ic" role={r.n} size={30} fallback={initials(r.n)} />
          <div className="nm">
            <b title={r.n}>{r.n}</b>
            <span>{r.kind}{model ? ' · ' + model : ''}{effort && <> <Bolts level={effort} /></>}</span>
          </div>
          {u && (
            <div className="us" title={`About $${u.usd} of this week's estimated $${U!.totalUsd}`}>
              <div className="ub"><div className="f" style={{ width: `${(u.pct / mx) * 100}%` }}>{parts.map(([pr, s]) => <i key={pr} style={{ flex: s, background: p.colorOf(pr) }} />)}</div></div>
              <span>{u.pct}%</span>
            </div>
          )}
          {top && <div className="tk3" title={`The skill this role uses most: ${top.n}`}><em>Top skill</em><span>{top.n}</span></div>}
          {p.sel === id && (
            <div className="more" onClick={(e) => e.stopPropagation()}>
              <p>{r.d}</p>
              {parts.length > 0 && <><h4>Project split (est.)</h4><p>{parts.map(([pr, s]) => `${pr} ${Math.round(s * 100)}%`).join(' · ')}</p></>}
              {r.sk && <><h4>Skills it uses</h4><p>{r.sk}</p></>}
              {r.rules.length > 0 && <><h4>Key rules</h4><ul>{r.rules.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {r.hands.length > 0 && <><h4>Hands off to</h4><ul>{r.hands.map((x) => <li key={x}>{x}</li>)}</ul></>}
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
      // main role first (the one that used it most, else the brain's main role), everyone else behind "+N"
      const all = [...top, ...rs.filter((n) => !top.some((t) => t.n === n)).map((n) => ({ n, pct: null as number | null }))];
      const who = all.map((t) => (t.pct != null ? `${t.n} ${t.pct}%` : t.n)).join(', ');
      return (
        <div key={id} {...row(id, i, hit)}>
          <div className="br-ic">{k.src === 'Plugin' ? <Puzzle size={16} strokeWidth={1.7} /> : <FileText size={16} strokeWidth={1.7} />}</div>
          <div className="nm"><b title={k.n}>{k.n}</b><span>{k.src}</span></div>
          {s && (
            <div className="us" title={`${s.runs} "Skill:" lines in this week's reports`}>
              <div className="ub"><div className="f" style={{ width: `${(s.runs / mx) * 100}%` }}><i style={{ flex: 1, background: '#fff', opacity: 0.8 }} /></div></div>
              <span>{s.runs}</span>
            </div>
          )}
          {all.length > 0 && (
            <div className="tk3" title={`Used by ${who}`}>
              <span><b>{all[0].n}</b>{all[0].pct != null ? ` ${all[0].pct}%` : ''}</span>
              {all.length > 1 && <span className="more-n">+{all.length - 1}</span>}
            </div>
          )}
          {p.sel === id && (
            <div className="more" onClick={(e) => e.stopPropagation()}>
              <p>{k.d}</p>
              {k.steps.length > 0 && <><h4>Steps</h4><ol>{k.steps.map((x) => <li key={x}>{x}</li>)}</ol></>}
              <h4>Used by</h4><p>{k.by}</p>
              {top.some((t) => t.pct != null) && <><h4>This week (est.)</h4><p>{who}</p></>}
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
      <div className="br-body" ref={body}>{rows}</div>
    </div>
  );
}
