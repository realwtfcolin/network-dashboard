'use strict';
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { findVault, loadVault, isVault, paths } = require('./src/core/vault');
const { CONFIG } = require('./src/core/config');
const { buildNow, splitNow, lessonsOpen } = require('./src/core/now');
const priority = require('./src/core/priority');
const { signature } = require('./src/core/sig');
const { parseLine, createTail } = require('./src/core/logparse');

let win = null;
let vaultPath = null;
let watchers = [];
let timer = null;
let lastData = null;

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}; } catch { return {}; } };
const writeSettings = (s) => { try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); } catch {} };

async function ensureVault() {
  const s = readSettings();
  if (vaultPath && isVault(vaultPath)) return vaultPath;
  vaultPath = findVault(__dirname, s.vault);
  if (vaultPath) return vaultPath;
  const r = await dialog.showOpenDialog(win, { title: 'Choose the vault folder (the one that contains Claude)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0] || !isVault(r.filePaths[0])) return null;
  vaultPath = r.filePaths[0];
  writeSettings({ ...s, vault: vaultPath });
  return vaultPath;
}

function closeWatchers() {
  for (const w of watchers) { try { w.close(); } catch {} }
  watchers = [];
  clearTimeout(timer);
}

function setupWatchers(data) {
  closeWatchers();
  const P = paths(data.vaultPath);
  const dirs = [P.AGENTS, P.AUTOMATION];
  for (const p of data.projects) dirs.push(p.dir, path.join(p.dir, 'notes'), path.join(p.dir, 'notes', 'Reports'));
  const fire = () => {
    clearTimeout(timer);
    // Saves can land late: wait for the debounce, then the renderer re-reads.
    timer = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('vault:changed'); }, CONFIG.DEBOUNCE_MS);
  };
  for (const d of dirs) {
    try { watchers.push(fs.watch(d, { persistent: false }, fire)); } catch {}
  }
}

// Live mode: tail run-log.txt (new bytes only) and watch the .lock-<slug> files.
let liveTimer = null, liveFile = null, liveTail = null, lastLocks = null;
function startLive(vault) {
  const A = paths(vault).AUTOMATION, file = path.join(A, 'run-log.txt');
  if (liveTimer && liveFile === file) return;
  clearInterval(liveTimer);
  liveFile = file; liveTail = createTail(file); lastLocks = null;
  liveTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const events = liveTail.poll().map(parseLine).filter(Boolean);
    let locks = [];
    try {
      locks = fs.readdirSync(A).filter((n) => n.startsWith('.lock-') && Date.now() - fs.statSync(path.join(A, n)).mtimeMs < CONFIG.LOCK_MAX_MS).map((n) => n.slice(6)).sort();
    } catch {}
    const key = locks.join(',');
    if (events.length || key !== lastLocks) { lastLocks = key; win.webContents.send('live:update', { events, locks }); }
  }, CONFIG.LIVE_POLL_MS);
}

// Backup poll: if the vault signature changed since the last one, tell the renderer (same debounce as the watchers).
let pollTimer = null, lastSig = null;
function startPoll() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !vaultPath || win.isMinimized() || !win.isVisible()) return;
    let s; try { s = signature(vaultPath); } catch { return; }
    if (lastSig != null && s !== lastSig) {
      clearTimeout(timer);
      timer = setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('vault:changed'); }, CONFIG.DEBOUNCE_MS);
    }
    lastSig = s;
  }, CONFIG.REFRESH_POLL_MS);
}

ipcMain.handle('vault:load', async () => {
  try {
    const v = await ensureVault();
    if (!v) return { error: 'No vault folder chosen.' };
    let data = loadVault(v);
    // V1.2.34-1: open handoffs (not needing Colin) become waiting General tasks; reload when Tasks.md changed.
    if (require('./src/main-tasks').syncHandoffs(v, data).changed) data = loadVault(v);
    data.positions = readSettings().positions || {};
    data.panels = readSettings().panels || {};
    data.layout = require('./src/core/layout').cleanSaved(readSettings().layout);
    data.alert = readSettings().alert || { sound: true, volume: 60 };
    const pr = readSettings().priorities || {}, role = (t) => data.agents.find((a) => a.title === t);
    data.priorities = {};
    for (const p of data.projects) data.priorities[p.name] = priority.migrate(pr[p.name]);
    data.priorityLevels = Object.entries(priority.LEVELS).map(([id, l]) => ({ id, ...l, describe: priority.describe(id, data.priorityTable, role('Project Manager'), role('Builder')) }));
    data.config = { COLORS: CONFIG.COLORS, GRAPH: CONFIG.GRAPH, DOT_MS: CONFIG.DOT_MS, CAPS: CONFIG.CAPS, CONSOLE_MAX_LINES: CONFIG.CONSOLE_MAX_LINES, NOW_REFRESH_MS: CONFIG.NOW_REFRESH_MS, STOP_WAIT_MS: CONFIG.STOP_WAIT_MS };
    // A Project Manager to Vault Librarian lesson that left Open means the Librarian filed it: remember when (shown for 10 s).
    const prevLessons = lastData ? lessonsOpen(lastData.handoffs) : -1;
    data.lessonFiledAt = prevLessons > lessonsOpen(data.handoffs) ? Date.now() : (lastData && lastData.lessonFiledAt) || 0;
    lastData = data;
    setupWatchers(data);
    try { lastSig = signature(v); } catch {}
    startPoll();
    startLive(v);
    return data;
  } catch (e) { return { error: String(e && e.message || e) }; }
});

// "Right now" lines: built from the last loaded vault data and the live run state sent by the renderer.
ipcMain.handle('now:build', (_e, live) => {
  try {
    const r = splitNow(lastData ? buildNow(lastData, live) : []);
    // R5z13: running lines carry their project's TWEAKS.md text (read only) for the checklist.
    for (const l of r.status) {
      if (l.kind !== 'run' || !l.project || !lastData) continue;
      const p = lastData.projects.find((x) => x.name === l.project);
      if (p && p.dir) { try { l.tweaks = fs.readFileSync(path.join(p.dir, 'TWEAKS.md'), 'utf8'); } catch {} }
    }
    return r;
  } catch { return { status: [], history: [] }; }
});

ipcMain.on('vault:savePositions', (_e, pos) => {
  if (!pos || typeof pos !== 'object') return;
  const clean = {};
  for (const [k, v] of Object.entries(pos)) if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) clean[String(k)] = { x: v.x, y: v.y };
  writeSettings({ ...readSettings(), positions: clean });
});

ipcMain.handle('priority:set', (_e, project, level) => {
  if (!priority.isLevel(level) || !lastData || !lastData.projects.some((p) => p.name === project)) return { ok: false };
  const s = readSettings();
  writeSettings({ ...s, priorities: { ...(s.priorities || {}), [project]: level } });
  return { ok: true };
});

ipcMain.handle('vault:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose the vault folder (the one that contains Claude)', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0] || !isVault(r.filePaths[0])) return { ok: false };
  vaultPath = r.filePaths[0];
  writeSettings({ ...readSettings(), vault: vaultPath });
  return { ok: true };
});

ipcMain.on('settings:panels', (_e, p) => {
  if (!p || typeof p !== 'object') return;
  writeSettings({ ...readSettings(), panels: { consoleCollapsed: !!p.consoleCollapsed } });
});

ipcMain.on('settings:layout', (_e, l) => {
  const c = require('./src/core/layout').cleanSaved(l);
  if (Object.keys(c).length) writeSettings({ ...readSettings(), layout: c });
});

ipcMain.on('settings:alert', (_e, a) => {
  if (!a || typeof a.sound !== 'boolean' || typeof a.volume !== 'number' || !(a.volume >= 0 && a.volume <= 100)) return;
  writeSettings({ ...readSettings(), alert: { sound: a.sound, volume: a.volume } });
});
ipcMain.on('alert:flash', () => { if (win && !win.isDestroyed() && !win.isFocused()) win.flashFrame(true); });

function saveBounds() {
  if (!win || win.isDestroyed()) return;
  const maximized = win.isMaximized();
  const b = maximized ? (readSettings().window || {}) : win.getBounds();
  writeSettings({ ...readSettings(), window: { ...b, maximized } });
}

function createWindow() {
  const sw = readSettings().window || {};
  const ok = (v) => Number.isFinite(v);
  win = new BrowserWindow({
    width: ok(sw.width) ? Math.max(1000, sw.width) : 1400, height: ok(sw.height) ? Math.max(650, sw.height) : 850,
    ...(ok(sw.x) && ok(sw.y) ? { x: sw.x, y: sw.y } : {}),
    minWidth: 1000, minHeight: 650,
    title: 'Network Dashboard', backgroundColor: '#14121c',
    ...(fs.existsSync(path.join(__dirname, 'assets', 'dashboard.ico')) ? { icon: path.join(__dirname, 'assets', 'dashboard.ico') } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.setMenuBarVisibility(false);
  win.on('focus', () => win.flashFrame(false));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));
  if (sw.maximized) win.maximize();
  let bt = null;
  const later = () => { clearTimeout(bt); bt = setTimeout(saveBounds, 500); };
  win.on('resize', later); win.on('move', later); win.on('close', saveBounds);
  win.on('closed', () => { win = null; });
}

require('./src/main-run').register(() => win, () => vaultPath);
require('./src/main-reattach').register(() => win, () => vaultPath);
require('./src/main-setup').register(() => win, () => vaultPath);
require('./src/main-tasks').register(() => win, () => vaultPath);
require('./src/main-runlog').register(() => win, () => vaultPath);
require('./src/main-usage').register(() => win, () => vaultPath);
require('./src/main-handoff').register(() => vaultPath, () => { if (win && !win.isDestroyed()) win.webContents.send('vault:changed'); });
require('./src/main-autoall').register(() => vaultPath, () => { if (win && !win.isDestroyed()) win.webContents.send('vault:changed'); });   // V1.2.35
app.whenReady().then(createWindow);
const closeAll = () => { try { require('./src/core/runner').stopRun(); } catch {} closeWatchers(); clearInterval(liveTimer); liveTimer = null; clearInterval(pollTimer); pollTimer = null; };
app.on('before-quit', closeAll);
app.on('window-all-closed', () => { closeAll(); app.quit(); });
