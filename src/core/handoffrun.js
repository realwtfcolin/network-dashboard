'use strict';
// "Run <Role>" on an Open handoff: builds the General task text and decides if the button is allowed.
// Works in Node and in the renderer (no requires). The task goes through the existing Tasks.md append path.
(function (root) {
  const one = (s) => String(s || '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Returns { role, text } or null when the handoff goes to Colin or has no role.
  function handoffTask(h, hubLink) {
    const role = one(h && h.to);
    if (!role || /^colin$/i.test(role)) return null;
    if (h && h.needsColin) return null;   // V1.2.23: a line waiting for Colin's decision belongs to the Owner Inbox, no Run button
    const body = one((h && (h.summary || h.text)) || '');
    if (!body) return null;
    return { role, text: `Handle this open handoff from ${one(h.from) || 'a role'}: ${body.slice(0, 300)} (see ${hubLink || '[[Handoffs]]'})` };
  }

  // runs: [{ project, role? }] of lanes running now. Blocked while the General tasks lane or that role is running.
  function canRun(role, runs) {
    const list = Array.isArray(runs) ? runs : [];
    return !list.some((r) => r && (r.project === 'General tasks' || (role && r.role === role)));
  }

  function selfTest() {
    const f = [];
    const t = handoffTask({ from: 'Builder', to: 'Vault Librarian', text: 'Add a lesson | about X' });
    if (!t || t.role !== 'Vault Librarian' || !/\[\[Handoffs\]\]/.test(t.text) || /\|/.test(t.text)) f.push('normal role');
    if (handoffTask({ from: 'Builder', to: 'Colin', text: 'x' }) !== null) f.push('Colin-addressed not null');
    if (handoffTask({ from: 'Builder', to: '', text: 'x' }) !== null) f.push('missing role not null');
    if (handoffTask({ from: 'Vault Librarian', to: 'Project Manager', text: 'x', needsColin: true }) !== null) f.push('needs-Colin not null');
    if (!canRun('Builder', [])) f.push('idle blocked');
    if (canRun('Builder', [{ project: 'General tasks' }])) f.push('general lane not blocking');
    if (canRun('Builder', [{ project: 'Clip N Farm', role: 'Builder' }])) f.push('busy role not blocking');
    if (!canRun('Builder', [{ project: 'Clip N Farm', role: 'Project Manager' }])) f.push('other role blocking');
    return f;
  }

  const api = { handoffTask, canRun, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HandoffRun = api;
})(typeof window !== 'undefined' ? window : globalThis);
