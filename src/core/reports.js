'use strict';
// Lists a project's Round Reports (plain Node). Newest first by the date and time in the file name.
const fs = require('fs');
const path = require('path');

const NAME_RE = /^Round Report (\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})\.md$/;

function firstSentence(t, max) {
  const s = String(t || '').trim();
  const m = s.match(/^.*?[.!?](?=\s|$)/);
  let out = m ? m[0] : s;
  if (out.length > max) out = out.slice(0, max).trimEnd();
  return out;
}

function listReports(projectDir, limit = 50, sub = '') {
  const rd = path.join(projectDir, 'notes', 'Reports', sub);
  let names = [];
  try { names = fs.readdirSync(rd); } catch { return []; }
  const rows = [];
  for (const file of names) {
    const m = file.match(NAME_RE);
    if (!m) continue;
    let t = '';
    try { t = fs.readFileSync(fullTextPath(path.join(rd, file)), 'utf8'); } catch { continue; }
    const result = (t.match(/\*\*Result:\*\*\s*(.+)/) || [, ''])[1].trim();
    rows.push({
      file, stamp: `${m[1]} ${m[2]}:${m[3]}`, sortKey: `${m[1]} ${m[2]}${m[3]}`,
      round: (t.match(/^###\s+[^:\n]*:\s*Builder (\S+)/m) || [, ''])[1],
      result, ok: /^OK/i.test(result), problem: require('./failreport').isRealProblem(t), debug: require('./debugfix').wantsDebug(t),
      cost: (t.match(/\*\*Estimated cost:\*\*\s*(\$[\d.,]+)/) || [, ''])[1],
      summary: firstSentence(result, 140),
      changes: require('./recentchanges').extractChanges(t),
    });
  }
  rows.sort((a, b) => (a.sortKey < b.sortKey ? 1 : a.sortKey > b.sortKey ? -1 : 0));
  const out = rows.slice(0, limit).map(({ sortKey, text, ...r }) => r);
  if (out[0]) try { out[0].text = fs.readFileSync(fullTextPath(path.join(rd, out[0].file)), 'utf8'); } catch { /* newest report text, for the run summary */ }
  return out;
}

// V1.5.38: a report with a "(raw)" pair is parsed from the raw half (the main file is the short summary). Old reports read themselves.
function fullTextPath(p) {
  const r = path.join(path.dirname(p), require('./reportsummary').rawNameOf(path.basename(p)));
  return fs.existsSync(r) ? r : p;
}

// Safe file name check for opening: no path parts, must be a .md file.
function isSafeReportName(n) {
  return typeof n === 'string' && n.endsWith('.md') && !/[\\/]|\.\./.test(n) && !/[\r\n"]/.test(n);
}

function selfTest() {
  const fails = [];
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-'));
  try {
    const rd = path.join(dir, 'notes', 'Reports');
    fs.mkdirSync(rd, { recursive: true });
    fs.writeFileSync(path.join(rd, 'Round Report 2026-12-15 2300.md'), '**Result:** STOPPED. Failed.\n');
    fs.writeFileSync(path.join(rd, 'Round Report 2026-12-16 0143.md'), '### x: Builder R4\n**Result:** OK. Finished 1 round(s).\n**Estimated cost:** $0.48\n');
    fs.writeFileSync(path.join(rd, 'junk.md'), 'nothing');
    fs.writeFileSync(path.join(rd, 'Round Report 2026-12-14 0900.md'), '');
    fs.writeFileSync(path.join(rd, 'Round Report 2026-12-15 2300 (raw).md'), '**Result:** STOPPED. Failed.\n');   // V1.5.38: the raw half is not listed
    const l = listReports(dir);
    if (fullTextPath(path.join(rd, 'Round Report 2026-12-15 2300.md')) !== path.join(rd, 'Round Report 2026-12-15 2300 (raw).md')) fails.push('fullTextPath must pick the raw half');
    if (l.length !== 3) fails.push('expected 3 reports, got ' + l.length);
    else {
      if (l[0].stamp !== '2026-12-16 01:43' || l[2].stamp !== '2026-12-14 09:00') fails.push('order wrong');
      if (!l[0].ok || l[0].round !== 'R4' || l[0].cost !== '$0.48' || l[0].summary !== 'OK.') fails.push('fields wrong');
      if (l[1].ok) fails.push('STOPPED should not be ok');
      if (l[2].result !== '') fails.push('malformed file should have empty result');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  if (listReports(path.join(os.tmpdir(), 'no-such-dir-xyz')).length) fails.push('missing dir should be empty');
  if (isSafeReportName('../a.md') || isSafeReportName('a/b.md') || isSafeReportName('a.txt') || !isSafeReportName('Round Report 2026-12-16 0143.md')) fails.push('isSafeReportName wrong');
  return fails;
}

module.exports = { listReports, isSafeReportName, fullTextPath, selfTest };
