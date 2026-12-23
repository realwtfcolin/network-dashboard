'use strict';
// V1.5.60-2: one list of the "needs Colin" blockers (pause file, stop file, failed build, parked item, permission needed) and the
// plan of each action (Resolve, Send to Debugger, Dismiss). Pure: no file is read or written here; src/main-blockers.js does that.
// Parked and permission rows come from the Debugger card's "needs you" rows (debugcard.list, which uses the one HQueue.open rule).
const path = require('path');
const DC = require('./debugcard');
const I = require('./installcmd');
const { DONE } = require('./queueorder');
const { STEPS } = require('./vaultsteps');

const KINDS = ['pause', 'stop', 'failed-build', 'parked', 'permission', 'vault-check'];
const one = (s) => String(s || '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim();
const hash = (s) => { let x = 5381; const t = String(s || ''); for (let i = 0; i < t.length; i++) x = ((x * 33) ^ t.charCodeAt(i)) >>> 0; return x.toString(36); };
const FILE_RE = /^(PAUSED|STOP)-([A-Za-z0-9_]+)\.txt$/;
const PERM_RE = /\b(denied|permission|approval surface|needs? approval|not allowed|allow-?list|allowed tools?|tool list)\b/i;   // V1.5.77: "a tool allowlist limit" is a permission blocker too (The Hive V0.2.0)
// One signature per round (or task) + reason: the same reason after a re-queue means nothing changed (Colin, 2026-12-20). Dates and counts are ignored.
const sigOf = (project, unit, reason) => `${project}|${unit}|${hash(one(reason).toLowerCase().replace(/[0-9]+/g, '#').slice(0, 120))}`;
const SAME_REASON = 'You re-queued this before and it was parked again for the same reason. Nothing changed, so it would fail the same way: fix the reason or ask first.';
// The commands a parked reason names in backticks: what a permission block is waiting for.
const cmdsIn = (text) => [...new Set([...String(text || '').matchAll(/`([^`]{2,170})`/g)].map((m) => m[1].trim()).filter((c) => /^(npm|npx|node|gh|git) /.test(c)))];
/** May the queue pop-up re-queue a parked round or task? The answer never depends on an Inbox message still being there.
 *  { why: '' when it may, allow: exact entries that "Allow and re-queue" would add first }. sigs = every signature this item could have been
 *  re-queued under; allowed/canAllow = the permit rules (a permission block clears once its command is allowed). Pure. */
function requeueCheck({ reason, permission, sigs, done, running, allowed, canAllow }) {
  const perm = permission || PERM_RE.test(String(reason || ''));
  const missing = perm ? cmdsIn(reason).map((c) => `Bash(${c})`).filter((e) => !(allowed && allowed(e))) : [];
  const stuck = missing.filter((e) => !(canAllow && canAllow(e))).map((e) => e.slice(5, -1));
  const why = (sigs || []).some((s) => s && (done || []).includes(s)) ? SAME_REASON
    : stuck.length ? `It needs ${stuck.join(' and ')} allowed, which the app cannot do. Ask in chat, or remove it.`
      : running ? 'A run is going. Wait for it to finish.' : '';
  return { why, allow: why ? [] : missing };
}
const live = (r) => (r && !/^none$/i.test(r) ? r : '');

// The exact setting to change for a permission blocker (shown, never applied).
function fixFor(text) {
  const m = /`([^`]{2,170})`/.exec(String(text || ''));
  const cmd = m ? m[1] : 'the denied command';
  return `Allow it yourself: add "Bash(${cmd})" to "permissions" > "allow" in the vault's .claude/settings.json (or settings.local.json), then run the round again. The dashboard changes nothing here.`;
}

// input: { projects: loadVault projects, files: [{ name, text, mtime }] in Claude/Automation, handoffs, handled: [{ id }] }
function list(input) {
  const o = input || {}, gone = new Set((o.handled || []).map((h) => h && h.id)), out = [];
  const files = Array.isArray(o.files) ? o.files : [], projects = Array.isArray(o.projects) ? o.projects : [];
  const add = (b) => { if (!gone.has(b.id)) out.push(b); };
  for (const p of projects) {
    const round = live(p.currentRound);
    for (const f of files) {
      const m = FILE_RE.exec(f && f.name);
      if (!m || m[2] !== p.slug) continue;
      const pause = m[1] === 'PAUSED';
      if (!pause && p.running) continue;   // a stop request for a run that is still going is not a blocker yet
      const text = one(f.text);
      add({ id: `${pause ? 'pause' : 'stop'}:${p.slug}:${hash(text)}`, kind: pause ? 'pause' : 'stop', project: p.name, slug: p.slug,
        why: pause ? `${p.name} is paused` : `${p.name} has a leftover stop request`, reasonText: text || '(the file gives no reason)', file: f.name, round, since: f.mtime || '',
        resolve: { action: 'delete', file: f.name, text: `Delete ${f.name} in Claude/Automation so ${p.name} can run again` }, fix: '' });
    }
    const r = p.lastReportInfo;
    // V1.5.62: a failed round already went to the Debugger once from the run itself (one Handoffs line, shown on the Debugger card);
    // listing it here too would offer "Send to Debugger" a second time for the same failure.
    if (r && r.problem && /build/i.test(r.result || '') && /fail|error|did not pass|broke/i.test(r.result || '') && !/(went|sent|handed) to the Debugger/i.test(r.result || ''))
      add({ id: `failed-build:${p.slug}:${hash(r.name)}`, kind: 'failed-build', project: p.name, slug: p.slug, why: `The build failed in ${r.round || 'the last round'}`,
        reasonText: one(r.result), file: r.name || '', round: r.round || round, since: r.date ? `${r.date} ${r.time || ''}`.trim() : '', resolve: null, fix: 'Send it to the Debugger, or fix the build yourself and run the round again.' });
  }
  const pm = o.permit || null;   // V1.5.73: { check(entry) -> { ok, why }, declined(entry) -> bool } from Claude/Automation/permit.cjs (the one rule)
  for (const row0 of DC.list(o.handoffs || []).filter((x) => x.state === 'needs you')) {
    // V1.5.77: a line the Debugger rewrote ("The Hive V0.2.0-1 is parked because the Builder may not run ... allow `npm --prefix app run build`") names no project or round in the usual place: find them in the text
    const det0 = `${row0.detail || ''} ${(row0.ref && row0.ref.text) || ''}`;   // the short reason AND the full line (the commands are named in "Asking you to:")
    const round0 = row0.round || (/(V\d+\.\d+\.\d+)-\d+/.exec(det0) || [, ''])[1];
    // A line can name no project (or a wrong word, "in TWEAKS.md"): take the one project that has this round parked.
    // Without it Retry, Mark done and Remove looked in no file and said "Nothing is parked".
    const known = projects.some((x) => x.name === row0.project) ? row0.project : (projects.find((x) => x.name && det0.includes(x.name)) || {}).name;
    const holders = !known && round0 && o.parkedRounds ? projects.filter((x) => o.parkedRounds.has(`${x.name}|${round0}`)) : [];
    if (!known && round0 && o.parkedRounds && !holders.length) continue;   // parked nowhere: stale
    const row = { ...row0, project: known || (holders.length === 1 ? holders[0].name : ''), round: round0 };
    const hasCmd = /`(?:npm|node) [^`]{2,170}`/.test(det0);
    const blocked = PERM_RE.test(det0) || (hasCmd && /\b(allow|may not (?:run|use)|cannot run|not permitted)\b/i.test(det0)), p = projects.find((x) => x.name === row.project);
    // V1.5.77: a round that is not parked any more has nothing to answer: the item is stale and is not listed (Re-queue used to say "Nothing is parked ... any more").
    if (o.parkedRounds && row.round && row.project && !o.parkedRounds.has(`${row.project}|${row.round}`)) continue;
    // every item this line names is closed (Done, Removed or its round replaced): nothing left to answer
    const items = det0.match(/V\d+\.\d+\.\d+-\d+/g) || [];
    if (o.closedItems && row.project && items.length && items.every((i) => o.closedItems.has(`${row.project}|${i}`))) continue;
    // every command named in backticks (`npm --prefix app run build`, `npm --prefix app test`): Allow adds each exact one after one confirm
    // V1.5.122: a permission item only when a command is named; "denied" alone (WebSearch) is a parked item with Retry / Mark done / Remove
    const cmds = blocked ? cmdsIn(det0) : [], perm = cmds.length > 0, cands = cmds.map((c) => `Bash(${c})`), entry = cands[0] || '';
    if (perm && pm && cands.length && cands.every((e) => pm.declined(e))) continue;   // Colin declined these exact entries: not asked again unless he raises it
    const oks = perm && pm ? cands.filter((e) => pm.check(e).ok && !pm.declined(e)) : [], bad = perm && pm ? cands.map((e) => pm.check(e)).find((c) => !c.ok) : null;
    const ck = oks.length ? { ok: true, why: '' } : { ok: false, why: bad ? bad.why : 'The app cannot check this command, so ask in chat.' };
    const refused = perm && !ck.ok && !!bad;   // refused by the permit rule: show its reason, never mention Allow
    add({ installs: I.findIn(det0), needsInstall: I.needsInstall(det0), entry, entries: cands, allow: ck.ok ? { entry: oks[0], entries: oks } : null, allowWhy: perm && !ck.ok ? ck.why : '', id: `${perm ? 'permission' : 'parked'}:${row.id}`, kind: perm ? 'permission' : 'parked', project: row.project || '', slug: p ? p.slug : '',
      why: perm ? `A permission is needed${row.round ? ` in ${row.round}` : ''}` : `Parked item needs you${row.round ? ` (${row.round})` : ''}`, reasonText: row.detail, file: '', round: row.round, since: row.since,
      // V1.5.71: Resolve on a parked item = Re-queue its round (the parked marks come off, nothing runs). Before, it had no Resolve at all, so a
      // run that was parked for a reason that is gone (a missing sketch that now exists) could only be dismissed or sent to the Debugger.
      // V1.5.77: Re-queue only when something may have changed: a round that was re-queued before and came back parked for the same reason is not offered again (it would fail the same way).
      spent: /still parked after the Debugger/i.test(String(row.detail || '')),
      sig: perm || !row.round ? '' : sigOf(row.project, row.round, row.detail),
      resolve: !perm && row.round && row.project ? { action: 'requeue', round: row.round, text: `Re-queue ${row.round}: put it back in the queue`,
        disabledWhy: (o.requeuedSigs || []).includes(sigOf(row.project, row.round, row.detail)) ? SAME_REASON : '' } : null,
      fix: refused ? `The app cannot add this: ${ck.why} Decline closes it, or ask in chat.` : perm ? fixFor(row.detail) : 'Re-queue the round (Resolve) once the reason is gone, or send it to the Debugger.', ref: row.ref,
      // V1.5.75-3: plain fields for the permission pop-up (a default when the source gives none)
      summary: refused ? `${row.round || 'A round'} was stopped on a command the app cannot add. ${ck.why}` : perm ? `${row.round || 'A round'} was stopped because the Builder may not run ${entry ? entry.replace(/^Bash\(|\)$/g, '') : 'a command'}. Allow adds only that one exact command.` : '',
      risk: refused ? 'Nothing is added from here.' : perm ? 'Low: only the exact command named above is added; it can be removed from the allowlist later.' : '',
      safer: perm ? 'Send it to the Debugger to find another way, or Deny and the entry is not asked about again.' : '' });
  }
  // V1.5.111-3: a failed Vault check step (its one Open line, written by vaultsteps.js): Send to Debugger or Dismiss only
  for (const h of o.handoffs || []) {
    const text = String((h && h.text) || ''), m = h && h.status === 'open' && /\[vault-step (\w+)\]/.exec(text);
    const step = m && STEPS.find((x) => x.id === m[1]);
    if (!step) continue;
    add({ id: `vault-check:${step.id}:${hash(h.date + text)}`, kind: 'vault-check', step: step.id, project: '', slug: '', why: `Vault check: ${step.title} failed`,
      reasonText: one((/Details:\s*(.*?)\s*\[vault-step/.exec(text) || [, ''])[1]), file: '', round: '', since: h.date, resolve: null, fix: 'Send it to the Debugger, or dismiss it.',
      ref: { date: h.date, from: h.from, to: h.to, type: h.type, text: h.text } });
  }
  // V1.5.107-3: one card per parked item: two handoff lines naming the same item make one row (the permission one wins).
  const itemOf = (b) => ((b.kind === 'parked' || b.kind === 'permission') && b.round ? (/V\d+\.\d+\.\d+-\d+/.exec(`${b.reasonText || ''} ${(b.ref && b.ref.text) || ''}`) || [''])[0] : '');
  const one1 = new Map(), twins = new Map();
  for (const b of out) {
    const id = itemOf(b), had = one1.get(`${b.project}|${id}`);
    if (id && b.ref) twins.set(`${b.project}|${id}`, [...(twins.get(`${b.project}|${id}`) || []), b.ref]);
    if (id && (!had || (had.kind === 'parked' && b.kind === 'permission'))) one1.set(`${b.project}|${id}`, b);
  }
  for (const [k, b] of one1) if (twins.has(k)) b.refs = twins.get(k);   // clearing the card clears every line of that item
  return out.filter((b) => !itemOf(b) || one1.get(`${b.project}|${itemOf(b)}`) === b);
}

// The open blocker that stops this run, or null. Run and Auto use this. A pause or stop file stops the whole project; anything else only its own
// round, so a parked item never blocks the rest of the queue (Colin, 2026-12-21).
const blockFor = (blockers, project, round) => (Array.isArray(blockers) ? blockers : []).find((b) => b.project === project && (b.kind === 'pause' || b.kind === 'stop' || (!!round && b.round === round))) || null;

// Resolve may only remove PAUSED-<slug>.txt or STOP-<slug>.txt of the named project, directly inside the Automation folder, never while it runs.
function checkRemove(file, slug, dir, running) {
  const name = String(file || '');
  if (!dir || !slug) return { ok: false, error: 'Unknown project or folder.' };
  if (/[\\/]|\.\./.test(name) || /^\.lock-/.test(name)) return { ok: false, error: `Refused: ${name || 'that file'} is not a pause or stop file.` };
  const m = FILE_RE.exec(name);
  if (!m) return { ok: false, error: `Refused: only PAUSED-${slug}.txt or STOP-${slug}.txt can be removed.` };
  if (m[2] !== slug) return { ok: false, error: `Refused: ${name} belongs to another project.` };
  const base = path.resolve(dir), full = path.resolve(base, name);
  if (path.dirname(full) !== base) return { ok: false, error: 'Refused: the file is not inside Claude/Automation.' };
  if (running) return { ok: false, error: 'Refused: this project\'s run is still going. Wait for it to finish.' };
  return { ok: true, full };
}

const PARKED_TAIL = / ?\*\*needs Colin \(parked(?: \d{4}-\d{2}-\d{2})?\):\*\*.*$/i;
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Re-queue a round in TWEAKS.md text: strip the parked mark from every item of that round (and, when asked and CURRENT ROUND is none, point it at the round).
 *  Pure. Returns { text, ids } (ids = the items that were un-parked; empty = nothing to do). */
function requeueText(text, round, setCurrent) {
  const src = String(text || ''), lines = src.split('\n'), head = new RegExp('^##\\s+' + esc(round) + '\\b'), ids = [];
  let inSec = false;
  const out = lines.map((l) => {
    if (/^##\s/.test(l)) inSec = head.test(l);
    const m = inSec && new RegExp('^- \\*\\*(' + esc(round) + '-\\d+)\\*\\*').exec(l);
    if (!m || !PARKED_TAIL.test(l.replace(/\r$/, ''))) return l;
    ids.push(m[1]);
    return l.replace(/\r$/, '').replace(PARKED_TAIL, '') + (l.endsWith('\r') ? '\r' : '');
  });
  let res = out.join('\n');
  if (ids.length && setCurrent) res = res.replace(/\*\*CURRENT ROUND:\s*(none|n\/a|na)\s*\*\*/i, '**CURRENT ROUND: ' + round + '**');
  return { text: res, ids };
}

/** V1.5.93-2: a re-queued round that later rounds have already passed is renamed to the next free version after the newest one (heading, item ids, CURRENT ROUND),
 *  with a history line under the heading. A round that is still the newest keeps its name. Never reuses a version. Pure. Returns { text, round, renamed, from }. */
function renameIfPassed(text, round, date) {
  const QO = require('./queueorder'), src = String(text || ''), lines = src.split('\n');
  const sv = (id) => id.slice(1).split('.').map(Number), cmp = (a, b) => { const x = sv(a), y = sv(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
  const ids = lines.map((l) => /^##\s+(V\d+\.\d+\.\d+)(?![\d.])/.exec(l)).filter(Boolean).map((m) => m[1]);
  if (!ids.includes(round)) return { text: src, round, renamed: false, from: round };
  const newest = ids.reduce((a, b) => (cmp(a, b) >= 0 ? a : b));
  if (cmp(round, newest) >= 0) return { text: src, round, renamed: false, from: round };
  const p = sv(newest); let n = p[2] + 1;
  while (ids.includes(`V${p[0]}.${p[1]}.${n}`)) n++;
  const next = `V${p[0]}.${p[1]}.${n}`, map = { [round]: next }, head = new RegExp('^##\\s+' + esc(round) + '(?![\\d.])');
  let inSec = false;
  const out = [];
  for (const l of lines) {
    if (/^##\s/.test(l)) { inSec = head.test(l); out.push(inSec ? QO.relabel(l, map) : l); if (inSec) out.push(`- Re-queued ${date || ''}: was ${round}, renamed to ${next} on re-queue because later rounds had passed it.`); continue; }
    out.push(inSec ? QO.relabel(l, map) : l);
  }
  const res = out.join('\n').replace(new RegExp('(\\*\\*CURRENT ROUND:\\s*)' + esc(round) + '(?![\\d.])'), '$1' + next);
  return { text: res, round: next, renamed: true, from: round };
}

const stamp = (now) => { const d = new Date(now || Date.now()), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
/** Close the parked items of a round in TWEAKS.md text: the mark comes off and "Done (Colin date)" or "Removed (Colin date)" goes on. Pure. */
function closeText(text, round, how, date) {
  const q = requeueText(text, round, false);
  let res = q.text;
  for (const id of q.ids) res = res.replace(new RegExp('^- \\*\\*' + esc(id) + '\\*\\*[^\\r\\n]*', 'm'), (l) => `${l} ${how === 'remove' ? 'Removed' : 'Done'} (Colin ${date}).`);
  return { text: res, ids: q.ids };
}

const WHAT = { resolve: 'Resolved', debug: 'Sent to the Debugger', dismiss: 'Dismissed', done: 'Marked done', remove: 'Removed' };

// What one action does, as data. ctx: { confirmed, running, dir, tasksText, note, now }. Main does exactly this and nothing more.
function plan(action, b, ctx) {
  const c = ctx || {}, none = { deletes: [], task: null, handled: null };
  if (!WHAT[action]) return { ok: false, error: 'Unknown action.', ...none };
  if (!b) return { ok: true, gone: true, ...none };   // V1.5.78: already handled or no longer there: that is the goal, not an error (the item just leaves the list)
  let res = { ok: true, ...none };
  if (action === 'resolve' && b.kind === 'permission') {   // V1.5.73: Allow: that one exact entry, after a confirm; then its round is re-queued
    if (!b.allow) return { ok: false, error: b.allowWhy || b.fix || 'This one is a question for Colin in chat.', ...none };
    if (c.confirmed !== true) return { ok: false, error: 'Confirm first: nothing was changed.', ...none };
    if (b.round && c.running) return { ok: false, error: 'Refused: this project\'s run is still going. Wait for it to finish.', ...none };
    const q = b.round ? requeueText(c.tweaksText, b.round, false) : { ids: [] };
    res.permission = { action: 'allow', entry: b.allow.entry, entries: b.allow.entries || [b.allow.entry], why: one(b.reasonText).slice(0, 160) };
    if (q.ids.length) res.requeue = { round: b.round, ids: q.ids };
    res.handled = { id: b.id, how: 'allowed', at: stamp(c.now) };
  } else if (action === 'resolve') {
    if (!b.resolve) return { ok: false, error: b.fix || 'Only you can fix this one.', ...none };
    if (b.resolve.action === 'requeue') {   // V1.5.71: nothing is deleted; the parked marks of that round come off
      if (b.resolve.disabledWhy) return { ok: false, error: b.resolve.disabledWhy, ...none };   // V1.5.77: same blocker as the last re-queue
      if (c.confirmed !== true) return { ok: false, error: 'Confirm first: nothing was changed.', ...none };
      if (c.running) return { ok: false, error: 'Refused: this project\'s run is still going. Wait for it to finish.', ...none };
      const q = requeueText(c.tweaksText, b.resolve.round, false);
      if (!q.ids.length) return { ok: false, error: `Nothing is parked in ${b.resolve.round} any more.`, ...none };
      res.requeue = { round: b.resolve.round, ids: q.ids, sig: b.sig || '' };
      res.handled = { id: b.id, how: 'requeued', at: stamp(c.now) };
    } else {
    if (c.confirmed !== true) return { ok: false, error: 'Confirm first: nothing was deleted.', ...none };
    const chk = checkRemove(b.resolve.file, b.slug, c.dir, c.running);
    if (!chk.ok) return { ok: false, error: chk.error, ...none };
    res.deletes = [chk.full];
    }
  } else if (action === 'done' || action === 'remove') {   // Colin closes a parked item: it leaves the queue for good
    if (b.kind !== 'parked' || !b.round) return { ok: false, error: 'Only a parked round item can be closed this way.', ...none };
    if (c.confirmed !== true) return { ok: false, error: 'Confirm first: nothing was changed.', ...none };
    if (c.running) return { ok: false, error: 'Refused: this project\'s run is still going. Wait for it to finish.', ...none };
    const q = closeText(c.tweaksText, b.round, action, stamp(c.now).slice(0, 10));
    if (!q.ids.length) return { ok: false, error: `Nothing is parked in ${b.round} any more.`, ...none };
    res.close = { round: b.round, how: action, ids: q.ids };
    res.handled = { id: b.id, how: action, at: stamp(c.now) };
  } else if (action === 'debug') {
    // 2026-12-22: the Debugger already tried and the blocker is unchanged: sending it again only repeats the run.
    if (/still parked after the Debugger/i.test(String(b.reasonText || ''))) return { ok: false, error: `The Debugger already tried this and nothing has changed. It needs ${b.allow ? 'your Allow or ' : ''}a hand step first.`, ...none };
    res.task = DC.blockerTask(b, c.tasksText);
    res.handled = { id: b.id, how: 'sent', at: stamp(c.now) };
  } else {
    if (b.kind === 'parked' && b.round && b.project) return { ok: false, error: 'A parked item cannot just be hidden: Retry, Mark done or Remove it.', ...none };
    res.handled = { id: b.id, how: b.kind === 'permission' && b.entry ? 'declined' : 'dismissed', note: one(c.note).slice(0, 200), at: stamp(c.now) };
    if (b.kind === 'permission' && b.entry) res.permission = { action: 'decline', entry: b.entry, entries: b.entries && b.entries.length ? b.entries : [b.entry], why: one(c.note || b.reasonText).slice(0, 160) };   // V1.5.73: Decline is remembered
  }
  const what = `${res.permission ? (res.permission.action === 'allow' ? 'Allowed ' : 'Declined ') + res.permission.entries.join(', ') + (res.requeue ? ' and re-queued ' + res.requeue.round : '') : res.requeue ? 'Re-queued ' + res.requeue.round + ' (' + res.requeue.ids.join(', ') + ')' : res.close ? WHAT[action] + ' ' + res.close.ids.join(', ') : WHAT[action]}: ${b.why}${b.file ? ` (${b.file})` : ''}${action === 'dismiss' && res.handled.note ? `. Note: ${res.handled.note}` : ''}`;
  res.activity = { at: stamp(c.now), action, kind: b.kind, project: b.project, file: b.file || '', text: what };
  res.logLine = `- ${stamp(c.now)} | ${b.round || 'n/a'} | OK | Colin | n/a | n/a | 0 | n/a | ${res.deletes.length} | Blocker ${what.replace(/\|/g, '/')}`;
  return res;
}

/** One project's TWEAKS.md: parked = rounds that still hold an open parked item; closed = item ids that are Done, Removed, or in a
 *  round a newer heading says it "replaces" (such a round is not parked any more either). Pure. */
function parkedState(text) {
  const src = String(text || ''), parked = new Set(), closed = new Set(), replaced = new Set();
  for (const m of src.matchAll(/^##\s+V\d+\.\d+\.\d+[^\n]*?\breplaces (V\d+\.\d+\.\d+)/gm)) replaced.add(m[1]);
  let cur = '';
  for (const l of src.split(/\r?\n/)) {
    const h = /^##\s+(\S+?):/.exec(l); if (h) cur = h[1];
    const m = /^- \*\*((V\d+\.\d+\.\d+)-\d+)\*\*/.exec(l);
    if (!m) continue;
    if (DONE.test(l) || replaced.has(m[2])) closed.add(m[1]);
    else if (cur && PARKED_TAIL.test(l)) parked.add(cur);
  }
  return { parked, closed };
}

/** round -> the reasons of its parked items in TWEAKS.md text (finished and removed items left out). Pure. */
function parkedReasons(text) {
  const out = {};
  for (const l of String(text || '').split(/\r?\n/)) {
    const m = /^- \*\*(V\d+\.\d+\.\d+)-\d+\*\*/.exec(l), t = m && PARKED_TAIL.exec(l);
    if (t && !DONE.test(l)) out[m[1]] = `${out[m[1]] ? out[m[1]] + ' ' : ''}${t[0].replace(/^ ?\*\*[^*]*\*\*\s*/, '')}`;
  }
  return out;
}

function selfTest() {
  const f = [], dir = path.resolve('/tmp/auto');
  const P = (o) => ({ name: 'Proj', slug: 'Proj', currentRound: 'V1.2.3', running: false, ...o });
  const files = [{ name: 'PAUSED-Proj.txt', text: 'Paused: build failed twice', mtime: '2026-12-20' }, { name: 'STOP-Other.txt', text: 'x' }, { name: '.lock-Proj', text: '1' }, { name: 'STOP-Proj.txt', text: 'Stop requested' }];
  const parked = { status: 'open', from: 'Project Manager', to: 'Colin', needsColin: true, date: '2026-12-19', project: 'Proj', text: 'Parked item needs you (V1.2.3) hop 2/2 V1.2.3-1. Title: x. Details: could not start' };
  const perm = { ...parked, text: 'Parked item needs you (V1.2.3) hop 2/2 V1.2.3-2. Title: y. Details: `npm run ui:build` was denied' };
  const rep = { name: 'Round Report 2026-12-20 1200.md', problem: true, result: 'FAILED: the build failed', round: 'V1.2.3', date: '2026-12-20', time: '12:00' };
  const bs = list({ projects: [P({ lastReportInfo: rep }), P({ name: 'Other', slug: 'Other', running: true })], files, handoffs: [parked, perm] });
  const k = (x) => bs.filter((b) => b.kind === x);
  if (k('pause').length !== 1 || k('stop').length !== 1 || k('failed-build').length !== 1 || k('parked').length !== 1 || k('permission').length !== 1) f.push('kinds: ' + bs.map((b) => b.kind).join(','));
  if (bs.some((b) => b.slug === 'Other')) f.push('a stop request of a running project is not a blocker');
  if (bs.some((b) => !KINDS.includes(b.kind) || !b.id || !('resolve' in b))) f.push('row shape');
  if (k('permission')[0].resolve !== null || !/Bash\(npm run ui:build\)/.test(k('permission')[0].fix)) f.push('permission: no resolve, exact setting shown');
  if (!k('pause')[0].resolve || k('pause')[0].resolve.file !== 'PAUSED-Proj.txt') f.push('pause resolve names its file');
  if (list({ projects: [P()], files, handled: [{ id: k('pause')[0].id }] }).some((b) => b.kind === 'pause')) f.push('handled blocker still listed');
  // V1.5.62: a failed build that the run already sent to the Debugger (one Handoffs line) is not a second blocker to send again.
  const sent = { ...rep, result: 'NEEDS YOU. Stopped: needs you. 1 round or step failed and went to the Debugger; nothing is run again on its own. The build check failed.' };
  if (list({ projects: [P({ lastReportInfo: sent })], files: [] }).some((b) => b.kind === 'failed-build')) f.push('a failure that went to the Debugger must not be listed again as a failed build');
  // checkRemove: only this project's PAUSED-/STOP- file, inside the folder, never while running
  if (!checkRemove('PAUSED-Proj.txt', 'Proj', dir, false).ok || !checkRemove('STOP-Proj.txt', 'Proj', dir, false).ok) f.push('own pause/stop file refused');
  for (const bad of ['.lock-Proj', '../PAUSED-Proj.txt', 'sub/PAUSED-Proj.txt', 'sub\\PAUSED-Proj.txt', 'PAUSED-Other.txt', 'notes.txt', '', 'PAUSED-Proj.txt.bak'])
    if (checkRemove(bad, 'Proj', dir, false).ok) f.push('must refuse ' + JSON.stringify(bad));
  if (checkRemove('PAUSED-Proj.txt', 'Proj', dir, true).ok) f.push('running project must be refused');
  // plans: no delete without confirm; Dismiss and Send to Debugger never delete; each action has one Activity line and one log line
  const pb = k('pause')[0];
  if (plan('resolve', pb, { dir }).deletes.length || plan('resolve', pb, { dir }).ok) f.push('resolve without confirm');
  const ok = plan('resolve', pb, { dir, confirmed: true });
  if (!ok.ok || ok.deletes.length !== 1 || path.basename(ok.deletes[0]) !== 'PAUSED-Proj.txt') f.push('confirmed resolve');
  if (plan('resolve', pb, { dir, confirmed: true, running: true }).deletes.length) f.push('resolve while running');
  if (plan('resolve', k('permission')[0], { dir, confirmed: true }).ok) f.push('permission resolve must change nothing');
  const d = plan('debug', pb, { tasksText: '' }), x = plan('dismiss', pb, { note: 'fixed by hand' });
  if (d.deletes.length || x.deletes.length) f.push('Dismiss or Send to Debugger deleted a file');
  if (!d.task || d.task.role !== 'Debugger' || !plan('debug', pb, { tasksText: `- ${d.task.text} | role: Debugger` }).task.queued) f.push('one Debugger task, never a second');
  if (plan('debug', { ...pb, reasonText: "V1-1 is still parked after the Debugger's try (V1)." }, { tasksText: '' }).task) f.push('a spent blocker must not be sent to the Debugger again');
  if (x.handled.how !== 'dismissed' ||/APPROVED/.test(x.logLine) || !/fixed by hand/.test(x.activity.text)) f.push('dismiss note / no automatic APPROVED');
  for (const r of [ok, d, x]) if (!r.activity || !r.logLine || r.logLine.split('\n').length !== 1 || !/^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} \|/.test(r.logLine)) f.push('each action writes one Activity and one log line');
  const pr = parkedReasons('- **V1.0.1-1** (role: Builder). a. **needs Colin (parked 2026-12-20):** no sketch\r\n- **V1.0.1-2** (role: Builder). b. Done 2026-12-21.\r\n');
  if (pr['V1.0.1'] !== 'no sketch') f.push('parkedReasons: ' + JSON.stringify(pr));
  const s1 = sigOf('P', 'V1.0.1', 'no sketch 3'), can = (o) => requeueCheck({ done: [], allowed: (e) => e === 'Bash(npm run build)', canAllow: (e) => /npm/.test(e), ...o });
  if (s1 !== sigOf('P', 'V1.0.1', 'No sketch 4') || can({ reason: 'no sketch', sigs: [s1] }).why || !can({ reason: 'no sketch', sigs: [s1], done: [s1] }).why
    || can({ reason: '`npm run build` was denied' }).why || can({ reason: '`npm run build` was denied' }).allow.length || can({ reason: '`npm test` was denied' }).allow[0] !== 'Bash(npm test)'
    || !can({ reason: '`gh auth status` was denied' }).why || can({ reason: 'permission denied' }).why || !can({ reason: 'x', running: true }).why) f.push('requeueCheck: same reason, missing permission and running');
  if (plan('zap', pb, {}).ok) f.push('an unknown action must fail');
  // V1.5.78: an action on an item that is already gone is a quiet success (it only leaves the list), never an error, and changes nothing
  for (const a of ['resolve', 'debug', 'dismiss']) { const g = plan(a, null, { confirmed: true }); if (!g.ok || !g.gone || g.deletes.length || g.task || g.handled || g.requeue || g.permission) f.push('action on a gone item must succeed quietly and change nothing: ' + a); }
  // a blocked round is not offered: blockFor finds it; after Dismiss (handled) it is gone
  if (!blockFor(bs, 'Proj', 'V1.2.3') || blockFor(bs, 'Nobody', 'V1.2.3')) f.push('blockFor');
  const after = list({ projects: [P()], files: [files[0]], handled: [x.handled] });
  if (blockFor(after, 'Proj', 'V1.2.3')) f.push('a dismissed blocker must not block');
  // V1.5.71: Resolve on a parked item re-queues its round (marks off, nothing deleted, nothing run), with a confirm, never while running
  const T = ['**CURRENT ROUND: none**', '', '## V9.1.1: A', '- **V9.1.1-1** (role: Builder). One. **needs Colin (parked 2026-12-20):** The Builder is blocked: no sketch.', '- **V9.1.1-2** (role: Art Director). Two.', '- **V9.1.1-3** (role: Builder). Three. **needs Colin (parked 2026-12-20):** blocked', '', '## V9.1.2: B', '- **V9.1.2-1** (role: Builder). Other. **needs Colin (parked 2026-12-20):** x', '', '## Done', ''].join('\n');
  const q = requeueText(T, 'V9.1.1', true);
  if (q.ids.join() !== 'V9.1.1-1,V9.1.1-3' || /parked/.test(q.text.split('## V9.1.2')[0]) || !/parked 2026-12-20/.test(q.text.split('## V9.1.2')[1]) || !/CURRENT ROUND: V9.1.1\*\*/.test(q.text)) f.push('requeueText: only that round loses its parked marks, CURRENT ROUND points at it');
  if (!/- \*\*V9\.1\.1-1\*\* \(role: Builder\)\. One\.\n/.test(q.text)) f.push('requeueText: the item text must stay exactly as written');
  if (requeueText(T, 'V9.1.1', false).text.includes('CURRENT ROUND: V9.1.1') || requeueText(T.replace('none', 'V9.1.2'), 'V9.1.1', true).text.includes('CURRENT ROUND: V9.1.1')) f.push('requeueText: CURRENT ROUND is set only when asked and only when it was none');
  if (requeueText(T, 'V9.9.9', true).ids.length) f.push('requeueText: an unknown round changes nothing');
  const pk = list({ projects: [P({ currentRound: 'none' })], files: [], handoffs: [parked] }).find((b) => b.kind === 'parked');
  if (!pk || !pk.resolve || pk.resolve.action !== 'requeue' || pk.resolve.round !== 'V1.2.3') f.push('a parked item with a round must offer Re-queue as its Resolve');
  const rq = plan('resolve', pk, { confirmed: true, tweaksText: T.replace(/V9\.1\.1/g, 'V1.2.3') });
  if (!rq.ok || rq.deletes.length || !rq.requeue || rq.requeue.ids.length !== 2 || rq.handled.how !== 'requeued') f.push('confirmed re-queue: marks off, no file deleted, handled');
  if (plan('resolve', pk, { tweaksText: T }).ok || plan('resolve', pk, { confirmed: true, running: true, tweaksText: T }).ok || plan('resolve', pk, { confirmed: true, tweaksText: '## Done' }).ok) f.push('re-queue needs the confirm, no running run and something parked');
  // V1.5.73: Allow / Decline on a missing-permission item: one exact entry, a confirm, the rule file decides, wildcards and always-ask kinds stay a chat ask
  let permit = null;
  try { permit = require('../../../../Claude/Automation/permit.cjs'); } catch { /* the dashboard project outside its vault: the permission checks are skipped */ }
  if (!permit) return f;
  const pmod = { check: permit.check, declined: () => false };
  const mk = (cmd) => list({ projects: [P({ currentRound: 'none' })], files: [], permit: pmod, handoffs: [{ ...parked, text: 'Parked item needs you (V1.2.3) hop 2/2 V1.2.3-2. Title: y. Details: `' + cmd + '` was denied' }] }).find((b) => b.kind === 'permission');
  const ui = mk('npm run ui:build'), wild = mk('npm run *'), del = mk('git push');
  if (!ui || !ui.allow || ui.allow.entry !== 'Bash(npm run ui:build)') f.push('permission row: Allow offers the exact entry');
  if (!ui || !ui.summary || !ui.risk || !ui.safer) f.push('V1.5.75: a permission row always has a summary, risk and safer default');
  if ((wild && wild.allow) || (del && del.allow) || !wild || !wild.allowWhy) f.push('a wildcard or push entry must not be offered (chat ask with a reason)');
  const al = plan('resolve', ui, { confirmed: true, tweaksText: T.replace(/V9\.1\.1/g, 'V1.2.3') });
  if (!al.ok || !al.permission || al.permission.action !== 'allow' || al.permission.entry !== 'Bash(npm run ui:build)' || al.deletes.length || al.handled.how !== 'allowed') f.push('confirmed Allow: that one entry, nothing deleted');
  if (plan('resolve', ui, { tweaksText: T }).ok || plan('resolve', wild, { confirmed: true }).ok || plan('resolve', ui, { confirmed: true, running: true, tweaksText: T.replace(/V9\.1\.1/g, 'V1.2.3') }).ok && ui.round) f.push('Allow needs the confirm, never for a refused entry');
  const dc = plan('dismiss', ui, { note: 'not needed' });
  if (!dc.ok || !dc.permission || dc.permission.action !== 'decline' || dc.handled.how !== 'declined') f.push('Decline is remembered');
  if (list({ projects: [P({ currentRound: 'none' })], files: [], permit: { check: permit.check, declined: (e) => e === 'Bash(npm run ui:build)' }, handoffs: [{ ...parked, text: 'Parked item needs you (V1.2.3) hop 2/2 V1.2.3-2. Title: y. Details: `npm run ui:build` was denied' }] }).some((b) => b.kind === 'permission')) f.push('a declined entry must not be asked again');
  if (del && /\bAllow\b/.test(`${del.summary} ${del.fix} ${del.risk}`)) f.push('a refused entry must not mention Allow');
  // V1.5.122: "denied" with no command (WebSearch) is a parked item: Retry / Mark done / Remove, no Allow anywhere
  const ws = list({ projects: [P({ currentRound: 'none' })], files: [], permit: pmod, handoffs: [{ ...parked, text: 'Parked item needs you (V1.2.3) hop 2/2 V1.2.3-1. Title: y. Details: WebSearch was denied' }] })[0];
  if (!ws || ws.kind !== 'parked' || !ws.resolve || ws.resolve.action !== 'requeue' || /\ballow/i.test(`${ws.why} ${ws.fix} ${ws.summary}`) || !plan('done', ws, { confirmed: true, tweaksText: '## V1.2.3: x\n- **V1.2.3-1** (role: Builder). a **needs Colin (parked 2026-12-20):** denied' }).ok) f.push('WebSearch denied must be a parked item with Retry / Mark done / Remove');
  // closed or replaced items clear themselves, with every line about them
  const st = parkedState('## V1.2.3: a\n- **V1.2.3-1** (role: Builder). a **needs Colin (parked 2026-12-20):** x\n\n## V1.2.4: b (replaces V1.2.3)\n- **V1.2.4-1** (role: Builder). b\n');
  if (st.parked.size || !st.closed.has('V1.2.3-1')) f.push('parkedState: a replaced round is not parked');
  const two = [parked, { ...parked, from: 'Debugger', text: "In short: V1.2.3-1 is still parked after the Debugger's try (V1.2.3). Title: Parked item needs you (V1.2.3) needs Colin" }];
  const tw = list({ projects: [P({ currentRound: 'none' })], files: [], handoffs: two });
  if (tw.length !== 1 || (tw[0].refs || []).length !== 2) f.push('both lines of one item are on its one card');
  if (list({ projects: [P({ currentRound: 'none' })], files: [], handoffs: two, closedItems: new Set(['Proj|V1.2.3-1']) }).length) f.push('a closed item clears its Inbox lines');
  // V1.5.77 (The Hive, V0.2.0): "a tool allowlist limit" naming two commands is a permission item with Allow for BOTH exact entries, never just Re-queue
  const hv = { ...parked, project: 'The Hive', from: 'Debugger', text: 'Parked item needs you (V0.2.0) hop 2/2 V0.2.0-1. Title: x. Asking you to: add the narrowest single entries the Builder needs on The Hive: `npm --prefix app run build`, then `npm --prefix app test`. Details: a tool allowlist limit' };
  const HP = P({ name: 'The Hive', slug: 'The_Hive', currentRound: 'none' }), live = new Set(['The Hive|V0.2.0']);
  const hb = list({ projects: [HP], files: [], permit: pmod, handoffs: [hv], parkedRounds: live }).find((b) => b.project === 'The Hive');
  if (!hb || hb.kind !== 'permission') f.push('an allowlist-limit item must be a permission item (Allow / Decline), not a parked item with Re-queue: ' + (hb && hb.kind));
  else {
    if (!hb.allow || hb.allow.entries.join() !== 'Bash(npm --prefix app run build),Bash(npm --prefix app test)') f.push('Allow must offer both exact entries: ' + JSON.stringify(hb.allow));
    if (hb.resolve) f.push('a permission item must never offer Re-queue');
    const al2 = plan('resolve', hb, { confirmed: true, tweaksText: '## V0.2.0: x\n- **V0.2.0-1** (role: Builder). a **needs Colin (parked 2026-12-20):** blocked' });
    if (!al2.ok || al2.permission.entries.length !== 2 || !al2.requeue) f.push('confirmed Allow: both entries, then the round is re-queued');
    const dc2 = plan('dismiss', hb, {});
    if (!dc2.permission || dc2.permission.entries.length !== 2) f.push('Decline remembers both entries');
  }
  // a round that is not parked any more: its item is gone (stale), not shown with a Re-queue that says "nothing is parked"
  if (list({ projects: [HP], files: [], permit: pmod, handoffs: [hv], parkedRounds: new Set() }).some((b) => b.project === 'The Hive')) f.push('a stale item (its round is not parked any more) must not be listed');
  // Re-queue is not offered twice for the same reason
  const pk2 = { ...parked, project: 'Proj', text: 'Parked item needs you (V1.2.3) hop 2/2 V1.2.3-1. Title: x. Details: The Builder is blocked: the sketch is missing 12' };
  const first = list({ projects: [P({ currentRound: 'none' })], files: [], permit: pmod, handoffs: [pk2], parkedRounds: new Set(['Proj|V1.2.3']) }).find((b) => b.kind === 'parked');
  if (!first || !first.resolve || first.resolve.disabledWhy) f.push('a first Re-queue is offered');
  const again = list({ projects: [P({ currentRound: 'none' })], files: [], permit: pmod, handoffs: [{ ...pk2, text: pk2.text.replace('missing 12', 'missing 47') }], parkedRounds: new Set(['Proj|V1.2.3']), requeuedSigs: [first.sig] }).find((b) => b.kind === 'parked');
  if (!again || !again.resolve || !again.resolve.disabledWhy || plan('resolve', again, { confirmed: true, tweaksText: T.replace(/V9\.1\.1/g, 'V1.2.3') }).ok) f.push('the same blocker after a Re-queue: Re-queue is off with the reason and refuses');
  // A line that names no project takes the one that has its round parked; parked nowhere = not listed
  const bare = { ...parked, from: 'Debugger', project: '', text: 'V1.2.3-1 is still parked after the try (General task). Title: Parked item needs you (General task) Details: already Done in TWEAKS.md. needs Colin' };
  const nb = list({ projects: [P({ currentRound: 'none' })], files: [], handoffs: [bare], parkedRounds: new Set(['Proj|V1.2.3']) })[0];
  if (!nb || nb.project !== 'Proj' || nb.slug !== 'Proj') f.push('a parked line naming no project finds it by its parked round');
  if (list({ projects: [P({ currentRound: 'none' })], files: [], handoffs: [bare], parkedRounds: new Set() }).length) f.push('a parked line naming no project, parked nowhere, is stale');
  // V1.5.93-2: a passed round is renamed to the next free version on re-queue; the newest round keeps its name
  const rn = renameIfPassed(requeueText(T.replace('none', 'V9.1.1'), 'V9.1.1', false).text, 'V9.1.1', '2026-12-21');
  if (!rn.renamed || rn.round !== 'V9.1.3' || !/^## V9\.1\.3: A$/m.test(rn.text) || !/\*\*V9\.1\.3-1\*\*/.test(rn.text) || /V9\.1\.1/.test(rn.text.replace(/was V9\.1\.1/, '')) || !/CURRENT ROUND: V9\.1\.3\*\*/.test(rn.text) || !/was V9\.1\.1, renamed to V9\.1\.3/.test(rn.text) || !/\*\*V9\.1\.2-1\*\*/.test(rn.text)) f.push('renameIfPassed: a passed round gets the next free version: ' + rn.round);
  if (renameIfPassed(T, 'V9.1.2', 'd').renamed || renameIfPassed(T, 'V9.9.9', 'd').renamed) f.push('renameIfPassed: the newest round (or an unknown one) keeps its name');
  return f;
}

module.exports = { KINDS, list, blockFor, checkRemove, plan, fixFor, requeueText, renameIfPassed, selfTest, closeText, sigOf, requeueCheck, parkedReasons, parkedState };
