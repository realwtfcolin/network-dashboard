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
  return f;
}
module.exports = { buildTaskLine, addTask, selfTest };
