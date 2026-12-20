'use strict';
// V1.5.59: the nightly pass in three ordered steps (pure Node, no fs, no Electron): Vault Librarian, QA Reviewer, Debugger.
// Used by Claude/Automation/ui-check.mjs. Report only: it turns QA findings into `to Debugger` handoff lines (one per finding,
// never a second on a later night) and counts them for the Nightly vault check card. Nothing here writes a file or runs a command.
const STEPS = [
  { id: 'vault', role: 'Vault Librarian', skill: 'Nightly Vault Check' },
  { id: 'qa', role: 'QA Reviewer', skill: 'Nightly UI sweep' },
  { id: 'debug', role: 'Debugger', skill: 'Nightly error triage' },
];
const SIZES = ['1920x1080', '1366x768', '1000x700'];
const one = (s) => String(s || '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim();
const slug = (s) => one(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

/** Findings from the per-size results. sizes: [{ size, started, results: [{view, ok, errors, failed}], shots: {view: file}, fatal }].
 *  -> [{ key, view, size, what, shot }]. The key has no date, so the same problem on a later night has the same key. */
function findings(sizes, stub) {
  const out = [];
  for (const s of sizes || []) {
    if (!s.started) { out.push({ key: `qa-${s.size}-start`, view: 'App', size: s.size, what: `the app did not start${s.fatal ? ' (' + one(s.fatal).slice(0, 100) + ')' : ''}${stub ? '; the stub harness was used' : ''}`, shot: '' }); continue; }
    for (const r of s.results || []) {
      if (r.ok) continue;
      const what = one((r.errors || []).concat((r.failed || []).map((x) => `"${x}" broke the view`))[0] || 'failed');
      out.push({ key: `qa-${slug(r.view)}-${s.size}-${slug(what)}`, view: r.view, size: s.size, what: what.slice(0, 140), shot: (s.shots || {})[r.view] || '' });
    }
  }
  const seen = new Set();
  return out.filter((f) => (seen.has(f.key) ? false : seen.add(f.key)));
}

/** One open handoff line, ending with a marker `[qa <key>]` that the dedupe test looks for. */
function handoffLine(day, f, cause, report) {
  const text = `Nightly QA: ${f.view} at ${f.size}: ${f.what}.${f.shot ? ` Screenshot: ${f.shot}.` : ''} Likely cause: ${one(cause) || 'not found yet'}. Suggested fix: start the Debugger on this from the Debugger card. Report: ${report} [qa ${f.key}]`;
  return `- ${day} | from QA Reviewer | to Debugger | finding | ${one(text)}`;
}
/** The findings that are not already in the Handoffs text (any state): a second night with the same finding adds none. */
const fresh = (list, handoffsText) => (list || []).filter((f) => !String(handoffsText || '').includes(`[qa ${f.key}]`));

const resultText = (n, stub) => `${n} issue${n === 1 ? '' : 's'} found${stub ? ' (stub harness)' : ''}`;
/** Steps that must not edit code or notes, commit, push or delete: true when a tool list is safe. */
const toolsSafe = (tools) => !/\b(git|commit|push|deploy|rm|del|Remove-Item|Write|Edit)\b|Bash\(\*\)/i.test(String(tools || ''));
/** Read-only tool lists for the QA and Debugger steps (narrow `node Claude/Automation/*` only). */
const QA_TOOLS = 'Read,Grep,Glob,Bash(node Claude/Automation/*)';

function selfTest() {
  const f = [];
  if (STEPS.map((s) => s.id).join() !== 'vault,qa,debug' || STEPS.map((s) => s.role).join() !== 'Vault Librarian,QA Reviewer,Debugger') f.push('step order');
  if (STEPS[1].skill !== 'Nightly UI sweep' || STEPS[2].skill !== 'Nightly error triage') f.push('step skills');
  if (SIZES.join() !== '1920x1080,1366x768,1000x700') f.push('sizes');
  const ok = (view) => ({ view, ok: true, errors: [], failed: [] });
  const bad = (view, e) => ({ view, ok: false, errors: [e], failed: [] });
  const sz = (size, results, shots) => ({ size, started: true, results, shots: shots || {} });
  const a = findings([sz('1920x1080', [ok('Overview'), bad('Projects', 'card clipped')], { Projects: 'ui-check/x/Projects.png' }), sz('1000x700', [bad('Projects', 'card clipped')])]);
  if (a.length !== 2 || a[0].shot !== 'ui-check/x/Projects.png') f.push('one finding per view and size, with its screenshot name');
  if (JSON.stringify(findings([sz('1920x1080', [bad('Projects', 'card clipped')])])[0].key) !== JSON.stringify(a[0].key)) f.push('the key must not change from night to night');
  if (findings([sz('1366x768', [ok('Overview')])]).length) f.push('a clean night has no findings');
  const dead = findings([{ size: '1366x768', started: false, fatal: 'timed out' }], true);
  if (dead.length !== 1 || !/did not start/.test(dead[0].what) || !/stub harness/.test(dead[0].what)) f.push('app not started is one finding');
  const line = handoffLine('2026-12-21', a[0], 'a fixed width', 'UI Check x');
  if (!/^- 2026-12-21 \| from QA Reviewer \| to Debugger \| finding \| /.test(line) || (line.match(/\|/g) || []).length !== 4 || !line.includes(`[qa ${a[0].key}]`)) f.push('handoff line shape');
  if (fresh(a, line).length !== 1 || fresh(a, line)[0].key === a[0].key) f.push('a second night with the same finding adds none');
  if (fresh(a, '').length !== 2) f.push('new findings are kept');
  if (resultText(0) !== '0 issues found' || resultText(1) !== '1 issue found' || resultText(3, true) !== '3 issues found (stub harness)') f.push('result text counts findings');
  if (!toolsSafe(QA_TOOLS) || toolsSafe('Read,Bash(git push)') || toolsSafe('Read,Edit') || toolsSafe('Bash(*)')) f.push('tool list safety');
  return f;
}
module.exports = { STEPS, SIZES, QA_TOOLS, findings, handoffLine, fresh, resultText, toolsSafe, selfTest };
