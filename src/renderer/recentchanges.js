'use strict';
// Recent changes: pure helpers (no DOM). extractChanges pulls the Done items and Changed lines out of a Round Report;
// groupRecent groups them by round and time, newest first. Window.RecentChanges in the renderer; required by src/core/recentchanges.js for selfTest.
(() => {
  const clean = (s) => String(s || '').replace(/`/g, '').replace(/\*\*/g, '').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b || a).replace(/\s+/g, ' ').trim();
  const cap = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

  function extractChanges(reportText, perReport = 4) {
    const out = [];
    const add = (s) => { const t = cap(clean(s), 140); if (t && !out.includes(t) && out.length < perReport) out.push(t); };
    const lines = String(reportText || '').split(/\r?\n/);
    let inDone = false;
    for (const ln of lines) {
      const head = ln.match(/^#{2,4}\s+(.*)$/);
      if (head) { inDone = /^(done|changed|what changed)\b/i.test(head[1].trim()); continue; }
      const m = ln.match(/^\s*[-*]\s+\*\*(?:Change|Changed|Done)[^*]*\*\*:?\s*(.+)$/i);
      if (m) { add(m[1]); continue; }
      if (inDone) { const b = ln.match(/^\s*[-*]\s+(.+)$/); if (b) add(b[1]); }
    }
    if (!out.length) { // fallback: first sentence of the first OK Builder step
      const i = lines.findIndex((l) => /^###\s+OK:\s+Builder\b/i.test(l));
      if (i >= 0) {
        for (let j = i + 1; j < lines.length && !/^#{1,3}\s/.test(lines[j]); j++) {
          if (lines[j].trim()) { const s = clean(lines[j]); const f = (s.match(/^.*?[.!?](?=\s|$)/) || [s])[0]; add(f); break; }
        }
      }
    }
    return out;
  }

  // reports: [{ file, stamp 'YYYY-MM-DD HH:MM', round, project?, changes: [] }]. Returns [{ round, stamp, project, lines }], newest first.
  function groupRecent(reports, max = 10) {
    const rows = (Array.isArray(reports) ? reports : []).filter((r) => r && Array.isArray(r.changes) && r.changes.length)
      .slice().sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
    const groups = [];
    let n = 0;
    for (const r of rows) {
      if (n >= max) break;
      const lines = r.changes.slice(0, max - n);
      n += lines.length;
      groups.push({ round: r.round || 'N/A', stamp: r.stamp || '', project: r.project || '', lines });
    }
    return groups;
  }

  function selfTest() {
    const f = [];
    const t = '## Steps\n### OK: Builder R5z31\nIntro sentence here. More.\n\n- **Change:** I deleted the `<h2>` from `index.html`.\n- **TWEAKS.md:** x\n- **Done:** second thing\n';
    const c = extractChanges(t);
    if (c.length !== 2 || c[0] !== 'I deleted the <h2> from index.html.') f.push('extract change lines: ' + JSON.stringify(c));
    const d = extractChanges('## Done\n- one\n- two\n## Other\n- no\n');
    if (d.join('|') !== 'one|two') f.push('extract Done section: ' + JSON.stringify(d));
    const fb = extractChanges('### OK: Builder R1\nR1 is done. Rest.\n');
    if (fb.join('|') !== 'R1 is done.') f.push('fallback: ' + JSON.stringify(fb));
    if (extractChanges('').length || extractChanges(null).length) f.push('empty');
    const g = groupRecent([
      { stamp: '2026-12-15 10:00', round: 'R1', changes: ['a'] },
      { stamp: '2026-12-16 10:00', round: 'R2', changes: ['b', 'c'] },
      { stamp: '2026-12-17 10:00', round: 'R3', changes: [] },
    ], 2);
    if (g.length !== 1 || g[0].round !== 'R2' || g[0].lines.length !== 2) f.push('group: ' + JSON.stringify(g));
    if (groupRecent(null).length) f.push('group null');
    return f;
  }

  const R = { extractChanges, groupRecent, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = R;
  else window.RecentChanges = R;
})();
