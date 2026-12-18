'use strict';
// "Send report": turns a failed Round Report into one pending-changes line (plain Node).
const fs = require('fs');
const path = require('path');
const { isSafeReportName } = require('./reports');

const clean = (s, max) => String(s || '').replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// First FAILED step name and its first non-empty error line (falls back to the Result line).
function failureSummary(reportText) {
  const t = String(reportText || '');
  const m = t.match(/^###\s+FAILED:\s*(.+)\n([\s\S]*?)(?=^###\s|\s*$(?![\s\S]))/m);
  const result = clean((t.match(/\*\*Result:\*\*\s*(.+)/) || [, ''])[1], 140);
  if (!m) return result ? 'Run stopped: ' + result : 'Run stopped.';
  const step = clean(m[1], 80);
  const errLine = (m[2].split('\n').map((l) => l.trim()).find((l) => l && !/^\\n$/.test(l)) || '').replace(/\\n/g, ' ');
  const err = clean(errLine, 160);
  return err ? `${step}: ${err}` : step;
}

// True only for a real problem: a failed step, failed build, failed review or a crash.
// False for clean runs, runs Colin stopped, and a report whose only problem is the checkpoint git tag.
function isRealProblem(reportText) {
  const t = String(reportText || '');
  const result = (t.match(/\*\*Result:\*\*\s*(.+)/) || [, ''])[1].trim();
  if (/stopped by (colin|you)/i.test(result) || /stopped by (colin|you)/i.test(t.slice(0, 600))) return false;
  const fails = [...t.matchAll(/^###\s+FAILED:\s*(.+)\n([\s\S]*?)(?=^###\s|(?![\s\S]))/gm)];
  const real = fails.filter((m) => !/checkpoint tag|git tag failed/i.test(m[1] + ' ' + m[2]));
  if (real.length) return true;
  if (/^OK/i.test(result) || !result) return false;
  if (/checkpoint tag|git tag failed/i.test(result)) return false;
  return /fail|crash|error|exception|build|review/i.test(result);
}

function buildLine(dateStr, reportFile, reportText) {
  const base = String(reportFile).replace(/\.md$/, '');
  const name = clean(base, 120);
  return `- ${dateStr} | Failure report from the dashboard: ${name}. In short: ${failureSummary(reportText)} Details: see [[notes/Reports/${name}]].`;
}

function alreadySent(inboxText, reportFile) {
  const base = String(reportFile).replace(/\.md$/, '');
  return String(inboxText || '').includes('Failure report from the dashboard: ' + base + '.');
}

// Insert the line at the end of the "## New" section, keeping the file's line endings.
function addToNew(inboxText, line) {
  const t = String(inboxText || '');
  const eol = t.includes('\r\n') ? '\r\n' : '\n';
  const head = t.match(/^## New[ \t]*\r?\n/m);
  if (!head) throw new Error('No "## New" section in Inbox.md.');
  const start = head.index + head[0].length;
  const rest = t.slice(start);
  const nx = rest.search(/^## /m);
  const bodyEnd = nx < 0 ? rest.length : nx;
  const body = rest.slice(0, bodyEnd).replace(/\s+$/, '');
  const tailText = rest.slice(bodyEnd);
  return t.slice(0, start) + (body ? body + eol : '') + line + eol + (tailText ? eol + tailText : '');
}

// Reads and writes only <project>/notes/Inbox.md. Returns { ok, already, error }.
function sendReport(projectDir, reportFile, dateStr) {
  try {
    if (!isSafeReportName(reportFile)) throw new Error('Bad report file name.');
    const rp = path.join(projectDir, 'notes', 'Reports', reportFile);
    if (!fs.existsSync(rp)) throw new Error('Report not found.');
    const ip = path.join(projectDir, 'notes', 'Inbox.md');
    // Audit 2026-12-18: guarded rewrite, so a note added to the Inbox at the same moment is not lost.
    const report = fs.readFileSync(rp, 'utf8');
    let already = false;
    const w = require('../services/safewrite').rewrite(ip, (inbox) => { already = alreadySent(inbox, reportFile); return already ? null : addToNew(inbox, buildLine(dateStr, reportFile, report)); });
    if (!w.ok) throw new Error(w.error);
    return { ok: true, already };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

function selfTest() {
  const fails = [];
  const rep = '**Result:** STOPPED. Build failed.\n\n## Steps\n### OK: Builder R5\nfine\n### FAILED: Build check R5\nSyntaxError: bad token in a.js\nmore\n';
  const line = buildLine('2026-12-16', 'Round Report 2026-12-16 0205.md', rep);
  if (!/^- 2026-12-16 \| Failure report from the dashboard: Round Report 2026-12-16 0205\. In short: Build check R5: SyntaxError: bad token in a\.js Details: see \[\[notes\/Reports\/Round Report 2026-12-16 0205\]\]\.$/.test(line)) fails.push('line wrong: ' + line);
  if (/\n/.test(line) || line.split('|').length !== 2) fails.push('line must be single and have one pipe');
  if (!/Run stopped: STOPPED/.test(failureSummary(rep.replace('### FAILED', '### OK')))) fails.push('fallback wrong');
  const P = (r, body) => `**Result:** ${r}\n\n## Steps\n${body || ''}`;
  if (isRealProblem(P('OK. Finished 1 round(s).', '### OK: Builder R5\n'))) fails.push('clean should be false');
  if (isRealProblem(P('STOPPED by Colin at 2026-12-16 01:00.'))) fails.push('stopped by Colin should be false');
  if (isRealProblem(P('OK. Finished 1 round(s).', '### FAILED: Checkpoint tag\ngit tag failed\n'))) fails.push('checkpoint-only should be false');
  if (!isRealProblem(P('STOPPED. Build failed.', '### FAILED: Build check R5\nSyntaxError\n'))) fails.push('failed step/build should be true');
  if (!isRealProblem(P('STOPPED. Review failed.'))) fails.push('failed review should be true');
  if (!isRealProblem(P('STOPPED. Script crashed: TypeError'))) fails.push('crash should be true');
  for (const eol of ['\n', '\r\n']) {
    const inbox = ['# Inbox', '', '## New', '<!-- x -->', '', '## Processed', '- old', ''].join(eol);
    const out = addToNew(inbox, line);
    const lines = out.split(eol);
    const i = lines.indexOf(line);
    if (i < 0 || lines[i + 2] !== '## Processed' || lines[i - 1] !== '<!-- x -->') fails.push('insert wrong (' + JSON.stringify(eol) + ')');
    if (!alreadySent(out, 'Round Report 2026-12-16 0205.md')) fails.push('alreadySent should be true');
    if (alreadySent(inbox, 'Round Report 2026-12-16 0205.md')) fails.push('alreadySent should be false');
    if (addToNew(out, line.replace('0205', '0206')).split(line).length !== 2) fails.push('second insert broke the first');
  }
  try { addToNew('# nothing', line); fails.push('missing section should throw'); } catch {}
  // end to end in a temp project
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fr-'));
  try {
    fs.mkdirSync(path.join(dir, 'notes', 'Reports'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'notes', 'Reports', 'Round Report 2026-12-16 0205.md'), rep);
    fs.writeFileSync(path.join(dir, 'notes', 'Inbox.md'), '## New\n\n## Processed\n');
    const a = sendReport(dir, 'Round Report 2026-12-16 0205.md', '2026-12-16');
    const b = sendReport(dir, 'Round Report 2026-12-16 0205.md', '2026-12-16');
    if (!a.ok || a.already || !b.ok || !b.already) fails.push('send/already wrong');
    if (sendReport(dir, '../x.md', 'd').ok) fails.push('unsafe name accepted');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return fails;
}

module.exports = { isRealProblem, failureSummary, buildLine, alreadySent, addToNew, sendReport, selfTest };
