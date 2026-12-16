'use strict';
// IPC for "Talk to a project" (Electron side): add a note, or ask the Project Manager one read-only question.
const { ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const { loadVault, paths } = require('./core/vault');
const voice = require('./core/voice');

function register(getWin, getVault) {
  const send = (ch, msg) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, msg); };
  const safe = (fn) => { try { return fn(); } catch (e) { return { ok: false, error: String(e && e.message || e) }; } };
  const z = (n) => String(n).padStart(2, '0');
  let asking = null;

  // Appends one line (project Inbox.md under ## New, or Tasks.md for General tasks). Nothing runs.
  // Optional role (General tasks only) must be one of the discovered agent titles; default is Project Manager.
  ipcMain.handle('talk:add', (_e, name, text, role) => safe(() => {
    const v = loadVault(getVault()), p = v.projects.find((x) => x.name === name);
    if (!p) throw new Error('Unknown project.');
    if (role != null && !(p.general && v.agents.some((a) => a.title === role))) throw new Error('Unknown role.');
    const d = new Date(), date = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
    const r = p.general ? voice.addNote(path.join(paths(getVault()).BRAIN, 'notes', 'Tasks.md'), 'task', text, date, role || undefined)
      : voice.addNote(path.join(p.dir, 'notes', 'Inbox.md'), 'voice', text, date);
    if (r.ok) setTimeout(() => send('vault:changed'), 200);
    return r;
  }));

  // One headless, read-only question at the Low row of the table. The text goes in on stdin only.
  ipcMain.handle('talk:ask', (_e, name, text) => new Promise((resolve) => {
    try {
      if (asking) throw new Error('One question at a time. Wait for the answer.');
      const q = String(text || '').replace(/\r/g, '').trim().slice(0, 2000);
      if (!q) throw new Error('Type a question first.');
      const v = loadVault(getVault()), p = v.projects.find((x) => x.name === name);
      if (!p) throw new Error('Unknown project.');
      const row = (v.priorityTable || {})['Project Manager'];
      const args = voice.buildAskArgs(p.name, v.projects.map((x) => x.name), row && row.low);
      const cwd = p.general ? paths(getVault()).BRAIN : p.dir;
      let out = '', err = '', done = false, timer = null;
      const finish = (r) => { if (done) return; done = true; asking = null; clearTimeout(timer); resolve(r); };
      const child = spawn('claude', args, { shell: false, windowsHide: true, cwd });
      asking = child;
      timer = setTimeout(() => { try { child.kill(); } catch {} finish({ ok: false, error: 'No answer after 2 minutes. Stopped.' }); }, 120000);
      child.stdout.on('data', (b) => (out += b));
      child.stderr.on('data', (b) => (err += b));
      child.on('error', (e) => finish({ ok: false, error: e.code === 'ENOENT' ? 'Could not find "claude". Install Claude Code first.' : e.message }));
      child.on('close', (code) => {
        let j = null; try { j = JSON.parse(out); } catch {}
        if (code === 0 && j && !j.is_error && j.result) finish({ ok: true, answer: String(j.result).slice(0, 4000) });
        else finish({ ok: false, error: String((j && j.result) || err || out || `Exit code ${code}`).slice(-400) });
      });
      child.stdin.on('error', () => {});
      child.stdin.end(q);
    } catch (e) { resolve({ ok: false, error: String(e && e.message || e) }); }
  }));
}
module.exports = { register };
