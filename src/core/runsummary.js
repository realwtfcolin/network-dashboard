'use strict';
(function () {
// R5z52: run summary as an aligned table. Pure.
// buildSummary(reportText, logLines, startMs, endMs, reportFile) -> lines { text, tone: ok|bad|warn|muted|'', from, file }
// `from` = index where the tone starts in `text` (0 = whole line); `file` = report file name (clickable line).
const IS_NODE = typeof module !== 'undefined' && module.exports;
const MAX_LEN = 120, W_STEP = 16, W_ROLE = 15, W_MODEL = 20;
const clean = (s) => String(s || '').replace(/`/g, '').replace(/\*\*/g, '').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b || a).replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
const cap = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '~' : s);
const padc = (s, n) => cap(s, n).padEnd(n);
const firstSentence = (s) => (s.match(/^.*?[.!?](?=\s|$)/) || [s])[0];

// Sections: "### OK: Builder R5" (OK, FAILED or WARN) followed by body lines.
function sections(text) {
  const out = []; let cur = null;
  for (const ln of String(text || '').split(/\r?\n/)) {
    const h = ln.match(/^###\s+(OK|FAILED|WARN)\s*:\s*(.+)$/i);
    if (h) { const k = h[1].toUpperCase(); cur = { ok: k !== 'FAILED', warn: k === 'WARN', title: h[2].trim(), body: [] }; out.push(cur); continue; }
    if (/^#{1,2}\s/.test(ln)) { cur = null; continue; }
    if (cur) cur.body.push(ln);
  }
  return out;
}
const bodyText = (s) => clean(s.body.filter((l) => l.trim() && !/^\s*[-*]\s/.test(l)).join(' ')) || clean((s.body.find((l) => /^\s*[-*]\s+/.test(l)) || '').replace(/^\s*[-*]\s+/, ''));
const fmtTime = (ms) => { const s = Math.round(ms / 1000), m = Math.floor(s / 60); return m ? `${m}m ${s % 60}s` : `${s}s`; };
const roleOf = (t) => (/^pm\b|^project manager/i.test(t) ? 'Project Manager' : /^builder/i.test(t) ? 'Builder' : /^qa/i.test(t) ? 'QA Reviewer' : '');
function stepOf(title) {
  if (/^build check/i.test(title)) return { step: 'Build check', role: '' };
  if (/^builder/i.test(title)) return { step: 'Build', role: 'Builder' };
  if (/^qa/i.test(title)) return { step: 'Review', role: 'QA Reviewer' };
  const role = roleOf(title);
  if (/plan/i.test(title)) return { step: 'Plan', role };
  if (/review/i.test(title)) return { step: 'Review', role };
  return { step: clean(title).replace(/\s+(?:R\d\w*|V\d+\.\d+\.\d+)(?:-fix)*$/i, '') || 'Step', role };
}

// V1.0.11: one plain-words reason for a WARN or FAILED section (shared by the report table and the console banner).
function reasonOf(s, mark) {
  const first = clean(s.body.find((b) => b.trim() && !/^\s*[-*]\s/.test(b)) || (s.body.find((b) => b.trim()) || '').replace(/^\s*[-*]\s+/, ''))
    .replace(/^(WARN|WARNING|FAILED|ERROR)\s*:\s*/i, '');
  return first || (mark === 'FAILED' ? 'failed, see the report' : 'finished with a warning, see the report');
}

function buildSummary(reportText, logLines, startMs, endMs, reportFile) {
  const text = String(reportText || '');
  const secs = sections(text);
  const mu = (text.match(/\*\*Models used:\*\*\s*(.+)/) || [, ''])[1];
  const models = {};
  for (const part of mu.split(';')) {
    const m = part.trim().match(/^(Project Manager|Builder|QA Reviewer)\s+([a-z0-9.-]+)(?:\s*,\s*([a-z]+))?/i);
    if (m && !models[m[1]]) models[m[1]] = `${m[2]}${m[3] ? ', ' + m[3] : ''}`;
  }
  const out = [], said = {};
  const rows = secs.map((s) => {
    const { step, role } = stepOf(s.title);
    const mark = s.ok && /^parked\b/i.test(s.title) ? 'NEEDS YOU' : !s.ok ? 'FAILED' : (s.warn || /\bwarn(ing)?\b/i.test(s.title + ' ' + s.body.join(' '))) ? 'WARN' : 'OK';
    if (s.ok && role && step !== 'Build check' && !said[role]) { const t = cap(firstSentence(bodyText(s)).replace(/\.$/, ''), 70); if (t) said[role] = t; }
    return { s, step, role, mark };
  });
  if (rows.length) {
    const left = (r) => `${padc(r.step, W_STEP)} | ${padc(r.role || '-', W_ROLE)} | ${padc(models[r.role] || 'none', W_MODEL)} | `;
    const head = `${padc('Step', W_STEP)} | ${padc('Role', W_ROLE)} | ${padc('Model and effort', W_MODEL)} | Result`;
    out.push({ text: head }, { text: head.replace(/[^|]/g, '-').replace(/\|/g, '+') });
    for (const r of rows) {
      const l = left(r);
      const why = r.mark === 'OK' ? '' : '  ' + reasonOf(r.s, r.mark);
      out.push({ text: l + r.mark + why, tone: r.mark === 'OK' ? 'ok' : r.mark === 'WARN' ? 'warn' : r.mark === 'NEEDS YOU' ? 'info' : 'bad', from: l.length });
    }
  }
  const parts = [];
  const builder = secs.find((s) => /^builder/i.test(s.title));
  if (builder) { const n = builder.body.filter((l) => /^\s*[-*]\s+/.test(l)).length; if (n) parts.push(`Items done: ${n}`); }
  const bc = secs.find((s) => /^build check/i.test(s.title));
  if (bc) parts.push(`Build check: ${bc.ok ? 'OK' : 'FAILED'}`);
  if (typeof startMs === 'number' && typeof endMs === 'number' && endMs > startMs) parts.push(`Time: ${fmtTime(endMs - startMs)}`);
  const cost = (text.match(/\*\*Estimated cost:\*\*\s*(\$[\d.,]+)/) || [, ''])[1];
  if (cost) parts.push(`Estimated cost: ${cost}`);
  if (parts.length) { if (out.length) out.push({ text: '' }); out.push({ text: parts.join('  |  ') }); }
  const roles = ['Project Manager', 'Builder', 'QA Reviewer'].filter((r) => said[r]);
  for (const r of roles) out.push({ text: `${r}: ${said[r]}` });
  const rf = clean(reportFile);
  if (rf && out.length) out.push({ text: '' }, { text: `Report: ${rf}`, tone: 'muted', file: String(reportFile) });
  void logLines;
  return out.map((l) => ({ ...l, text: cap(l.text, MAX_LEN) })).filter((l) => !/undefined/.test(l.text));
}

function selfTest() {
  const f = [];
  const T = (a) => a.map((l) => l.text);
  const full = ['**Result:** OK. Finished.', '**Models used:** Project Manager sonnet, low; Builder sonnet, medium', '**Estimated cost:** $0.48', '',
    '### OK: PM plan R5', 'Planned two items. More.', '', '### OK: Builder R5', 'Added the Reorganize icon and removed Wobble. More text.', '- one', '- two', '',
    '### OK: Build check R5', 'build ok', '', '### OK: PM review R5', 'Reviewed, build OK.', ''].join('\n');
  const a = buildSummary(full, [], 0, 252000, 'Round Report 1.md');
  const t = T(a);
  const rowOf = (n) => a.find((l) => l.text.startsWith(n));
  if (!/^Step\s+\| Role\s+\| Model and effort\s+\| Result$/.test(t[0])) f.push('header: ' + t[0]);
  const b = rowOf('Build ');
  if (!b || !/Builder\s+\| sonnet, medium\s+\| OK$/.test(b.text) || b.tone !== 'ok' || b.text.slice(b.from) !== 'OK') f.push('build row: ' + JSON.stringify(b));
  const p = rowOf('Plan');
  if (!p || !/Project Manager \| sonnet, low\s+\| OK$/.test(p.text)) f.push('plan row: ' + JSON.stringify(p));
  if (!rowOf('Build check') || !rowOf('Review')) f.push('missing Build check or Review row');
  if (!t.includes('Items done: 2  |  Build check: OK  |  Time: 4m 12s  |  Estimated cost: $0.48')) f.push('totals: ' + JSON.stringify(t));
  if (!t.includes('Builder: Added the Reorganize icon and removed Wobble')) f.push('builder role line');
  const last = a[a.length - 1];
  if (last.text !== 'Report: Round Report 1.md' || last.tone !== 'muted' || last.file !== 'Round Report 1.md') f.push('report line: ' + JSON.stringify(last));
  // missing role or model
  const noModel = T(buildSummary('### OK: Builder R1\nDid a thing.\n', [], undefined, undefined));
  if (!/^Build\s+\| Builder\s+\| none\s+\| OK$/.test(noModel[2]) || noModel.some((l) => /undefined/.test(l)) || noModel[noModel.length - 1] !== 'Builder: Did a thing') f.push('missing model: ' + JSON.stringify(noModel));
  const odd = T(buildSummary('### OK: Mystery R1\nx\n', [], 0, 5000));
  if (!/^Mystery\s+\| -\s+\| none\s+\| OK$/.test(odd[2]) || odd[odd.length - 1] !== 'Time: 5s') f.push('missing role: ' + JSON.stringify(odd));
  // failed step with error line
  const bad = buildSummary('### FAILED: Builder R2\nError: boom happened\n- x\n', [], 0, 1000);
  const fr = bad.find((l) => /\| FAILED {2}/.test(l.text));
  if (!fr || fr.tone !== 'bad' || !fr.text.endsWith('FAILED  boom happened')) f.push('failed row: ' + JSON.stringify(bad));
  if (!buildSummary('### FAILED: Builder R2\n', [], 0, 1000).some((l) => l.text.endsWith('FAILED  failed, see the report'))) f.push('failed fallback');
  // V1.2.65-1: a parked-for-decision step is NEEDS YOU, never WARN or red
  const pk = buildSummary('### WARN: Parked V1.2.62\nParked: V1.2.62-1\n', [], 0, 1000).find((l) => /\| NEEDS YOU/.test(l.text));
  if (!pk || pk.tone !== 'info') f.push('parked needs you row');
  // WARN step
  const w = buildSummary('### WARN: Builder R3\nDone but slow.\n', [], 0, 1000);
  if (!w.some((l) => l.tone === 'warn' && /WARN {2}Done but slow\.$/.test(l.text))) f.push('warn row');
  if (!buildSummary('### WARN: Builder R3\n', [], 0, 1000).some((l) => l.text.endsWith('WARN  finished with a warning, see the report'))) f.push('warn fallback');
  const w2 = buildSummary('### OK: Builder R3\nDone with a warning.\n', [], 0, 1000);
  if (!w2.some((l) => l.tone === 'warn')) f.push('warning word should mark WARN');
  // Checkpoint tag WARN row, full step name, model none
  const ck = buildSummary('### OK: Build check R1\nok\n### WARN: Checkpoint tag\nWARN: no git repo yet: run Git Manage init\n', [], 0, 1000);
  const ckr = ck.find((l) => l.text.startsWith('Checkpoint tag'));
  if (!ckr || ckr.tone !== 'warn' || !/\| none\s+\| WARN {2}no git repo yet/.test(ckr.text) || ck.some((l) => l.tone === 'bad')) f.push('checkpoint warn: ' + JSON.stringify(ck));
  // no report
  const none = T(buildSummary('', [], 0, 61000));
  if (none.length !== 1 || none[0] !== 'Time: 1m 1s') f.push('no report: ' + JSON.stringify(none));
  if (buildSummary('', [], undefined, undefined, 'x.md').length) f.push('nothing known should give no lines');
  // width, no wrap, no undefined
  const long = buildSummary(['**Models used:** Builder sonnet-very-long-model-name, medium', '### OK: Builder ' + 'R'.repeat(40), 'x'.repeat(300) + '.', '### FAILED: ' + 'Z'.repeat(200), 'e'.repeat(300)].join('\n'), [], 0, 1000, 'r'.repeat(200) + '.md');
  if (long.some((l) => l.text.length > 120 || /[^\x20-\x7e]/.test(l.text) || /undefined/.test(l.text))) f.push('width cap: ' + Math.max(...long.map((l) => l.text.length)));
  const widths = new Set(a.filter((l) => /\| (OK|FAILED|WARN)$/.test(l.text) || /^Step/.test(l.text)).map((l) => l.text.indexOf('|')));
  if (widths.size !== 1) f.push('columns not aligned');
  return f;
}
const X = { buildSummary, reasonOf, selfTest };
if (IS_NODE) module.exports = X; else window.RunSummary = X;
})();
