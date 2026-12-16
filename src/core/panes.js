'use strict';
// Pure helpers for the split console (R5z19): group the shared line buffer by project, decide which panes to show.
(() => {
  // lines: [{ t, project }]; names: project names to build panes for. Returns { <name>: [lines] }.
  function splitByProject(lines, names) {
    const out = {};
    for (const n of names || []) out[n] = [];
    for (const l of lines || []) if (l && l.project && Object.prototype.hasOwnProperty.call(out, l.project)) out[l.project].push(l);
    return out;
  }
  // state: Map-like object { name: { end: null|ms, closed: bool } }; returns names to show: running, or ended less than keepMs ago and not closed.
  function visiblePanes(state, now, keepMs) {
    const names = [];
    for (const n of Object.keys(state || {})) {
      const s = state[n];
      if (!s || s.closed) continue;
      if (s.end == null || now - s.end < keepMs) names.push(n);
    }
    return names;
  }
  // Elapsed text "m:ss" from ms.
  function clock(ms) {
    const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  function selfTest() {
    const f = [];
    const lines = [{ t: 'a', project: 'A' }, { t: 'b', project: 'B' }, { t: 'c', project: 'A' }, { t: 'x', project: null }, { t: 'y', project: 'Z' }];
    const r = splitByProject(lines, ['A', 'B', 'C']);
    if (r.A.length !== 2 || r.B.length !== 1 || r.C.length !== 0 || r.Z) f.push('splitByProject grouping');
    if (Object.keys(splitByProject(null, null)).length) f.push('splitByProject empty');
    const st = { A: { end: null }, B: { end: 1000 }, C: { end: 1000, closed: true }, D: { end: 0 } };
    const v = visiblePanes(st, 20000, 30000).sort().join();
    if (v !== 'A,B,D') f.push('visiblePanes keep: ' + v);
    if (visiblePanes(st, 40000, 30000).sort().join() !== 'A') f.push('visiblePanes expire');
    if (clock(65000) !== '1:05' || clock(-5) !== '0:00' || clock('x') !== '0:00') f.push('clock');
    return f;
  }
  const P = { splitByProject, visiblePanes, clock, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else window.Panes = P;
})();
