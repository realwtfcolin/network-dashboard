'use strict';
// V1.5.107: IPC for answering a "needs Colin" line inside the Inbox (local window only). Rules in core/inboxanswer.js.
// Writes Agents/Handoffs.md and, for an upload, one new file in that project's notes/Attachments/. Downloads and runs nothing.
// V1.5.148: a reply to any message. A handoff: on its line, back to the role that asked (the next vault load queues that role). A report:
// one task in Tasks.md for its writer. The thread (his replies and the answers) is kept in the settings file.
//  inbox:reply    (message, text)  -> { ok }      message = { key, subject, sender, ..., handoff? }
//  inbox:threads  ()               -> { ok, threads }
const { ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths, loadVault } = require('./core/vault');
const { addTask } = require('./core/tasknote');
const A = require('./core/inboxanswer');

const today = () => new Date().toLocaleDateString('en-CA');
const lineOf = (h) => `- ${h.date} | from ${h.from} | to ${h.to} | ${h.type} | ${h.text}`;

function find(vault, raw) {
  const x = raw || {}, v = loadVault(vault);
  const hit = v.handoffs.find((h) => h.status === 'open' && h.needsColin && h.date === x.date && h.from === x.from && h.to === x.to && h.type === x.type && h.text === x.text);
  if (!hit) throw new Error('That item is no longer waiting for you.');
  return { v, hit, needs: A.parseNeeds(hit.text) };
}

// Returns { to, id }: the role that gets the line and the id its task will carry.
function save(vault, v, hit, answer) {
  const file = path.join(paths(vault).AGENTS, 'Handoffs.md');
  const before = fs.statSync(file).mtimeMs;
  const next = A.answerLine(fs.readFileSync(file, 'utf8'), lineOf(hit), today(), answer, v.agents.map((a) => a.title));
  const reply = A.replyOfLine(next.line);
  if (fs.statSync(file).mtimeMs !== before) throw new Error('Handoffs.md changed while saving. Nothing was written; try again.');
  const tmp = file + '.tmp-dashboard';
  fs.writeFileSync(tmp, next.text, 'utf8');
  fs.renameSync(tmp, file);
  return reply;
}

const tasksFile = (vault) => path.join(paths(vault).BRAIN, 'notes', 'Tasks.md');

function reply(vault, settings, raw, text) {
  const why = A.refusal(text);
  if (why) throw new Error(why);
  const target = A.cleanTarget(raw), said = String(text).trim();
  let sent;
  if (raw.handoff) {
    const { v, hit, needs } = find(vault, raw.handoff);
    if (needs.chat || needs.secret) throw new Error('This one is answered in chat, not here.');
    sent = save(vault, v, hit, said);
  } else {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const to = A.replyRole(target.sender, loadVault(vault).agents.map((a) => a.title), said);
    const r = addTask(tasksFile(vault), A.taskText(target, said, id), to, A.TASK_MAX);
    if (!r.ok) throw new Error(r.error);
    sent = { to, id };
  }
  keep(settings, target, sent, said);
}

// The reply is delivered by now, so a thread that cannot be kept must not look like a failed send (he would send it twice).
function keep(settings, target, sent, text) {
  try { settings.update((s) => { s.inboxThreads = A.addReply(s.inboxThreads, target, { ...sent, at: Date.now(), text }); }); } catch { /* delivered */ }
}

function threads(vault, settings) {
  const list = A.cleanThreads((settings.read() || {}).inboxThreads);
  let tasks;
  try { tasks = fs.readFileSync(tasksFile(vault), 'utf8'); } catch { return list; }   // unreadable just now: nothing is concluded from it
  const r = A.resolveThreads(list, tasks);
  if (r.changed) settings.update((s) => { s.inboxThreads = A.resolveThreads(s.inboxThreads, tasks).list; });
  return r.list;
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

function upload(vault, settings, raw, name, bytes) {
  const target = A.cleanTarget(raw);
  const { v, hit, needs } = find(vault, raw.handoff);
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
  const answer = `file at Projects/${path.basename(project.dir)}/notes/Attachments/${written}`;
  keep(settings, target, save(vault, v, hit, answer), answer);
}

function register(getVault, onChanged, settings) {
  const run = (fn, changes) => async (_e, ...args) => {
    try { await fn(getVault(), ...args); if (changes && onChanged) onChanged(); return { ok: true }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  };
  ipcMain.handle('inbox:reply', run((vault, raw, text) => reply(vault, settings, raw, text), true));
  ipcMain.handle('inbox:threads', () => {
    try { const v = getVault(); if (!v) throw new Error('No vault.'); return { ok: true, threads: threads(v, settings) }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });
  ipcMain.handle('handoff:needFile', run((vault, raw, name, bytes) => upload(vault, settings, raw, name, bytes), true));
  // The link is read from the line again, never taken from the window.
  ipcMain.handle('handoff:openLink', run((vault, raw) => {
    const { needs } = find(vault, raw);
    if (!needs.url) throw new Error('This item has no link.');
    return shell.openExternal(needs.url);
  }));
}

module.exports = { register };
