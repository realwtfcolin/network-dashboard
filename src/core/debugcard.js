'use strict';
// V1.5.54-2: the open debugging tasks for the Debugger card on General tasks. Read only; nothing here writes a file.
// Sources (from Handoffs.md, already parsed into handoffs): open lines addressed to the Debugger, and parked-item chain lines
// ("Parked item needs you (round)", hop n/2) that only Colin can finish. "Open" is HQueue.open (no second rule); a Colin line
// is the same rule minus the addressed-to-a-role test. Identical rows collapse into one row with a count (HQueue.groupDupes).
const HQ = require('./hqueue');
const I = require('./installcmd');
const one = (s) => String(s || '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim();
const isColinLine = (h) => !!(h && h.status === 'open' && !HQ.closedText(h) && one(h.summary || h.text) && (h.needsColin || /^colin$/i.test(one(h.to))) && (HQ.hopInfo(h) || /^debugger$/i.test(one(h.from))));
const isDebugLine = (h) => HQ.open(h) && (/^debugger$/i.test(one(h.to)) || (/^debugger$/i.test(one(h.from)) && !!HQ.hopInfo(h)));   // V1.5.80: the Debugger's own hop 2/2 follow-ups are debugging tasks too

// handoffs: parsed lines; queuedKeys: keys in Tasks.md "## New"; running: the General tasks lane is running now.
function list(handoffs, opts) {
  const o = opts || {}, queued = new Set(o.queuedKeys || []);
  const lines = (Array.isArray(handoffs) ? handoffs : []).filter((h) => isDebugLine(h) || isColinLine(h));
  const rows = HQ.groupDupes(lines).map((g) => {
    const h = g.first, hi = HQ.hopInfo(h), key = HQ.keyOf(h), needsYou = isColinLine(h);
    const body = one(h.summary || h.text);
    const state = needsYou ? 'needs you' : (o.running && queued.has(key) ? 'running' : 'waiting');
    const pm = /\b(?:for|in|of)\s+([A-Z][\w ]{1,40}?)(?:[:.,(]|$)/.exec(body);
    return {
      id: key, source: hi ? 'parked' : needsYou ? 'needs-colin' : 'handoff',
      title: (hi ? `Parked ${hi.ids.slice(0, 2).join(', ')}${hi.ids.length > 2 ? '…' : ''}` : body.replace(/^Handle this open handoff[^:]*:\s*/i, '')).slice(0, 80),
      project: one(h.project) || (pm ? pm[1].trim() : ''), round: hi ? hi.round : '', since: one(h.date), state,
      detail: (hi && hi.why) ? `${hi.why}\n\n${body}` : body, count: g.count, from: one(h.from), to: one(h.to), ref: { date: h.date, from: h.from, to: h.to, type: h.type, text: h.text },
    };
  });
  return rows.sort((a, b) => (b.since > a.since ? 1 : b.since < a.since ? -1 : 0));
}
// 2026-12-21: the card and the queue are ONE list. `queue` is the debugging queue from queuedit.view (Tasks.md plus open lines), so a task that
// waits in Tasks.md is always a row here, and a row that already ran or got stuck is never counted as waiting.
const keyOfEntry = (e) => (e.handoffOnly ? e.id.slice(2) : (/\[(?:hq \w+|bk) ([a-z0-9]+)\]/.exec(e.id) || [, ''])[1] || e.id);
function merge(rows, queue) {
  const by = new Map((queue || []).map((e) => [keyOfEntry(e), e]));
  const out = rows.map((r) => {
    const e = r.state === 'waiting' ? by.get(r.id) : null;
    return e && e.state !== 'waiting' ? { ...r, state: e.state === 'done' ? 'already done' : 'tried, stuck' } : r;
  });
  const have = new Set(rows.map((r) => r.id));
  for (const [key, e] of by) {
    if (e.state !== 'waiting' || have.has(key)) continue;
    out.push({ id: key, source: 'queue', title: String(e.title).slice(0, 80), project: '', round: '', since: '', state: 'waiting', detail: e.title, count: 1, from: '', to: 'Debugger', ref: null });
  }
  return out;
}
const counts = (rows) => { const n = Array.isArray(rows) ? rows.length : 0; return { all: n, badge: HQ.badgeFor(n) }; };
// What the Start button may do: a Colin row never starts by itself; a run in progress or a stop-usage rule disables it with a reason.
function startView(row, ctx) {
  const c = ctx || {};
  if (!row) return { disabled: true, tip: 'Nothing to start' };
  if (row.state === 'needs you') return { disabled: true, tip: 'Only you can finish this: Answer or Dismiss it' };
  if (c.running) return { disabled: true, tip: 'A run is going: wait for it to finish' };
  if (c.usageStop) return { disabled: true, tip: 'Usage is at its limit: it starts again when there is room' };
  return { disabled: false, tip: 'Start the Debugger on this' };
}
// The one General task for a Debugger row, or null; a row already queued is never queued twice (marker key).
function taskFor(row, handoffs, tasksText) {
  const h = (Array.isArray(handoffs) ? handoffs : []).find((x) => HQ.keyOf(x) === (row && row.id));
  if (!h || !isDebugLine(h)) return null;
  const t = HQ.taskFor(h);
  return String(tasksText || '').includes(' ' + t.key + ']') ? { ...t, queued: true } : t;
}
// V1.5.60-3b: the one Debugger task for a blocker (src/core/blockers.js), marked [bk <key>] so it is never queued twice.
function blockerTask(b, tasksText) {
  if (!b) return null;
  const key = HQ.keyOf({ from: 'blocker', to: 'Debugger', text: b.id });
  const text = `Fix a blocker for ${b.project || 'a project'}${b.round ? ` (${b.round})` : ''}: ${b.why}.${b.file ? ` File: ${b.file}.` : ''} Context: ${one(b.reasonText).slice(0, 260) || 'none given'}${b.needsInstall && !(b.installs || []).length ? ` ${I.ASK.replace('<round>', b.round || '')}` : ''} [bk ${key}]`;
  return { role: 'Debugger', key, text, queued: String(tasksText || '').includes(`[bk ${key}]`) };
}

function selfTest() {
  const f = [];
  const H = (o) => ({ status: 'open', from: 'Builder', to: 'Debugger', tag: 'change', date: '2026-12-20', text: 'Check the widget crash', ...o });
  const parked = (n) => H({ from: 'Project Manager', to: 'Colin', needsColin: true, date: '2026-12-19', text: `Parked item needs you (V1.5.${n}) hop 2/2 V1.5.${n}-1. Title: x. Details: could not start` });
  const hs = [H({}), H({}), H({ text: 'Other bug', date: '2026-12-18' }), parked(40), H({ status: 'done' }), H({ text: 'DONE 2026-12-20 x' }), H({ to: 'Builder', text: 'unrelated' })];
  const rows = list(hs);
  if (rows.length !== 3) f.push('rows should be 3 (grouped, open only), got ' + rows.length);
  if (!rows.some((r) => r.count === 2)) f.push('identical tasks must collapse into one row with a count');
  if (rows[0].since < rows[rows.length - 1].since) f.push('newest first');
  if (rows.filter((r) => r.state !== 'needs you').length !== HQ.groupDupes(HQ.openList(hs).filter((h) => /^debugger$/i.test(h.to))).length) f.push('Debugger count must follow the HQueue.open rule');
  const y = rows.find((r) => r.state === 'needs you');
  if (!y || y.source !== 'parked') f.push('a parked to-Colin line must show as needs you');
  else if (!startView(y, {}).disabled) f.push('a needs-you row must not have a Start that bypasses Colin');
  if (startView(rows.find((r) => r.state === 'waiting'), { running: true }).disabled !== true) f.push('Start must be disabled while a run is going');
  if (counts([]).badge !== '' || counts(new Array(120).fill(0)).badge !== '99+' || counts(rows).badge !== '3') f.push('badge: hidden at 0, 99+ cap');
  const open = rows.find((r) => r.state === 'waiting');
  const t = taskFor(open, hs, ''), t2 = taskFor(open, hs, `- ${t && t.text}`);
  if (!t || t.role !== 'Debugger' || t.queued || !t2 || !t2.queued) f.push('one task per row, never a second for the same key');
  if (taskFor(y, hs, '')) f.push('no task is made for a needs-you row');
  const mg = merge(rows, [{ id: '- only in Tasks [hq change zz1] | role: Debugger', title: 'only in Tasks', state: 'waiting' }, { id: 'h:' + open.id, handoffOnly: true, title: 'x', state: 'done' }]);
  if (!mg.some((r) => r.id === 'zz1' && r.state === 'waiting') || mg.find((r) => r.id === open.id).state !== 'already done') f.push('the card must show what the queue holds');
  return f;
}
module.exports = { list, merge, keyOfEntry, counts, startView, taskFor, blockerTask, selfTest };
