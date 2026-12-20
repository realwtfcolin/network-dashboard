'use strict';
// V1.5.4: the daily "Vault check" General task for the Vault Librarian. Plain Node, no Electron.
// One task line per local day is added to Tasks.md (never a second one when today's is queued, running or done);
// the same line text is what the nightly pass queues (nightly.js taskText), so the two never run the same day twice.
// Read-only summary for the Tasks card: state of the latest task, the timeline line, and how many optimization ideas were handed off.
const { rewrite } = require('../services/safewrite');
const { addToNew } = require('./failreport');
const Nightly = require('./nightly');

const ROLE = Nightly.ROLE;
const TAG_RE = /\[vault-check (\d{4}-\d{2}-\d{2})\]/g;
const todayOf = (d = new Date()) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const lineFor = (date) => `- ${Nightly.taskText(date)} | role: ${ROLE}`;
const tagged = (text, date) => String(text || '').includes(`[vault-check ${date}]`);   // anywhere: New (queued/running) or Done

// Pure: add today's line under ## New unless today's tag is anywhere in the note. -> { text, added }
function ensureToday(tasksText, date) {
  const t = String(tasksText || '');
  if (tagged(t, date)) return { text: t, added: false };
  return { text: addToNew(t, lineFor(date)), added: true };
}
function syncDaily(file, date = todayOf()) {
  try {
    let added = false;
    const w = rewrite(file, (raw) => { const r = ensureToday(raw, date); added = r.added; return r.added ? r.text : null; });
    return w.ok ? { ok: true, added } : { ok: false, error: w.error };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

// Pure read-only summary -> { date, state: 'queued'|'done', summary, ideas } or null when no vault-check task exists.
function summarize(tasksText, timelineText, handoffsText) {
  const t = String(tasksText || ''), cut = t.search(/^## Done/m), open = cut < 0 ? t : t.slice(0, cut);
  let best = null, state = 'queued';
  for (const m of t.matchAll(TAG_RE)) if (!best || m[1] > best) best = m[1];
  if (!best) return null;
  state = open.includes(`[vault-check ${best}]`) ? 'queued' : 'done';
  const tl = String(timelineText || '').split(/\r?\n/).find((l) => l.includes(best) && /vault/i.test(l)) || '';
  const summary = tl.replace(/^\s*[-*]\s*/, '').replace(/\[\[|\]\]/g, '').slice(0, 220);
  const ideas = String(handoffsText || '').split(/\r?\n/).filter((l) => /^\s*-\s+/.test(l) && l.includes(best) && /from Vault Librarian/i.test(l) && /to Project Manager/i.test(l) && /\|\s*change\s*\|/i.test(l)).length;
  return { date: best, state, summary: state === 'done' ? summary : '', ideas: state === 'done' ? ideas : 0 };
}

function selfTest() {
  const f = [];
  const d = '2026-12-20', base = '## New\n- manual | role: Builder\n\n## Done\n';
  const a = ensureToday(base, d);
  if (!a.added || !a.text.includes(`[vault-check ${d}]`) || !/role: Vault Librarian/.test(a.text) || !/run the skill Nightly Vault Check/.test(a.text)) f.push('daily task not added');
  if (ensureToday(a.text, d).added) f.push('duplicate while queued');
  const run = a.text.replace(/^(- .*vault-check .*)$/m, '$1 (running)');
  if (ensureToday(run, d).added) f.push('duplicate while running');
  const done = base + `- ${d} ${Nightly.taskText(d)} | role: Vault Librarian | OK\n`;
  if (ensureToday(done, d).added) f.push('duplicate after done');
  if (!ensureToday(done, '2026-12-21').added) f.push('next day not added');
  if (ensureToday(done, '2026-12-21').text.split('[vault-check').length !== 3) f.push('old day lost');
  // The nightly pass queues the identical text, so a nightly-queued task counts as today's.
  if (ensureToday('## New\n' + `- ${Nightly.taskText(d)} | role: Vault Librarian\n`, d).added) f.push('nightly line not recognised');
  const sq = summarize(a.text, '', '');
  if (!sq || sq.state !== 'queued' || sq.ideas) f.push('queued summary');
  const sd = summarize(done, `- ${d} Nightly vault check: tidied 3 notes. Vault health 120 KB`, `- ${d} | from Vault Librarian | to Project Manager | change | split X\n- ${d} | from Vault Librarian | to Colin | change | no\n- 2026-01-01 | from Vault Librarian | to Project Manager | change | old`);
  if (!sd || sd.state !== 'done' || sd.ideas !== 1 || !/tidied 3/.test(sd.summary)) f.push('done summary');
  if (summarize(base, '', '') !== null) f.push('no task should give null');
  return f;
}
module.exports = { ROLE, todayOf, lineFor, ensureToday, syncDaily, summarize, selfTest };
