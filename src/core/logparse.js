'use strict';
// Maps run-round.mjs output lines to events, plus a tail reader for run-log.txt.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Graph edge of each live step ("{project}" is replaced by the running project's node id).
const STEP_EDGES = {
  'pm-plan': { from: 'Project Manager', to: '{project}' },
  builder: { from: 'Builder', to: '{project}' },
  'build-check': { from: 'Builder', to: '{project}' },
  'pm-review': { from: 'Project Manager', to: '{project}' },
};

// R5z18: the real model and effort a step runs on, from "> Builder: round R1 (opus, high) ...".
const MODEL_RE = /\((haiku|sonnet|opus|default model),\s*(low|medium|high|default effort)\)\s*\.\.\.\s*$/i;
function parseLine(line) {
  const e = parseStep(line), s = String(line || '').trim(), m = e && e.type === 'step' && s.match(MODEL_RE);
  if (m) { e.model = /^default/i.test(m[1]) ? '' : m[1].toLowerCase(); e.effort = /^default/i.test(m[2]) ? '' : m[2].toLowerCase(); e.role = e.step === 'builder' ? 'Builder' : e.step === 'task' ? e.round : 'Project Manager'; }
  return e;
}
function parseStep(line) {
  const s = String(line || '').replace(/\r$/, '').trim();
  let m;
  if (/^>\s*Project Manager: plan from (?:Inbox|pending changes)/.test(s)) return { type: 'step', step: 'pm-plan', edge: STEP_EDGES['pm-plan'] };
  if (/^(?:Inbox has no new notes|No new pending changes); skipping the planning step/.test(s)) return { type: 'skip' };
  if ((m = s.match(/^=== Round (.+?) ===$/))) return { type: 'round', round: m[1] };
  if ((m = s.match(/^>\s*Builder: round (\S+)/))) return { type: 'step', step: 'builder', round: m[1], edge: STEP_EDGES.builder };
  if ((m = s.match(/^>\s*Build check: (\S+)/))) return { type: 'step', step: 'build-check', round: m[1], edge: STEP_EDGES['build-check'] };
  if ((m = s.match(/^>\s*Project Manager: review (\S+)/))) return { type: 'step', step: 'pm-review', round: m[1], edge: STEP_EDGES['pm-review'] };
  // run-task.mjs: "> Task for <Role>: <text> (model, effort) ..." -> the role's line to the General tasks node ("round" carries the role).
  if ((m = s.match(/^>\s*Task for ([^:]+):\s*(.*)$/))) return { type: 'step', step: 'task', round: m[1].trim(), text: m[2].replace(/\s*\([a-z ]+,\s*[a-z ]+\)\s*\.\.\.\s*$/i, '').trim(), edge: { from: m[1].trim(), to: '{project}' } };
  // run-deploy.mjs: "> Deploy: ..." -> the project's line to the Production Director node.
  if (/^>\s*Deploy:/.test(s)) return { type: 'step', step: 'deploy', edge: { from: '{project}', to: 'Production Director' } };
  if ((m = s.match(/^(OK|STOPPED):\s*(.*)$/))) return { type: 'end', status: m[1].toLowerCase(), note: m[2] };
  if ((m = s.match(/^Report:\s*(.+)$/))) return { type: 'report', path: m[1] };
  if (/^Nothing to do:/.test(s)) return { type: 'end', status: 'idle' };
  return null;
}

// Reads only the bytes appended since the last poll. Starts at the current end of the file.
function createTail(file) {
  let offset = null, rest = '';
  return {
    poll() {
      let size;
      try { size = fs.statSync(file).size; } catch { offset = null; rest = ''; return []; }
      if (offset == null) { offset = size; return []; }
      if (size < offset) { offset = 0; rest = ''; }
      if (size === offset) return [];
      const buf = Buffer.alloc(size - offset);
      const fd = fs.openSync(file, 'r');
      try { fs.readSync(fd, buf, 0, buf.length, offset); } finally { fs.closeSync(fd); }
      offset = size;
      const parts = (rest + buf.toString('utf8')).split('\n');
      rest = parts.pop();
      return parts;
    },
  };
}

function selfTest() {
  const f = [];
  const cases = [
    ['> Project Manager: plan from pending changes (opus, low) ...', (e) => e && e.type === 'step' && e.step === 'pm-plan'],
    ['No new pending changes; skipping the planning step.', (e) => e && e.type === 'skip'],
    ['=== Round R15-1 ===', (e) => e && e.type === 'round' && e.round === 'R15-1'],
    ['> Builder: round R15-1 (sonnet, medium) ...', (e) => e && e.step === 'builder' && e.round === 'R15-1' && e.model === 'sonnet' && e.effort === 'medium' && e.role === 'Builder'],
    ['> Project Manager: review R1 (opus, medium) ...', (e) => e && e.role === 'Project Manager' && e.model === 'opus'],
    ['> Task for Vault Librarian: Tidy notes (sonnet, low) ...', (e) => e && e.step === 'task' && e.round === 'Vault Librarian' && e.edge.from === 'Vault Librarian'],
    ['> Deploy: publishing Clip N Farm (npx netlify deploy --prod --dir=dist)', (e) => e && e.step === 'deploy' && e.edge.to === 'Production Director'],
    ['> Build check: R15-1', (e) => e && e.step === 'build-check'],
    ['> Project Manager: review R15-1 (opus, low) ...', (e) => e && e.step === 'pm-review' && e.round === 'R15-1'],
    ['OK: Finished 1 round(s). CURRENT ROUND is now: none.', (e) => e && e.type === 'end' && e.status === 'ok'],
    ['STOPPED: Build failed after R2. Nothing was tagged.', (e) => e && e.type === 'end' && e.status === 'stopped'],
    ['Report: C:\\x\\Round Report 1.md', (e) => e && e.type === 'report' && /Round Report/.test(e.path)],
    ['Nothing to do: there are no new pending changes and CURRENT ROUND is none.', (e) => e && e.type === 'end' && e.status === 'idle'],
    ['random text', (e) => e === null],
  ];
  for (const [line, ok] of cases) if (!ok(parseLine(line))) f.push('parseLine failed: ' + line);
  const tmp = path.join(os.tmpdir(), `nd-tail-${process.pid}.txt`);
  try {
    fs.writeFileSync(tmp, 'old\n');
    const t = createTail(tmp);
    if (t.poll().length) f.push('tail replayed old lines');
    fs.appendFileSync(tmp, 'a\nb');
    let l = t.poll();
    if (l.join() !== 'a') f.push('tail new lines wrong: ' + l.join());
    fs.appendFileSync(tmp, '\n');
    l = t.poll();
    if (l.join() !== 'b') f.push('tail partial line wrong: ' + l.join());
  } catch (e) { f.push('tail test error: ' + e.message); } finally { try { fs.unlinkSync(tmp); } catch {} }
  return f;
}

module.exports = { parseLine, createTail, STEP_EDGES, selfTest };
