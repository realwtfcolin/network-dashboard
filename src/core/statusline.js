'use strict';
// V1.2.28-1: settings file that makes Claude Code run Claude/Automation/usage-capture.mjs as its status line, so interactive
// sessions the dashboard opens save real usage readings to Claude/notes/usage-live.json. Passed with `claude --settings <file>`.
const fs = require('fs');
const path = require('path');

const fileFor = (vault) => path.join(vault, 'Claude', 'Automation', 'usage-statusline.json');
function content(vault) {
  const script = path.join(vault, 'Claude', 'Automation', 'usage-capture.mjs').replace(/\\/g, '/');
  return JSON.stringify({ statusLine: { type: 'command', command: `node "${script}"`, padding: 0, refreshInterval: 60 } }, null, 2) + '\n';
}
// Writes the file when it is missing or out of date; returns its path.
function ensure(vault) {
  const f = fileFor(vault), want = content(vault);
  let cur = ''; try { cur = fs.readFileSync(f, 'utf8'); } catch {}
  if (cur !== want) fs.writeFileSync(f, want, 'utf8');
  return f;
}

function selfTest() {
  const f = [];
  const j = JSON.parse(content('C:\\Users\\x\\Colin\'s Dome'));
  if (!j.statusLine || j.statusLine.type !== 'command') f.push('statusLine type');
  if (j.statusLine.command !== 'node "C:/Users/x/Colin\'s Dome/Claude/Automation/usage-capture.mjs"') f.push('command ' + j.statusLine.command);
  if (/[|&;>]/.test(j.statusLine.command)) f.push('command must be a single node call');
  return f;
}
module.exports = { fileFor, content, ensure, selfTest };
