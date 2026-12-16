'use strict';
// Queue view (R5z36): when one role has work from more than one running project, one is active and the rest wait.
// Works in Node and in the renderer (window.RoleQueue).
(() => {
  // runs: [{ project, role, since }] (since = start time in ms, earlier goes first; ties by project name).
  // Returns { "<role>": { active: "<project>", queued: ["<project>", ...] } } only for roles with more than one project.
  function queueForRole(runs) {
    const by = new Map();
    for (const r of Array.isArray(runs) ? runs : []) {
      if (!r || !r.role || !r.project) continue;
      if (!by.has(r.role)) by.set(r.role, new Map());
      const m = by.get(r.role), t = Number.isFinite(r.since) ? r.since : 0;
      if (!m.has(r.project) || t < m.get(r.project)) m.set(r.project, t);
    }
    const out = {};
    for (const [role, m] of by) {
      if (m.size < 2) continue;
      const order = [...m.entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[0]);
      out[role] = { active: order[0], queued: order.slice(1) };
    }
    return out;
  }
  function isQueued(q, role, project) { return !!(q && q[role] && q[role].queued.includes(project)); }
  function selfTest() {
    const f = [];
    if (Object.keys(queueForRole([{ project: 'A', role: 'Builder', since: 1 }])).length) f.push('one project should have no queue');
    if (Object.keys(queueForRole(null)).length || Object.keys(queueForRole([{}])).length) f.push('bad input');
    const two = [{ project: 'B', role: 'Builder', since: 20 }, { project: 'A', role: 'Builder', since: 10 }];
    const q = queueForRole(two);
    if (!q.Builder || q.Builder.active !== 'A' || q.Builder.queued.join() !== 'B') f.push('two projects on one role');
    const after = queueForRole([two[0]]);
    if (Object.keys(after).length) f.push('hand-over: one project left means no queue');
    const three = queueForRole([{ project: 'C', role: 'Builder', since: 30 }, ...two]);
    if (three.Builder.queued.join() !== 'B,C') f.push('queue order');
    const diff = queueForRole([{ project: 'A', role: 'Builder', since: 1 }, { project: 'B', role: 'QA Reviewer', since: 2 }]);
    if (Object.keys(diff).length) f.push('different roles must not clash');
    if (!isQueued(q, 'Builder', 'B') || isQueued(q, 'Builder', 'A') || isQueued(q, 'X', 'A')) f.push('isQueued');
    const tie = queueForRole([{ project: 'Z', role: 'R', since: 5 }, { project: 'Y', role: 'R', since: 5 }]);
    if (tie.R.active !== 'Y') f.push('tie by name');
    return f;
  }
  const Q = { queueForRole, isQueued, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = Q;
  else window.RoleQueue = Q;
})();
