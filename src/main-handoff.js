'use strict';
// IPC for Approve / Decline of a "needs Colin" handoff (Electron side). Only Agents/Handoffs.md is written.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths, loadVault } = require('./core/vault');
const edit = require('./core/handoffsEdit');

const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

function apply(vault, raw, note, fn) {
  const x = raw || {};
  const file = path.join(paths(vault).AGENTS, 'Handoffs.md');
  // The handoff must exist right now, be Open and be marked needs Colin; the line is rebuilt from parsed fields.
  const hit = loadVault(vault).handoffs.find((h) => h.status === 'open' && h.needsColin && h.date === x.date && h.from === x.from && h.to === x.to && h.type === x.type && h.text === x.text);
  if (!hit) throw new Error('That handoff is no longer waiting for your OK.');
  const line = `- ${hit.date} | from ${hit.from} | to ${hit.to} | ${hit.type} | ${hit.text}`;
  const before = fs.statSync(file).mtimeMs;
  const next = fn(fs.readFileSync(file, 'utf8'), line, today(), note);
  if (fs.statSync(file).mtimeMs !== before) throw new Error('Handoffs.md changed while saving. Nothing was written; try again.');
  const tmp = file + '.tmp-dashboard';
  fs.writeFileSync(tmp, next, 'utf8');
  fs.renameSync(tmp, file);
}

function register(getVault, onChanged) {
  const run = (fn) => (_e, raw, note) => {
    try { apply(getVault(), raw, note, fn); if (onChanged) onChanged(); return { ok: true }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  };
  ipcMain.handle('handoff:approve', run(edit.approveLine));
  ipcMain.handle('handoff:decline', run(edit.declineLine));
}

module.exports = { register };
