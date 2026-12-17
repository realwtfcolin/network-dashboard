'use strict';
// V1.0.17: run history. Pure parsing of `notes/History/Run Log.md` lines (written by run-round.mjs), merged with older Round Reports
// that have no log line (missing fields show "n/a"). Newest first; the newest 50 plus moreCount.
// Log line: - date | version | result | role | model | effort | minutes | cost | files | summary
const NA = 'n/a';
const FIELDS = ['date', 'version', 'result', 'role', 'model', 'effort', 'minutes', 'cost', 'files', 'summary'];
const MAX = 50;

function parseLine(line) {
  const m = String(line || '').match(/^\s*-\s+(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\s*\|(.*)$/);
  if (!m) return null;
  const parts = (m[1] + ' |' + m[2]).split('|').map((s) => s.trim());
  if (parts.length < 3) return null;
  const e = {};
  FIELDS.forEach((k, i) => { e[k] = parts[i] ? (k === 'summary' ? parts.slice(i).join(' | ') : parts[i]) : NA; });
  e.result = /^(OK|WARN|FAILED)$/i.test(e.result) ? e.result.toUpperCase() : e.result === NA ? NA : /ok/i.test(e.result) ? 'OK' : /warn/i.test(e.result) ? 'WARN' : 'FAILED';
  e.stamp = e.date.length === 10 ? e.date + ' 00:00' : e.date;
  e.file = '';
  e.logged = true;
  return e;
}
const parseLog = (text) => String(text || '').split(/\r?\n/).map(parseLine).filter(Boolean);

// A Round Report row (from reports.listReports) with no log line: only what the report holds.
function fromReport(r) {
  const res = r.problem ? 'FAILED' : r.ok ? 'OK' : /warn/i.test(r.result || '') ? 'WARN' : r.ok === false ? 'FAILED' : NA;
  return { date: String(r.stamp || '').slice(0, 10), stamp: r.stamp || NA, version: r.round || NA, result: res, role: NA, model: NA, effort: NA, minutes: NA, cost: r.cost || NA, files: NA, summary: r.summary || NA, file: r.file || '', logged: false };
}

// logText: Run Log.md text. reports: listReports rows. A report is skipped when a log line already covers the same minute.
function build(logText, reports) {
  const logged = parseLog(logText);
  const seen = new Set(logged.map((e) => e.stamp));
  const all = logged.slice();
  for (const r of reports || []) { const e = fromReport(r); if (!seen.has(e.stamp)) all.push(e); else { const l = logged.find((x) => x.stamp === e.stamp); if (l && !l.file) l.file = e.file; } }
  all.sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
  return { entries: all.slice(0, MAX), all, moreCount: Math.max(0, all.length - MAX) };
}

// One line for the log file (used by tests; run-round.mjs writes the same shape).
const formatLine = (e) => '- ' + FIELDS.map((k) => String(e[k] == null || e[k] === '' ? NA : e[k]).replace(/[|\r\n]+/g, ' ').trim()).join(' | ');

function selfTest() {
  const f = [];
  const t = '---\ntitle: Run Log\n---\n- 2026-12-17 02:40 | V1.0.16 | OK | Builder | sonnet | medium | 12 | $0.80 | 5 | Done a | b\n- junk\n- 2026-12-17 03:10 | V1.0.17 | WARN | Builder | opus | low | 3 | $0.20 | 2 | Warned\n';
  const p = parseLog(t);
  if (p.length !== 2) f.push('parse count ' + p.length);
  else {
    if (p[0].version !== 'V1.0.16' || p[0].files !== '5') f.push('fields');
    if (p[0].summary !== 'Done a | b') f.push('summary keeps pipes');
  }
  const reps = [{ file: 'Round Report 2026-12-17 0240.md', stamp: '2026-12-17 02:40', round: 'V1.0.16', ok: true, result: 'OK', cost: '$0.80', summary: 'x' },
    { file: 'Round Report 2026-12-16 1200.md', stamp: '2026-12-16 12:00', round: 'R5', ok: true, result: 'OK. x', cost: '$0.10', summary: 'Old' }];
  const b = build(t, reps);
  if (b.entries.length !== 3) f.push('merge count ' + b.entries.length);
  if (b.entries[0].version !== 'V1.0.17') f.push('newest first');
  if (b.entries[2].model !== NA || b.entries[2].minutes !== NA) f.push('old run n/a');
  if (b.entries.find((e) => e.version === 'V1.0.16').file !== 'Round Report 2026-12-17 0240.md') f.push('report link on logged run');
  const many = Array.from({ length: 53 }, (_, i) => `- 2026-01-01 00:${String(i).padStart(2, '0')} | V1.0.${i} | OK | B | m | e | 1 | $0 | 0 | s`).join('\n');
  const c = build(many, []);
  if (c.entries.length !== 50 || c.moreCount !== 3 || c.all.length !== 53) f.push('cap 50');
  if (!/^- 2026/.test(formatLine(p[0])) || parseLine(formatLine(p[0])).version !== 'V1.0.16') f.push('round trip');
  return f;
}

module.exports = { parseLog, parseLine, fromReport, build, formatLine, selfTest, FIELDS };
