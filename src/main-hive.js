'use strict';
// The Hive tile (The Hive R13). hive:status reads the app's heartbeat file (status.json, written every 15 s); hive:launch starts the app.
// Local window only. Nothing else of The Hive is read or changed.
const { ipcMain } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const STALE_MS = 45_000;

/** Pure: the heartbeat text (or null) to what the tile shows. A quiet heartbeat means the app is not running. */
function view(raw, now) {
  let s = null;
  try { s = JSON.parse(raw); } catch { /* missing or half written */ }
  if (!s) return { seen: false, running: false, version: '', lastChangeAt: null, health: null };
  const beat = Date.parse(s.heartbeatAt);
  return { seen: true, running: s.running === true && now - beat < STALE_MS, version: String(s.version || ''), lastChangeAt: s.lastChangeAt || null, health: s.health || null };
}

function register(getVault) {
  const file = path.join(process.env.APPDATA || '', 'The Hive', 'status.json');
  ipcMain.handle('hive:status', () => {
    let raw = null;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { /* never started */ }
    return { ok: true, ...view(raw, Date.now()) };
  });
  ipcMain.handle('hive:launch', () => {
    const app = path.join(getVault(), 'Projects', 'The Hive', 'app');
    const exe = path.join(app, 'node_modules', 'electron', 'dist', 'electron.exe');
    if (!fs.existsSync(exe) || !fs.existsSync(path.join(app, 'dist', 'main', 'index.js'))) return { ok: false, error: 'The Hive is not built yet (run its build first).' };
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    // A second start only brings the open window to the front (The Hive allows one window).
    const child = spawn(exe, [app], { cwd: app, env, detached: true, stdio: 'ignore', shell: false, windowsHide: false });   // visible-window: this is the app Colin asked to open
    child.on('error', () => undefined);
    child.unref();
    return { ok: true };
  });
}

module.exports = { register, view };
