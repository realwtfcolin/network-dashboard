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

function selfTest() {
  const f = [];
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
module.exports = { buildTaskLine, addTask, selfTest };
