'use strict';
// V1.2.56-2: close handled handoffs. A handoff is handled when (a) its line already says DONE / APPROVED, or
// (b) the General task queued for it (marker "[hq <kind> <key>]") finished OK in Tasks.md. Handled lines move
// from ## Open to ## Done in Handoffs.md, text word for word (handoffsEdit.closeLines). Plain Node, no Electron.
const fs = require('fs');
const edit = require('./handoffsEdit');
const HQ = require('./hqueue');

// Keys of tasks that finished OK: lines under "## Done" that carry a marker and an "| OK" result.
function okKeys(tasksText) {
  const m = String(tasksText || '').replace(/\r\n/g, '\n').match(/^## Done[^\n]*\n([\s\S]*)$/m);
  const keys = new Set();
  if (!m) return keys;
  for (const l of m[1].split('\n')) {
    const k = l.match(/\[hq (?:lesson|change|finding|note) ([a-z0-9]+)\]/);
    if (k && /\|\s*OK\b/.test(l)) keys.add(k[1]);
  }
  return keys;
}

// Pure: new Handoffs.md text for the given Tasks.md text. Returns { text, moved }.
function closeHandled(handoffsText, tasksText, dateStr) {
  const keys = okKeys(tasksText);
  const lineRe = /^-\s*(\d{4}-\d{2}-\d{2})\s*\|\s*from\s+(.+?)\s*\|\s*to\s+(.+?)\s*\|\s*([^|]+?)\s*\|\s*(.*)$/;
  const pick = (line) => {
    // V1.2.58-2: never close a needs-Colin line, nor a `to Colin` line without Colin's own Approve/Decline words.
    if (/needs Colin/i.test(line)) return false;
    if (/\|\s*to\s+Colin\s*\|/i.test(line) && !/(APPROVED|Declined) by Colin/.test(line)) return false;
    if (edit.closedStart(line)) return true;   // already says DONE / APPROVED
    const m = line.trim().match(lineRe);
    if (!m || /needs Colin/i.test(m[5]) || /^colin$/i.test(m[3].trim())) return false;
    const h = { from: m[2], to: m[3], text: m[5], tag: /lesson/i.test(m[4]) ? 'lesson' : /change/i.test(m[4]) ? 'change' : /note/i.test(m[4]) ? 'note' : 'finding' };
    return keys.has(HQ.keyOf(h));
  };
  return edit.closeLines(handoffsText, (l) => pick(l), dateStr, '');
}

function selfTest() {
  const f = [];
  const H = '## Open\n- 2026-12-18 | from Builder | to Project Manager | note | DONE 2026-12-18 fine\n- 2026-12-18 | from Builder | to Colin | finding | x. needs Colin\n- 2026-12-18 | from A | to Builder | change | Do the thing\n- 2026-12-18 | from A | to Builder | finding | Not run yet\n\n## Done\n';
  const key = HQ.keyOf({ from: 'A', to: 'Builder', text: 'Do the thing' });
  const T = `## New\n\n## Done\n- 2026-12-18 Handle this open handoff [hq change ${key}] | role: Builder | OK. fine\n- 2026-12-18 x [hq change zzz] | role: Builder | NOT OK, needs Colin.\n`;
  const r = closeHandled(H, T, '2026-12-18');
  const [open, done] = r.text.split('## Done');
  if (r.moved !== 2) f.push('moved ' + r.moved);
  if (/DONE 2026|Do the thing/.test(open) || !/DONE 2026-12-18 fine/.test(done) || !/Do the thing/.test(done)) f.push('handled lines not moved word for word');
  if (!/needs Colin/.test(open) || !/Not run yet/.test(open)) f.push('unhandled line moved');
  if (closeHandled(r.text, T, '2026-12-18').moved !== 0) f.push('second pass moved again');
  if (okKeys('## Done\n- x [hq note abc] | role: B | NOT OK, needs Colin\n').size) f.push('NOT OK counted as OK');
  // V1.2.58-4: a parked line stays `to Colin` and Open; the auto handler never queues or closes it.
  const PK = '- 2026-12-18 | from Builder | to Colin | finding | In short: V9-1 is parked; the queue moved on to none. Details: x needs Colin';
  const PD = '- 2026-12-18 | from Builder | to Colin | finding | DONE 2026-12-18 (PM): stays parked; Colin approved';
  const P = closeHandled(`## Open\n${PK}\n${PD}\n\n## Done\n`, '## Done\n', '2026-12-18');
  if (P.moved !== 0 || !P.text.split('## Done')[0].includes(PK)) f.push('parked or to-Colin line closed without Colin');
  const ph = { status: 'open', from: 'Builder', to: 'Colin', tag: 'finding', text: 'In short: V9-1 is parked. needs Colin', needsColin: true };
  if (HQ.toQueue([ph, { ...ph, to: 'Project Manager' }], '').length) f.push('needs-Colin line queued for a role');
  // V1.2.61-5/7: a Debugger hop closes when its task finished OK; the hop-3 line for Colin never closes on its own, never APPROVED.
  const DT = 'In short: V9-1 parked; hop 1/2. Title: Parked item needs you (V9) Details: denied';
  const dk = HQ.keyOf({ from: 'Builder', to: 'Debugger', text: DT });
  const CL = '- 2026-12-18 | from Debugger | to Colin | change | In short: V9-1 is still parked. Hand step: sign in. needs Colin';
  const C = closeHandled(`## Open\n- 2026-12-18 | from Builder | to Debugger | change | ${DT}\n${CL}\n\n## Done\n`, `## Done\n- x [hq change ${dk}] | role: Debugger | OK. fixed\n`, '2026-12-18');
  if (C.moved !== 1 || !C.text.split('## Done')[1].includes(DT) || !C.text.split('## Done')[0].includes(CL) || /APPROVED/.test(C.text)) f.push('chain hop close');
  return f;
}

// Electron side (main-tasks.js): guarded write of Handoffs.md.
function closeHandledFile(handoffsFile, tasksFile, dateStr) {
  try {
    const { rewrite } = require('../services/safewrite');
    const tasks = fs.existsSync(tasksFile) ? fs.readFileSync(tasksFile, 'utf8') : '';
    let moved = 0;
    const w = rewrite(handoffsFile, (raw) => { const r = closeHandled(raw, tasks, dateStr); moved = r.moved; return r.moved ? r.text : null; });
    return w.ok ? { ok: true, moved } : { ok: false, error: w.error };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

module.exports = { okKeys, closeHandled, closeHandledFile, selfTest };
