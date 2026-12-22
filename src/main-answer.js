'use strict';
// V1.5.107: IPC for answering a "needs Colin" line inside the Inbox (local window only). Rules in core/inboxanswer.js.
// Writes Agents/Handoffs.md and, for an upload, one new file in that project's notes/Attachments/. Downloads and runs nothing.
const { ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths, loadVault } = require('./core/vault');
const A = require('./core/inboxanswer');

const today = () => new Date().toLocaleDateString('en-CA');
const lineOf = (h) => `- ${h.date} | from ${h.from} | to ${h.to} | ${h.type} | ${h.text}`;

function find(vault, raw) {
  const x = raw || {}, v = loadVault(vault);
  const hit = v.handoffs.find((h) => h.status === 'open' && h.needsColin && h.date === x.date && h.from === x.from && h.to === x.to && h.type === x.type && h.text === x.text);
  if (!hit) throw new Error('That item is no longer waiting for you.');
  return { v, hit, needs: A.parseNeeds(hit.text) };
}

function save(vault, hit, answer) {
  const file = path.join(paths(vault).AGENTS, 'Handoffs.md');
  const before = fs.statSync(file).mtimeMs;
  const next = A.answerText(fs.readFileSync(file, 'utf8'), lineOf(hit), today(), answer);
  if (fs.statSync(file).mtimeMs !== before) throw new Error('Handoffs.md changed while saving. Nothing was written; try again.');
  const tmp = file + '.tmp-dashboard';
  fs.writeFileSync(tmp, next, 'utf8');
  fs.renameSync(tmp, file);
}

// The new file never replaces one: a taken name gets -2, -3, ...
function writeNew(dir, name, data) {
  const ext = path.extname(name), stem = name.slice(0, -ext.length);
  for (let i = 1; i < 100; i++) {
    const n = i === 1 ? name : `${stem}-${i}${ext}`;
    try { fs.writeFileSync(path.join(dir, n), data, { flag: 'wx' }); return n; }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  throw new Error('Too many files with that name.');
}

function upload(vault, raw, name, bytes) {
  const { v, hit, needs } = find(vault, raw);
  if (!needs.file) throw new Error('This item does not ask for a file.');
  const project = (v.projects || []).filter((p) => p.dir && hit.text.includes(p.name)).sort((a, b) => b.name.length - a.name.length)[0];
  if (!project) throw new Error('The item names no project, so there is nowhere to put the file.');
  const safe = A.safeName(name, needs.file.exts);
  if (!safe) throw new Error(`That file type is not accepted here (${needs.file.exts.join(' ')}).`);
  const data = Buffer.from(bytes || []);
  if (!data.length || data.length > A.MAX_FILE) throw new Error('The file is empty or larger than 25 MB.');
  const dir = path.join(project.dir, 'notes', 'Attachments');
  fs.mkdirSync(dir, { recursive: true });
  const written = writeNew(dir, safe, data);
  save(vault, hit, `file at Projects/${path.basename(project.dir)}/notes/Attachments/${written}`);
}

function register(getVault, onChanged) {
  const run = (fn, changes) => async (_e, ...args) => {
    try { await fn(getVault(), ...args); if (changes && onChanged) onChanged(); return { ok: true }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  };
  ipcMain.handle('handoff:answer', run((vault, raw, answer) => {
    const { hit, needs } = find(vault, raw);
    if (needs.chat || needs.secret) throw new Error('This one is answered in chat, not here.');
    save(vault, hit, answer);
  }, true));
  ipcMain.handle('handoff:needFile', run(upload, true));
  // The link is read from the line again, never taken from the window.
  ipcMain.handle('handoff:openLink', run((vault, raw) => {
    const { needs } = find(vault, raw);
    if (!needs.url) throw new Error('This item has no link.');
    return shell.openExternal(needs.url);
  }));
}

module.exports = { register };
