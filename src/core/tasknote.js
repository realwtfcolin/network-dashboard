'use strict';
// Appends one General task line (`- <text> | role: <Role>`) under ## New in Tasks.md. Plain Node, no Electron.
const fs = require('fs');
const path = require('path');
const { addToNew } = require('./failreport');

const clean = (s, max) => String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/\|/g, '/').trim();
const buildTaskLine = (text, role) => { const t = clean(text, 600); if (!t) throw new Error('Nothing to add.'); return `- ${t} | role: ${clean(role, 80) || 'Project Manager'}`; };

function addTask(file, text, role) {
  try {
    const next = addToNew(fs.readFileSync(file, 'utf8'), buildTaskLine(text, role));
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, next);
    fs.renameSync(tmp, file);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

// V1.2.34-1: pure text step: append queued handoff tasks under ## New; move stale ones (handoff closed) to ## Done.
function syncText(text, handoffs, opts = {}) {
  const HQ = require('./hqueue');
  let t = String(text || '');
  const adds = HQ.toQueue(handoffs, t), drops = opts.dropStale ? HQ.staleLines(handoffs, t) : [];
  for (const a of adds) t = addToNew(t, buildTaskLine(a.text, a.role));
  const eol = t.includes('\r\n') ? '\r\n' : '\n';
  for (const l of drops) {
    const i = t.indexOf(l + eol);
    if (i < 0) continue;
    t = t.slice(0, i) + t.slice(i + l.length + eol.length);
    const entry = `- ${opts.date || ''} ${l.replace(/^\s*-\s+/, '')} | handoff closed`.replace(/^- {2}/, '- ');
    t = /^## Done[^\r\n]*\r?\n/m.test(t) ? t.replace(/^(## Done[^\r\n]*\r?\n)/m, (h) => h + entry + eol) : t.replace(/\s*$/, '') + eol + eol + '## Done' + eol + entry + eol;
  }
  return { text: t, added: adds.length, dropped: drops.length };
}
function syncQueue(file, handoffs, opts) {
  try {
    const raw = fs.readFileSync(file, 'utf8'), r = syncText(raw, handoffs, opts);
    if (!r.added && !r.dropped) return { ok: true, changed: false };
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, r.text);
    fs.renameSync(tmp, file);
    return { ok: true, changed: true, added: r.added, dropped: r.dropped };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

function selfTest() {
  const f = [];
  const hs = [{ status: 'open', from: 'Builder', to: 'Project Manager', tag: 'change', text: 'Do x' }, { status: 'open', from: 'QA Reviewer', to: 'Vault Librarian', tag: 'lesson', text: 'Learn y', needsColin: true }];
  const s1 = syncText('## New\n- manual | role: Builder\n\n## Done\n', hs, { dropStale: true, date: '2026-01-01' });
  if (s1.added !== 1 || !/- manual \| role: Builder\n- Handle this open handoff .*\[hq change \w+\] \| role: Project Manager\n/.test(s1.text)) f.push('sync add');
  if (syncText(s1.text, hs, { dropStale: true }).added) f.push('sync duplicate');
  const s2 = syncText(s1.text, [], { dropStale: true, date: '2026-01-02' });
  if (s2.dropped !== 1 || /## New\n- manual \| role: Builder\n- Handle/.test(s2.text) || !/## Done\n- 2026-01-02 Handle .* \| handoff closed\n/.test(s2.text)) f.push('sync stale');
  if (syncText(s1.text, [], { dropStale: false }).dropped) f.push('stale dropped while running');
  if (buildTaskLine('  tidy | notes\n', 'Builder') !== '- tidy / notes | role: Builder') f.push('task line');
  if (buildTaskLine('tidy notes') !== '- tidy notes | role: Project Manager') f.push('default role');
  try { buildTaskLine(' \n '); f.push('empty accepted'); } catch {}
  // V1.2.3-4: a queued line for every role parses back with that role.
  const { parseTasks } = require('./tasks');
  const roles = ['Project Manager', 'Builder', 'Spec Writer', 'QA Reviewer', 'Researcher', 'Art Director', 'Production Director', 'Vault Librarian'];
  const parsed = parseTasks('## New\n' + roles.map((r, i) => buildTaskLine('task ' + i, r)).join('\n') + '\n\n## Done\n');
  if (parsed.length !== roles.length) f.push('role lines parsed: ' + parsed.length);
  else roles.forEach((r, i) => { if (parsed[i].role !== r) f.push('role lost: ' + r); });
  return f;
}
module.exports = { buildTaskLine, addTask, syncText, syncQueue, selfTest };
