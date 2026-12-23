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

// V1.5.113-1: Run check works any number of times a day: add a line unless one is already waiting (parked ones do not count).
function ensureWaiting(tasksText, date) {
  const t = String(tasksText || ''), sec = (/^## New[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(t) || [, ''])[1];
  if (sec.split('\n').some((l) => l.includes('[vault-check ') && !/\*\*needs Colin \(parked/i.test(l))) return { text: t, added: false };
  return { text: addToNew(t, lineFor(date)), added: true };
}
function queueRun(file, date = todayOf()) {
  try {
    let added = false;
    const w = rewrite(file, (raw) => { const r = ensureWaiting(raw, date); added = r.added; return r.added ? r.text : null; });
    return w.ok ? { ok: true, added } : { ok: false, error: w.error };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

// V1.5.113-2: the automatic nightly run, tracked on its own (manual runs never count). st = { ran, waiting, skip }.
// A run in progress makes it wait (also past the catch-up window); a pause file or high 5-hour usage skips, and says why.
function autoStep({ now, settings, st, running, paused, five }) {
  const s = Nightly.clean(settings), o = st || {}, night = Nightly.lastStart(now, s);
  if (!s.enabled || Nightly.ranThisNight(now, s, o.ran)) return { run: false, st: o };
  if (!Nightly.inWindow(now, s) && o.waiting !== night) return { run: false, st: o };
  const why = paused ? 'General tasks are paused' : typeof five === 'number' && five > Nightly.MAX_FIVE ? `5-hour usage was above ${Nightly.MAX_FIVE}%` : '';
  if (why) return { run: false, st: { ...o, waiting: 0, skip: { night, why } } };
  if (running) return { run: false, st: { ...o, waiting: night } };
  return { run: true, st: { ...o, ran: now, waiting: 0, skip: null } };
}

// Pure read-only summary ->{ date, state: 'queued'|'done', summary, ideas } or null when no vault-check task exists.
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

// V1.5.53-2: pure text and button state of the "Nightly vault check" line. vc = summarize() result or null; settings = nightly settings; now in ms.
// V1.5.59-4: `qa` = the last nightly app check ({ when, text } from notes/Reports/ui-check/last.json) shown as one extra row.
function view({ vc, settings, now, running, qa, auto }) {
  const s = Nightly.clean(settings), p = (n) => String(n).padStart(2, '0'), hhmm = (m) => `${p(Math.floor(m / 60))}:${p(m % 60)}`;
  const today = todayOf(new Date(now));
  const skip = s.enabled && auto && auto.skip && auto.skip.night === Nightly.lastStart(now, s) ? `Skipped: ${auto.skip.why}` : '';
  const last = !vc ? 'Last: none yet' : vc.state === 'done' ? `Last: ${vc.date}, ${vc.summary || 'done'}, ${vc.ideas} idea${vc.ideas === 1 ? '' : 's'} handed off` : `Last: ${vc.date}, waiting in the queue`;
  const nx = Nightly.nextRun(now, s, auto && auto.ran);
  const next = nx == null ? 'Next: off' : nx <= now ? 'Next: due now' : `Next: ${todayOf(new Date(nx)) === today ? 'today' : 'tonight'} ${hhmm(s.startMin)}`;
  const qaText = qa && qa.text ? `${String(qa.when || '').slice(0, 10)}, ${String(qa.text).slice(0, 80)}` : '';
  return { on: s.enabled, qa: qaText, head: `Vault check: ${s.enabled ? 'on' : 'off'}, starts ${hhmm(s.startMin)}`, last, next, skip, runDisabled: false,
    runTitle: running ? 'Queue one more check to start after this run' : 'Queue and start the vault check now' };
}

function selfTest() {
  const f = [];
  {
    const d = '2026-12-20', at = (h, m = 0) => new Date(2026, 11, 20, h, m).getTime(), on = { enabled: true, startMin: 120 };
    const vd = { date: d, state: 'done', summary: 'tidied 3 notes', ideas: 1 };
    const a = view({ vc: vd, settings: on, now: at(9), running: false });
    if (!/on, starts 02:00/.test(a.head) || !/Last: 2026-12-20, tidied 3 notes, 1 idea handed off/.test(a.last) || a.next !== 'Next: tonight 02:00') f.push('view last/next: ' + a.last + ' | ' + a.next);
    if (a.runDisabled) f.push('run now disabled after it ran today');
    const b = view({ vc: { ...vd, date: '2026-12-19', ideas: 0 }, settings: on, now: at(9), running: false });
    if (!/0 ideas handed off/.test(b.last)) f.push('ideas count');
    if (view({ vc: null, settings: on, now: at(9), running: true }).runDisabled) f.push('run now disabled while running');
    const st = (o) => autoStep({ now: at(2, 1), settings: on, st: {}, running: false, paused: false, five: 10, ...o });
    const first = st({});
    if (!first.run || st({ st: first.st, now: at(2, 40) }).run) f.push('automatic run once per night');
    const w = st({ running: true });
    if (w.run || !st({ st: w.st, now: at(9) }).run) f.push('a blocked night starts right after the run');
    const sk = st({ paused: true });
    if (sk.run || st({ st: sk.st, now: at(9) }).run || !/paused/.test(view({ vc: null, settings: on, now: at(9), auto: sk.st }).skip)) f.push('pause skips and says so');
    if (st({ five: 80 }).run || st({ settings: { ...on, enabled: false } }).run) f.push('usage stop and off switch');
    if (!ensureWaiting(`## New\n\n## Done\n- ${lineFor(d).slice(2)}\n`, d).added || ensureWaiting(`## New\n${lineFor(d)}\n`, d).added) f.push('manual run lines');
    const o = view({ vc: null, settings: { enabled: false, startMin: 90 }, now: at(9), running: false });
    if (o.on || o.next !== 'Next: off' || !/off, starts 01:30/.test(o.head) || o.last !== 'Last: none yet') f.push('off state');
    if (view({ vc: null, settings: on, now: at(2, 30), running: false }).next !== 'Next: due now') f.push('due now');
    if (view({ vc: null, settings: on, now: at(9), running: false, qa: { when: '2026-12-21 02:10', text: '3 issues found' } }).qa !== '2026-12-21, 3 issues found' || view({ vc: null, settings: on, now: at(9), running: false }).qa !== '') f.push('app check result row');
    const lines = (t) => t.split('[vault-check ' + d + ']').length - 1;
    if (lines(ensureToday(ensureToday('## New\n\n## Done\n', d).text, d).text) !== 1) f.push('second task the same day');
  }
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
module.exports = { ROLE, todayOf, lineFor, ensureToday, syncDaily, ensureWaiting, queueRun, autoStep, summarize, view, selfTest };
