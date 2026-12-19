'use strict';
// V1.3.15: pure helpers for the new Admin > History tab. Finds the WARN, FAILED, parked and needs-you lines of a Round
// Report and groups them by cause. No file access here (src/main-admin.js reads the reports).
const clean = (s) => String(s || '').replace(/`/g, '').replace(/\*\*/g, '').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b || a).replace(/\s+/g, ' ').trim();

// Severity of one line, or '' when it is not a problem line. Order matters: failed beats warn beats the rest.
function severityOf(line) {
  const t = clean(line).replace(/^[-*]\s+/, '');
  if (/^###\s*FAILED\b/i.test(clean(line)) || /^(FAILED|ERROR)\b/i.test(t)) return 'failed';
  if (/^###\s*WARN\b/i.test(clean(line)) || /^(WARN|WARNING)\b/i.test(t)) return 'warn';
  if (/^(Parked|Left)\s*:/i.test(t)) return 'parked';
  if (/\bneeds?[ -]colin\b|\bneeds you\b|\bneeds-you\b/i.test(t)) return 'needs';
  return '';
}

// A stable cause key: the text without the heading marks, numbers, paths and version ids, so equal causes group.
function causeOf(line) {
  return clean(line).replace(/^#+\s*/, '').replace(/^[-*]\s+/, '')
    .replace(/^(FAILED|WARN|WARNING|ERROR|Parked|Left)\s*:?\s*/i, '')
    .replace(/[A-Za-z]:[\\/][^\s,;)]*/g, '<path>').replace(/\bV\d+\.\d+\.\d+(?:-\d+)?\b/g, '<round>')
    .replace(/\b\d+(?:\.\d+)?\b/g, '#').replace(/\s+/g, ' ').trim().slice(0, 120) || 'No reason given';
}

// One report's text -> [{ severity, cause, line }] (each line once).
function problemLines(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const sev = severityOf(raw);
    if (sev) out.push({ severity: sev, cause: causeOf(raw), line: clean(raw).replace(/^#+\s*/, '').slice(0, 240) });
  }
  return out;
}

// "Usage ... 4.2%" style number, or null.
function usagePct(text) {
  const m = String(text || '').match(/usage[^\n]*?(\d+(?:\.\d+)?)\s*%/i);
  return m ? Number(m[1]) : null;
}

// rows: [{ project, file, archived, stamp, severity, cause, line }] -> groups newest first by severity then count.
function group(rows) {
  const g = new Map();
  for (const r of rows) {
    const k = r.severity + '|' + r.cause;
    const x = g.get(k) || { key: k, severity: r.severity, cause: r.cause, count: 0, latest: '', reports: [] };
    x.count++;
    if (r.stamp > x.latest) x.latest = r.stamp;
    if (!x.reports.some((y) => y.project === r.project && y.file === r.file && y.archived === r.archived)) x.reports.push({ project: r.project, file: r.file, archived: r.archived, stamp: r.stamp });
    g.set(k, x);
  }
  const list = [...g.values()];
  for (const x of list) x.reports.sort((a, b) => (a.stamp < b.stamp ? 1 : -1));
  return list.sort((a, b) => (a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : b.count - a.count));
}

function selfTest() {
  const f = [];
  const t = '# Round Report\n### FAILED: Builder V1.3.4\n- Parked: V1.3.4-5 needs Colin\nWARN: build took 12 s in C:\\x\\y\n- all fine\n';
  const p = problemLines(t);
  if (p.map((x) => x.severity).join() !== 'failed,parked,warn') f.push('problemLines severities: ' + p.map((x) => x.severity).join());
  if (!p[2] || p[2].cause !== 'build took # s in <path>') f.push('causeOf normalising: ' + (p[2] && p[2].cause));
  if (usagePct('Usage after: 4.5% of week') !== 4.5) f.push('usagePct');
  const g = group([{ severity: 'warn', cause: 'a', project: 'P', file: 'f', archived: false, stamp: '1' }, { severity: 'warn', cause: 'a', project: 'P', file: 'g', archived: false, stamp: '2' }]);
  if (g.length !== 1 || g[0].count !== 2 || g[0].reports[0].file !== 'g') f.push('group');
  return f;
}

module.exports = { severityOf, causeOf, problemLines, usagePct, group, selfTest };
