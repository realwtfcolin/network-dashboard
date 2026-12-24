'use strict';
// V1.5.111: the result of each Vault check step, read from the run's own final reply (no extra model call), kept in one file
// (Claude/notes/Reports/vault-check/last.json). Plain Node. A step the run did not report is "not run", never passed.
// A failed step keeps one Open handoff line to Colin (one Inbox item); a later pass closes it.
const fs = require('fs');
const path = require('path');
const { closeLines } = require('./handoffsEdit');
const { rewrite } = require('../services/safewrite');

const STEPS = [
  { id: 'links', title: 'Links and tags' }, { id: 'indexes', title: 'Indexes' }, { id: 'archive', title: 'Archive old reports' },
  { id: 'sizes', title: 'Note sizes' }, { id: 'timeline', title: 'Timeline record' },
];
const LINE = new RegExp(`^[\\s>*\`-]*Check:\\s*(${STEPS.map((s) => s.title).join('|')})\\s*:\\s*(passed|failed)\\b[\\s:.,-]*(.*?)[\\s\`*]*$`, 'i');
const ASK = `After that, add one line per step of the skill, exactly \`Check: <title>: passed\` or \`Check: <title>: failed: <one plain sentence why>\`, with these titles: ${STEPS.map((s) => s.title).join(', ')}. Leave out any step you did not run.`;
const tagDate = (task) => { const m = /\[vault-check (\d{4}-\d{2}-\d{2})\]/.exec(String(task || '')); return m ? m[1] : ''; };
const withoutChecks = (reply) => String(reply || '').split(/\r?\n/).filter((l) => !LINE.test(l)).join('\n');

/** reply text -> the five steps, each { id, title, state: 'passed'|'failed'|'not run', why }. A failure wins over a pass. */
function parse(reply) {
  const got = {};
  for (const l of String(reply || '').split(/\r?\n/)) {
    const m = LINE.exec(l);
    if (!m) continue;
    const s = STEPS.find((x) => x.title.toLowerCase() === m[1].toLowerCase()), state = m[2].toLowerCase();
    if (got[s.id] && got[s.id].state === 'failed') continue;
    got[s.id] = { state, why: state === 'failed' ? m[3].replace(/[|\r\n]+/g, ' ').slice(0, 200) || 'The run gave no reason.' : '' };
  }
  return STEPS.map((s) => ({ ...s, state: 'not run', why: '', ...got[s.id] }));
}

const tag = (id) => `[vault-step ${id}]`;
/** Handoffs.md text after a run: one Open line per failed step (never a second), closed again when the step passes. */
function applyHandoffs(text, steps, date) {
  let t = String(text || '');
  for (const s of steps) {
    if (s.state === 'passed') t = closeLines(t, (l) => l.includes(tag(s.id)), date, 'the step passed').text;
    if (s.state !== 'failed') continue;
    const open = (/^## Open[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(t) || [, ''])[1];
    if (open.includes(tag(s.id))) continue;
    const line = `- ${date} | from Vault Librarian | to Colin | blocker | In short: The Vault check is blocked: ${s.title} failed. Details: ${s.why} ${tag(s.id)} needs Colin`;
    t = t.replace(/^## Open[^\n]*(\r?\n)/m, (m, nl) => m + line + nl);
  }
  return t;
}

const fileOf = (vault) => path.join(vault, 'Claude', 'notes', 'Reports', 'vault-check', 'last.json');
function read(vault) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(fileOf(vault), 'utf8')); } catch { /* no run recorded yet */ }
  const had = (j && Array.isArray(j.steps) ? j.steps : []);
  let at = Number(j && j.at) || 0;   // V1.5.155: when the run was recorded; older records have only the file's own time
  if (j && !at) { try { at = Math.round(fs.statSync(fileOf(vault)).mtimeMs); } catch { /* gone again */ } }
  return { at, date: (j && j.date) || '', steps:STEPS.map((s) => { const x = had.find((y) => y && y.id === s.id) || {}; return { ...s, state: x.state === 'passed' || x.state === 'failed' ? x.state : 'not run', why: String(x.why || '') }; }) };
}
/** Called by run-task.mjs after a Vault check run. */
function record(vault, task, reply) {
  const date = tagDate(task);
  if (!date) return false;
  const steps = parse(reply), file = fileOf(vault);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ date, at: Date.now(), steps }, null, 2) + '\n');
  rewrite(path.join(vault, 'Claude', 'Agents', 'Handoffs.md'), (raw) => { const out = applyHandoffs(raw, steps, date); return out === raw ? null : out; });
  return true;
}

function selfTest() {
  const f = [];
  const s = parse('Done.\nCheck: Links and tags: passed\n- Check: Indexes: failed: Two skills are not listed.\nCheck: Indexes: passed\n`Check: Note sizes: passed`');
  if (s.map((x) => x.state).join(',') !== 'passed,failed,not run,passed,not run') f.push('parse states: ' + s.map((x) => x.state).join(','));
  if (s[1].why !== 'Two skills are not listed.') f.push('why: ' + s[1].why);
  if (parse('All steps passed.').some((x) => x.state !== 'not run')) f.push('an unreported step must be not run');
  const base = '# Handoffs\n\n## Open\n\n## Done\n';
  const a = applyHandoffs(base, s, '2026-12-22');
  if (a.split('[vault-step indexes]').length !== 2 || !/needs Colin/.test(a)) f.push('one line for a failed step');
  if (applyHandoffs(a, s, '2026-12-23') !== a) f.push('second card on a later night');
  const b = applyHandoffs(a, parse('Check: Indexes: passed'), '2026-12-24');
  if (b.indexOf('[vault-step indexes]') < b.indexOf('## Done')) f.push('a pass must close the line');
  if (applyHandoffs(b, s, '2026-12-25').split('[vault-step indexes]').length !== 3) f.push('a new failure after a pass makes a card');
  if (tagDate('x [vault-check 2026-12-22]') !== '2026-12-22' || tagDate('x') !== '') f.push('tag date');
  if (withoutChecks('ok\nCheck: Indexes: failed: permission denied') !== 'ok') f.push('check lines not stripped');
  return f;
}

module.exports = { STEPS, ASK, tagDate, withoutChecks, parse, applyHandoffs, read, record, selfTest };
