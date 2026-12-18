'use strict';
// What is waiting for each role (shown as a small bubble above the role's dot on the graph). Pure; works in Node (selfTest) and the renderer (window.Waiting).
// Count per role = Open handoffs addressed to it; the Project Manager also gets every project's pending changes.
(() => {
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const short = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  // data: { handoffs, projects }. Returns Map(role -> { count, pending, lessons, handoffs, color, items, tip }); roles with 0 are left out.
  function byRole(data) {
    const m = new Map();
    const get = (r) => { if (!m.has(r)) m.set(r, { count: 0, pending: 0, lessons: 0, handoffs: 0, items: [] }); return m.get(r); };
    for (const x of (data && data.handoffs) || []) {
      // V1.2.56-1: same rule as HQueue.open (also loaded in the renderer, so no require here)
      if (x.status !== 'open' || !x.to || x.to === 'Colin' || /^\s*(DONE|APPROVED)\b/.test(String(x.text || ''))) continue;
      const e = get(x.to), isLesson = x.tag === 'lesson' || /lesson/i.test(String(x.type));
      if (isLesson) e.lessons++; else e.handoffs++;
      e.items.push(`${x.from}: ${short(x.summary || x.text || x.type, 70)}`);
    }
    for (const p of (data && data.projects) || []) {
      if (p.general || !(p.inboxNew > 0)) continue;
      const e = get('Project Manager');
      e.pending += p.inboxNew;
      e.items.unshift(`${p.name}: ${plural(p.inboxNew, 'pending change', 'pending changes')}`);
    }
    for (const [role, e] of [...m]) {
      e.count = e.pending + e.lessons + e.handoffs;
      if (!e.count) { m.delete(role); continue; }
      // purple only when everything waiting is a lesson; any mix uses the neutral color
      e.color = e.lessons === e.count ? 'lesson' : 'neutral';
      e.tip = tip(role, e);
    }
    return m;
  }

  function tip(role, e) {
    const parts = [];
    if (e.pending) parts.push(plural(e.pending, 'pending change', 'pending changes'));
    if (e.lessons) parts.push(plural(e.lessons, 'lesson', 'lessons'));
    if (e.handoffs) parts.push(plural(e.handoffs, 'handoff', 'handoffs'));
    return `${e.count} waiting for the ${role}: ${parts.join(', ')}`;
  }

  function selfTest() {
    const f = [];
    const h = (o) => ({ status: 'open', from: 'Builder', to: 'Project Manager', type: 'change', tag: 'change', text: 'Do a thing.', ...o });
    const P = (o) => ({ name: 'X', inboxNew: 0, ...o });
    const m = byRole({ handoffs: [h({}), h({ status: 'done' }), h({ to: 'Vault Librarian', type: 'lesson', tag: 'lesson' }), h({ to: 'Colin' })], projects: [P({ name: 'A', inboxNew: 2 }), P({ name: 'B', inboxNew: 1 }), P({ name: 'G', inboxNew: 9, general: true })] });
    const pm = m.get('Project Manager');
    if (!pm || pm.count !== 4 || pm.pending !== 3 || pm.handoffs !== 1) f.push('PM count includes pending changes');
    if (pm && pm.tip !== '4 waiting for the Project Manager: 3 pending changes, 1 handoff') f.push('PM tooltip: ' + (pm && pm.tip));
    if (pm && pm.color !== 'neutral') f.push('mixed types are neutral');
    const vl = m.get('Vault Librarian');
    if (!vl || vl.count !== 1 || vl.color !== 'lesson' || vl.tip !== '1 waiting for the Vault Librarian: 1 lesson') f.push('Vault Librarian lesson bubble');
    if (m.has('Colin') || m.has('Builder')) f.push('only open items addressed to a role count');
    if (byRole({ handoffs: [], projects: [P({ inboxNew: 0 })] }).size !== 0) f.push('zero count has no bubble');
    if (byRole(null).size !== 0) f.push('null data');
    if (pm && (!pm.items.includes('A: 2 pending changes') || !pm.items.includes('B: 1 pending change') || pm.items.length !== 3)) f.push('items list');
    return f;
  }

  const T = { byRole, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Waiting = T;
})();
