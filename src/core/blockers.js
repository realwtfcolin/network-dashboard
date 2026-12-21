'use strict';
// V1.5.60-2: one list of the "needs Colin" blockers (pause file, stop file, failed build, parked item, permission needed) and the
// plan of each action (Resolve, Send to Debugger, Dismiss). Pure: no file is read or written here; src/main-blockers.js does that.
// Parked and permission rows come from the Debugger card's "needs you" rows (debugcard.list, which uses the one HQueue.open rule).
const path = require('path');
const DC = require('./debugcard');

const KINDS = ['pause', 'stop', 'failed-build', 'parked', 'permission'];
const one = (s) => String(s || '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim();
const hash = (s) => { let x = 5381; const t = String(s || ''); for (let i = 0; i < t.length; i++) x = ((x * 33) ^ t.charCodeAt(i)) >>> 0; return x.toString(36); };
const FILE_RE = /^(PAUSED|STOP)-([A-Za-z0-9_]+)\.txt$/;
const PERM_RE = /\b(denied|permission|approval surface|needs? approval|not allowed)\b/i;
const live = (r) => (r && !/^none$/i.test(r) ? r : '');

// The exact setting to change for a permission blocker (shown, never applied).
function fixFor(text) {
  const m = /`([^`]{2,80})`/.exec(String(text || ''));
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
  for (const row of DC.list(o.handoffs || []).filter((x) => x.state === 'needs you')) {
    const perm = PERM_RE.test(row.detail), p = projects.find((x) => x.name === row.project);
    add({ id: `${perm ? 'permission' : 'parked'}:${row.id}`, kind: perm ? 'permission' : 'parked', project: row.project || '', slug: p ? p.slug : '',
      why: perm ? `A permission is needed${row.round ? ` in ${row.round}` : ''}` : `Parked item needs you${row.round ? ` (${row.round})` : ''}`, reasonText: row.detail, file: '', round: row.round, since: row.since,
      resolve: null, fix: perm ? fixFor(row.detail) : 'Answer it in the Inbox (Approve or Decline), or send it to the Debugger.', ref: row.ref });
  }
  return out;
}

// The open blocker that stops this project's round (or any round of it when round is empty), or null. Run and Auto use this.
const blockFor = (blockers, project, round) => (Array.isArray(blockers) ? blockers : []).find((b) => b.project === project && (!round || !b.round || b.round === round || b.kind === 'pause' || b.kind === 'stop')) || null;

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

const stamp = (now) => { const d = new Date(now || Date.now()), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const WHAT = { resolve: 'Resolved', debug: 'Sent to the Debugger', dismiss: 'Dismissed' };

// What one action does, as data. ctx: { confirmed, running, dir, tasksText, note, now }. Main does exactly this and nothing more.
function plan(action, b, ctx) {
  const c = ctx || {}, none = { deletes: [], task: null, handled: null };
  if (!WHAT[action]) return { ok: false, error: 'Unknown action.', ...none };
  if (!b) return { ok: false, error: 'This item is gone (already handled?).', ...none };
  let res = { ok: true, ...none };
  if (action === 'resolve') {
    if (!b.resolve) return { ok: false, error: b.fix || 'Only you can fix this one.', ...none };
    if (c.confirmed !== true) return { ok: false, error: 'Confirm first: nothing was deleted.', ...none };
    const chk = checkRemove(b.resolve.file, b.slug, c.dir, c.running);
    if (!chk.ok) return { ok: false, error: chk.error, ...none };
    res.deletes = [chk.full];
  } else if (action === 'debug') {
    res.task = DC.blockerTask(b, c.tasksText);
    res.handled = { id: b.id, how: 'sent', at: stamp(c.now) };
  } else {
    res.handled = { id: b.id, how: 'dismissed', note: one(c.note).slice(0, 200), at: stamp(c.now) };
  }
  const what = `${WHAT[action]}: ${b.why}${b.file ? ` (${b.file})` : ''}${action === 'dismiss' && res.handled.note ? `. Note: ${res.handled.note}` : ''}`;
  res.activity = { at: stamp(c.now), action, kind: b.kind, project: b.project, file: b.file || '', text: what };
  res.logLine = `- ${stamp(c.now)} | ${b.round || 'n/a'} | OK | Colin | n/a | n/a | 0 | n/a | ${res.deletes.length} | Blocker ${what.replace(/\|/g, '/')}`;
  return res;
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
  if (x.handled.how !== 'dismissed' || /APPROVED/.test(x.logLine) || !/fixed by hand/.test(x.activity.text)) f.push('dismiss note / no automatic APPROVED');
  for (const r of [ok, d, x]) if (!r.activity || !r.logLine || r.logLine.split('\n').length !== 1 || !/^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} \|/.test(r.logLine)) f.push('each action writes one Activity and one log line');
  if (plan('resolve', null, {}).ok || plan('zap', pb, {}).ok) f.push('missing item or unknown action must fail');
  // a blocked round is not offered: blockFor finds it; after Dismiss (handled) it is gone
  if (!blockFor(bs, 'Proj', 'V1.2.3') || blockFor(bs, 'Nobody', 'V1.2.3')) f.push('blockFor');
  const after = list({ projects: [P()], files: [files[0]], handled: [x.handled] });
  if (blockFor(after, 'Proj', 'V1.2.3')) f.push('a dismissed blocker must not block');
  return f;
}

module.exports = { KINDS, list, blockFor, checkRemove, plan, fixFor, selfTest };
