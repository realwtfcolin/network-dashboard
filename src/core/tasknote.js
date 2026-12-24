'use strict';
// Appends one General task line (`- <text> | role: <Role>`) under ## New in Tasks.md. Plain Node, no Electron.
const fs = require('fs');
const path = require('path');
const { addToNew } = require('./failreport');
const { rewrite } = require('../services/safewrite');

const clean = (s, max) => String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/\|/g, '/').trim();
const buildTaskLine = (text, role, max = 600) => { const t = clean(text, max); if (!t) throw new Error('Nothing to add.'); const r = clean(role, 80) || 'Project Manager'; return `- ${require('./runsteps').fileLane(r, t)} | role: ${r}`; };   // V1.5.124-1: the lane is stored when filed

// V1.2.47-4: an open task (above "## Done") with the same role and text is never queued twice.
const openPart = (t) => String(t || '').split(/^## Done/m)[0];
const hasOpen = (text, line) => openPart(text).split(/\r?\n/).some((l) => l.trim() === line.trim());
// Collapse existing duplicate open lines once (keep the first). Returns { text, removed }.
function collapseDupes(text) {
  const t = String(text || ''), m = t.match(/^## Done/m), cut = m ? m.index : t.length;
  const seen = new Set(); let removed = 0;
  const head = t.slice(0, cut).split(/(\r?\n)/);
  const out = [];
  for (let i = 0; i < head.length; i += 2) {
    const l = head[i], k = l.trim();
    if (/^- .+\| role: /.test(k)) { if (seen.has(k)) { removed++; continue; } seen.add(k); }
    out.push(l); if (i + 1 < head.length) out.push(head[i + 1]);
  }
  return { text: out.join('') + t.slice(cut), removed };
}
// V1.2.47-5: a run that says it could not do the work is NOT OK even when the process exited cleanly.
// Keep in step with blocked() in Claude/Automation/run-task.mjs.
const BLOCKED_RE = /\b(was|were|is|are|got|been)\s+denied\b|\bdenied (again|the|my|\w*shell)|permission denied|no way to approve|(could not|couldn'?t) (run|do|complete|write|edit)|unable to (run|do|complete)/i;
// A denied read-only command that was replaced by the search or read tools lost no work.
const WORKED_AROUND_RE = /\bread-only\b[^\n]{0,40}?\bdenied, so I used (?:the )?(?:search|read|Grep|Glob)\b[\w ]{0,30}?\btools? instead\b/gi;
// So did a denied write script when the reply says the file editor finished the job.
const EDITOR_FALLBACK_RE = /\b(?:using|used) the (?:file editor|Edit tool)(?: instead)? after (?:a|the|one) (?:vault )?script was denied\b/gi;
const blocked = (text) => BLOCKED_RE.test(String(text || '').replace(WORKED_AROUND_RE, '').replace(EDITOR_FALLBACK_RE, ''));

function addTask(file, text, role, max) {
  try {
    // Audit 2026-12-18: guarded rewrite. A task that finishes (run-task.mjs moves its line to Done) while this
    // runs is no longer overwritten by our older copy of the file, which made the finished task run again.
    const line = buildTaskLine(text, role, max);
    let duplicate = false;
    const vc = /\[vault-check \d{4}-\d{2}-\d{2}\]/.exec(line);   // V1.5.4: a day's Vault check is never queued again, even after it is done
    const r = rewrite(file, (raw) => { duplicate = hasOpen(raw, line) || (!!vc && raw.includes(vc[0])); return duplicate ? null : addToNew(raw, line); });
    if (!r.ok) return { ok: false, error: r.error };
    return duplicate ? { ok: true, duplicate: true } : { ok: true };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

// V1.2.34-1: pure text step: append queued handoff tasks under ## New; move stale ones (handoff closed) to ## Done.
function syncText(text, handoffs, opts = {}) {
  const HQ = require('./hqueue');
  let t = String(text || '');
  const adds = HQ.toQueue(handoffs, t), drops = opts.dropStale ? HQ.staleLines(handoffs, t) : [];
  let added = 0;
  for (const a of adds) { const ln = buildTaskLine(a.text, a.role); if (hasOpen(t, ln)) continue; t = addToNew(t, ln); added++; }
  const eol = t.includes('\r\n') ? '\r\n' : '\n';
  for (const l of drops) {
    const i = t.indexOf(l + eol);
    if (i < 0) continue;
    t = t.slice(0, i) + t.slice(i + l.length + eol.length);
    const entry = `- ${opts.date || ''} ${l.replace(/^\s*-\s+/, '')} | handoff closed`.replace(/^- {2}/, '- ');
    t = /^## Done[^\r\n]*\r?\n/m.test(t) ? t.replace(/^(## Done[^\r\n]*\r?\n)/m, (h) => h + entry + eol) : t.replace(/\s*$/, '') + eol + eol + '## Done' + eol + entry + eol;
  }
  return { text: t, added, dropped: drops.length };
}
function syncQueue(file, handoffs, opts) {
  try {
    // Audit 2026-12-18: guarded rewrite (this runs on EVERY vault load, so it raced with running tasks most often).
    let r = { added: 0, dropped: 0 };
    const w = rewrite(file, (raw) => { r = syncText(raw, handoffs, opts); return r.added || r.dropped ? r.text : null; });
    if (!w.ok) return { ok: false, error: w.error };
    if (!w.changed) return { ok: true, changed: false };
    return { ok: true, changed: true, added: r.added, dropped: r.dropped };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

function selfTest() {
  const f = [];
  const hs = [{ status: 'open', from: 'Builder', to: 'Project Manager', tag: 'change', text: 'Do x' }, { status: 'open', from: 'QA Reviewer', to: 'Vault Librarian', tag: 'lesson', text: 'Learn y', needsColin: true }];
  const s1 = syncText('## New\n- manual | role: Builder\n\n## Done\n', hs, { dropStale: true, date: '2026-01-01' });
  if (s1.added !== 1 || !/- manual \| role: Builder\n- Handle this open handoff .*\[hq change \w+\] \[lane general\] \| role: Project Manager\n/.test(s1.text)) f.push('sync add');
  if (syncText(s1.text, hs, { dropStale: true }).added) f.push('sync duplicate');
  const s2 = syncText(s1.text, [], { dropStale: true, date: '2026-01-02' });
  if (s2.dropped !== 1 || /## New\n- manual \| role: Builder\n- Handle/.test(s2.text) || !/## Done\n- 2026-01-02 Handle .* \| handoff closed\n/.test(s2.text)) f.push('sync stale');
  if (syncText(s1.text, [], { dropStale: false }).dropped) f.push('stale dropped while running');
  if (buildTaskLine('  tidy | notes\n', 'Builder') !== '- tidy / notes [lane general] | role: Builder') f.push('task line');
  if (buildTaskLine('tidy notes') !== '- tidy notes [lane general] | role: Project Manager' || buildTaskLine('tidy notes', 'Debugger') !== '- tidy notes | role: Debugger') f.push('default role');
  try { buildTaskLine(' \n '); f.push('empty accepted'); } catch {}
  // V1.2.47-4: no duplicate open task; existing duplicates collapse once, keeping the first.
  const dl = buildTaskLine('archive the Done items', 'Project Manager');
  const dq = '## New\n' + dl + '\n- other | role: Builder\n' + dl + '\n\n## Done\n- 2026-01-01 ' + dl.slice(2) + ' | OK\n';
  const dc = collapseDupes(dq);
  if (dc.removed !== 1 || dc.text.split(dl).length !== 2 || !/## Done\n- 2026-01-01/.test(dc.text)) f.push('collapse dupes');
  if (!hasOpen(dq, dl) || hasOpen('## New\n\n## Done\n- 2026-01-01 ' + dl.slice(2) + '\n', dl)) f.push('hasOpen');
  const dh = [{ status: 'open', from: 'Builder', to: 'Project Manager', tag: 'change', text: 'Do x' }];
  const d1 = syncText('## New\n\n## Done\n', dh, {});
  if (d1.added !== 1 || syncText(d1.text, dh, {}).added !== 0) f.push('sync dup queued');
  // V1.2.47-5: sample denied-command output must read as blocked; a normal result must not.
  if (!blocked('The shell denied `node Claude/Automation/archive-done.mjs` because this session has no way to approve it. Nothing was changed.')) f.push('denied not blocked');
  if (blocked('I added the rule. The shell blocked nothing and the check could not fail.')) f.push('benign could not/blocked wrongly flagged');
  if (!blocked('I could not run the script.') || !blocked('Bash was denied again')) f.push('could not / denied');
  if (blocked('I filed the lesson under Session habits. Nothing else changed.')) f.push('false blocked');
  if (blocked('One read-only shell command was denied, so I used the search and read tools instead.')) f.push('worked-around read flagged');
  if (!blocked('`npm run build` was denied, so I used the read tool instead.')) f.push('denied build not blocked');
  if (blocked('I moved the handoff to Done, using the file editor after a script was denied.')) f.push('editor fallback flagged');
  if (!blocked('I could not write the note, using the file editor after a script was denied.')) f.push('failed fallback not blocked');
  // V1.2.3-4: a queued line for every role parses back with that role.
  const { parseTasks } = require('./tasks');
  const roles = ['Project Manager', 'Builder', 'Spec Writer', 'QA Reviewer', 'Researcher', 'Art Director', 'Production Director', 'Vault Librarian'];
  const parsed = parseTasks('## New\n' + roles.map((r, i) => buildTaskLine('task ' + i, r)).join('\n') + '\n\n## Done\n');
  if (parsed.length !== roles.length) f.push('role lines parsed: ' + parsed.length);
  else roles.forEach((r, i) => { if (parsed[i].role !== r) f.push('role lost: ' + r); });
  return f;
}
module.exports = { buildTaskLine, addTask, syncText, syncQueue, hasOpen, collapseDupes, blocked, selfTest };
