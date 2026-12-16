'use strict';
// "Talk to a project": builds the dashboard note line, appends it to Inbox.md or Tasks.md, and builds the
// read-only "Ask now" args. Plain Node, no Electron. The user's text is never put in an args array.
const fs = require('fs');
const path = require('path');
const { addToNew } = require('./failreport');

const MAX = 600;
const oneLine = (s, max) => String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// Pipes are the field separator in these notes, so a typed pipe becomes a slash.
const clean = (s) => oneLine(s, MAX).replace(/\|/g, '/').trim();

const buildVoiceLine = (dateStr, text) => { const t = clean(text); if (!t) throw new Error('Nothing to add.'); return `- ${dateStr} | Note from the dashboard: ${t}`; };
const buildTaskLine = (text, role) => { const t = clean(text); if (!t) throw new Error('Nothing to add.'); return `- ${t} | role: ${clean(role) || 'Project Manager'}`; };

// Appends to <project>/notes/Inbox.md (a project) or <hub>/notes/Tasks.md (General tasks). Returns { ok, error }.
function addNote(file, kind, text, dateStr, role) {
  try {
    const line = kind === 'task' ? buildTaskLine(text, role) : buildVoiceLine(dateStr, text);
    const next = addToNew(fs.readFileSync(file, 'utf8'), line);
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, next);
    fs.renameSync(tmp, file);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

const systemPrompt = (project) => `You are the Project Manager of ${project}. Read its hub note and Inbox. Answer in plain words, at most 8 lines. If this should become a change, say which roles would do it. You cannot edit files.`;

// Fixed args: model and effort come from the Low row of the table (validated), the project name from the discovered list.
function buildAskArgs(project, projects, set) {
  if (typeof project !== 'string' || !projects.includes(project) || /["\r\n&|<>^%]/.test(project)) throw new Error('Unknown project.');
  const s = set || {};
  const ok = (v, list) => (list.includes(String(v || '').toLowerCase()) ? [String(v).toLowerCase()] : []);
  return ['-p', '--permission-mode', 'default', '--allowedTools', 'Read,Grep,Glob', '--output-format', 'json',
    '--append-system-prompt', systemPrompt(project),
    ...ok(s.model, ['haiku', 'sonnet', 'opus']).flatMap((m) => ['--model', m]),
    ...ok(s.effort, ['low', 'medium', 'high']).flatMap((e) => ['--effort', e])];
}

function selfTest() {
  const f = [];
  const l = buildVoiceLine('2026-12-16', '  make it\r\nblue | and\n bigger ');
  if (l !== '- 2026-12-16 | Note from the dashboard: make it blue / and bigger') f.push('note line: ' + l);
  if (buildVoiceLine('d', 'x'.repeat(900)).length !== '- d | Note from the dashboard: '.length + MAX) f.push('voice line not truncated');
  try { buildVoiceLine('d', ' \n '); f.push('empty accepted'); } catch {}
  if (buildTaskLine('tidy notes') !== '- tidy notes | role: Project Manager') f.push('task line');
  const a = buildAskArgs('Clip N Farm', ['Clip N Farm'], { model: 'Sonnet', effort: 'low' });
  if (a[0] !== '-p' || !a.includes('Read,Grep,Glob') || a[a.indexOf('--model') + 1] !== 'sonnet' || a[a.indexOf('--effort') + 1] !== 'low') f.push('ask args wrong');
  if (buildAskArgs('Clip N Farm', ['Clip N Farm'], { model: 'gpt', effort: 'max' }).includes('--model')) f.push('bad model accepted');
  try { buildAskArgs('Nope', ['Clip N Farm']); f.push('unknown project accepted'); } catch {}
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-'));
  try {
    const p = path.join(dir, 'Inbox.md'); fs.writeFileSync(p, '## New\r\n\r\n## Processed\r\n');
    if (!addNote(p, 'voice', 'hello', '2026-12-16').ok || !/Note from the dashboard: hello\r\n/.test(fs.readFileSync(p, 'utf8'))) f.push('addNote failed');
    if (addNote(p, 'voice', '  ', 'd').ok) f.push('empty note accepted');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return f;
}
module.exports = { buildVoiceLine, buildTaskLine, addNote, buildAskArgs, systemPrompt, selfTest };
