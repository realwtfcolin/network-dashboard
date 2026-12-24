'use strict';
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
// V1.3.6: keep every IPC handler in one registry (before any is registered) so remote calls run the same handlers.
const UI_CHECK = process.argv.includes('--ui-check');   // V1.3.17: nightly UI check (hidden window, read-only IPC)
if (UI_CHECK) require('./src/main-uicheck').guard(ipcMain);
const remoteAccess = require('./src/main-remote');
remoteAccess.capture(ipcMain);
const fs = require('fs');
const path = require('path');
const { findVault, isVault, paths } = require('./src/core/vault');
const store = require('./src/services/vaultstore');   // the one shared copy of the parsed vault
const bus = require('./src/services/bus');             // main-process events (vault:changed, run:line, run:exit, providers:changed)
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

// Audit 2026-12-18: settings.json goes through services/jsonstore.js: written to a temp file then renamed, read once
// per change, and a file that cannot be parsed is kept as a .corrupt copy instead of being replaced by {} (which
// used to wipe the saved vault path, node positions and priorities on the next save).
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settingsStore = null;
const settings = () => settingsStore || (settingsStore = require('./src/services/jsonstore').createStore(settingsFile()));
const readSettings = () => settings().read();
const writeSettings = (s) => { settings().write(s); };
// Every "the vault changed" signal passes here: drop the shared copy, tell the bus, tell the window.
const notifyChanged = () => { store.invalidate(); bus.emit('vault:changed'); if (win && !win.isDestroyed()) win.webContents.send('vault:changed'); };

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
  const dirs = [P.AGENTS, P.AUTOMATION, path.join(P.BRAIN, 'notes')];   // V1.2.48-1: notes holds Tasks.md and Task Log.md
  for (const p of data.projects) dirs.push(p.dir, path.join(p.dir, 'notes'), path.join(p.dir, 'notes', 'Reports'));
  const fire = () => {
    clearTimeout(timer);
    // Saves can land late: wait for the debounce, then the renderer re-reads.
    timer = setTimeout(notifyChanged, CONFIG.DEBOUNCE_MS);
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
      timer = setTimeout(notifyChanged, CONFIG.DEBOUNCE_MS);
    }
    lastSig = s;
  }, CONFIG.REFRESH_POLL_MS);
}

ipcMain.handle('vault:load', async () => {
  try {
    const v = await ensureVault();
    if (!v) return { error: 'No vault folder chosen.' };
    let data = store.fresh(v);   // a full load always re-reads the vault and becomes the shared copy
    // V1.2.34-1: open handoffs (not needing Colin) become waiting General tasks; reload when Tasks.md changed.
    if (require('./src/main-tasks').syncHandoffs(v, data).changed) data = store.fresh(v);
    const saved = readSettings();
    data.positions = saved.positions || {};
    data.panels = saved.panels || {};
    data.layout = require('./src/core/layout').cleanSaved(saved.layout);
    data.alert = saved.alert || { sound: true, volume: 60 };
    data.autoRuns = require('./src/core/autoruns').list();   // V1.3.18: projects with an Auto run on (hold the Run button)
    const pr =saved.priorities || {}, role = (t) => data.agents.find((a) => a.title === t);
    data.priorities = {};
    for (const p of data.projects) data.priorities[p.name] = priority.migrate(pr[p.name]);
    data.priorityLevels = Object.entries(priority.LEVELS).map(([id, l]) => ({ id, ...l, describe: priority.describe(id, data.priorityTable, role('Project Manager'), role('Builder')) }));
    data.config = { COLORS: CONFIG.COLORS, GRAPH: CONFIG.GRAPH, DOT_MS: CONFIG.DOT_MS, CAPS: CONFIG.CAPS, CONSOLE_MAX_LINES: CONFIG.CONSOLE_MAX_LINES, NOW_REFRESH_MS: CONFIG.NOW_REFRESH_MS, STOP_WAIT_MS: CONFIG.STOP_WAIT_MS,
      GIT_LIMITS: CONFIG.GIT_LIMITS, TIMER_LIMITS: CONFIG.TIMER_LIMITS };   // audit 2026-12-18: app.js reads both; they were never sent, so the tunable limits in config.js had no effect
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

// Audit 2026-12-18: TWEAKS.md (hundreds of KB) is re-read only when it changed, not on every "Right now" refresh.
const tweaksCache = new Map();   // file -> { key, text }
function tweaksText(file) {
  try {
    const s = fs.statSync(file), key = `${s.mtimeMs}:${s.size}`, c = tweaksCache.get(file);
    if (c && c.key === key) return c.text;
    const text = fs.readFileSync(file, 'utf8');
    tweaksCache.set(file, { key, text });
    return text;
  } catch { tweaksCache.delete(file); return null; }
}

// "Right now" lines: built from the last loaded vault data and the live run state sent by the renderer.
ipcMain.handle('now:build', (_e, live) => {
  try {
    const r = splitNow(lastData ? buildNow(lastData, live) : []);
    // R5z13: running lines carry their project's TWEAKS.md text (read only) for the checklist.
    for (const l of r.status) {
      if (l.kind !== 'run' || !l.project || !lastData) continue;
      const p = lastData.projects.find((x) => x.name === l.project);
      if (p && p.dir) { const t = tweaksText(path.join(p.dir, 'TWEAKS.md')); if (t != null) l.tweaks = t; }
    }
    return r;
  } catch { return { status: [], history: [] }; }
});

ipcMain.on('vault:savePositions', (_e, pos) => {
  if (!pos || typeof pos !== 'object') return;
  const clean = {};
  for (const [k, v] of Object.entries(pos).slice(0, 1000)) if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) clean[String(k).slice(0, 200)] = { x: v.x, y: v.y };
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
  store.invalidate();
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

const mainWindow = require('./src/main-window');

function saveBounds() {
  if (!win || win.isDestroyed() || win.isFullScreen()) return;   // V1.3.4: full screen bounds are not remembered
  const maximized = win.isMaximized();
  const b = maximized ? (readSettings().window || {}) : win.getBounds();
  writeSettings({ ...readSettings(), window: { ...b, maximized } });
}

function createWindow() {
  const sw = readSettings().window || {};
  const ok = (v) => Number.isFinite(v);
  const newUi = process.env.ND_UI === 'new';   // V1.3.4: themed frame + full screen for the new UI only
  win = new BrowserWindow({
    width: ok(sw.width) ? Math.max(1000, sw.width) : 1400, height: ok(sw.height) ? Math.max(650, sw.height) : 850,
    ...(ok(sw.x) && ok(sw.y) ? { x: sw.x, y: sw.y } : {}),
    minWidth: 1000, minHeight: 650,
    title: 'Network Dashboard', backgroundColor: '#14121c',
    ...(fs.existsSync(path.join(__dirname, 'assets', 'app-icon.ico')) ? { icon: path.join(__dirname, 'assets', 'app-icon.ico') } : {}),
    ...(newUi ? { ...mainWindow.newUiOptions(__dirname), show: false } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.setMenuBarVisibility(false);
  remoteAccess.mirror(win);   // V1.3.6: window events also go to remote /events streams (only when remote access is on)
  if (newUi) mainWindow.attach(win);
  win.on('focus', () => win.flashFrame(false));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Audit 2026-12-18: if the window's page crashes, load it again (at most 3 times a minute) instead of leaving a blank window.
  let crashes = [], closing = false;
  win.on('close', () => { closing = true; });
  win.webContents.on('render-process-gone', (_e, details) => {
    if (closing || !win || win.isDestroyed() || (details && details.reason === 'clean-exit')) return;
    const now = Date.now();
    crashes = crashes.filter((t) => now - t < 60000);
    if (crashes.length >= 3) return;
    crashes.push(now);
    try { loadUi(); } catch {}
  });
  // V1.3.0: ND_UI=new loads the new UI (dist-ui, or the dev server with ND_UI_DEV=1); default is the old renderer.
  function loadUi() {
    const ui = require('./src/core/uientry').pickUi(process.env, __dirname, fs.existsSync);
    return ui.kind === 'url' ? win.loadURL(ui.target) : win.loadFile(ui.target);
  }
  loadUi();
  if (sw.maximized && !newUi) win.maximize();
  let bt = null;
  const later = () => { clearTimeout(bt); bt = setTimeout(saveBounds, 500); };
  win.on('resize', later); win.on('move', later); win.on('close', saveBounds);
  win.on('closed', () => { win = null; });
}

// Audit 2026-12-18: the startup "Check status" asks before the first vault:load has set vaultPath, so it reported
// "Vault found: not found" on every start. Handlers now find the vault themselves (no dialog) when it is not set yet.
function currentVault() {
  if (vaultPath) return vaultPath;
  try { vaultPath = findVault(__dirname, readSettings().vault) || null; } catch { /* settings not readable yet */ }
  return vaultPath;
}
const runs = require('./src/main-run').register(() => win, currentVault);
require('./src/main-reattach').register(() => win, currentVault);
require('./src/main-setup').register(() => win, currentVault);
require('./src/main-tasks').register(() => win, currentVault, readSettings, (fn) => settings().update(fn));
require('./src/main-runlog').register(() => win, currentVault);
require('./src/main-usage').register(() => win, currentVault);
mainWindow.register(() => win);   // V1.3.4
require('./src/main-hive').register(currentVault);   // The Hive tile: heartbeat and launch button (local window only)
require('./src/main-live').register(currentVault);   // V1.5.116: the Clip N Farm circle's "is the site live" check
require('./src/main-appstatus').register(() => win, __dirname);   // V1.5.76: newest UI build id, "restart to update", whole-window reload
require('./src/main-fanout').register(currentVault);   // V1.3.9: parallel workers (local window only)
require('./src/main-handoff').register(currentVault, notifyChanged);
require('./src/main-answer').register(currentVault, notifyChanged, { read: readSettings, update: (fn) => settings().update(fn) }, UI_CHECK ? null : runs);   // V1.5.107, V1.5.148: replies from the Inbox (local window only); V1.5.159: each runs its task
require('./src/main-autoall').register(currentVault, notifyChanged);   // V1.2.35
require('./src/main-agents').register(currentVault, { read: readSettings, update: (fn) => settings().update(fn) });   // Subagents tab + provider status
require('./src/main-inbox').register(currentVault, notifyChanged);   // V1.5.84: Inbox Delete forever (confirmed, report files only)
require('./src/main-queue').register(currentVault, notifyChanged);   // V1.4.4: Projects queue list (local window only)
require('./src/main-reports').register(currentVault);   // V1.3.11: Reports tab
require('./src/main-admin').register(currentVault);   // V1.3.15: Admin > History (local window only)
require('./src/main-brain').register(currentVault, notifyChanged);   // V1.3.14: Roles & Skills tab (local window only)
require('./src/main-overview').register(currentVault, { read: readSettings, update: (fn) => settings().update(fn) });   // V1.3.5: Overview Updates
require('./src/main-blockers').register(currentVault, { read: readSettings, update: (fn) => settings().update(fn) }, notifyChanged);   // V1.5.60: needs-Colin actions (local window only)
require('./src/main-safecmd').register(currentVault);   // V1.5.76: Allow runs the one safe command (five exact shapes; local window only)
require('./src/main-install').register(currentVault, runs, notifyChanged);   // the Install button, and V1.5.158 the action button of an Inbox message (local window only)
require('./src/main-handled').register({ read: readSettings, update: (fn) => settings().update(fn) }, notifyChanged);   // V1.5.67: the one handled/read state (local window only)
remoteAccess.register(currentVault, { read: readSettings, update: (fn) => settings().update(fn) });   // V1.3.6: remote access (off by default)
if (!UI_CHECK) require('./src/main-uichecknightly').register(currentVault, { read: readSettings, update: (fn) => settings().update(fn) });   // V1.3.17: nightly UI check
if (!UI_CHECK) require('./src/main-vaultnightly').register(currentVault, { read: readSettings, update: (fn) => settings().update(fn) }, runs);   // V1.5.113: nightly Vault check
// Audit 2026-12-18: one dashboard at a time. A second copy used to write the same settings.json and tail the same
// runs; now starting it again just brings the open window to the front.
const firstInstance = UI_CHECK || app.requestSingleInstanceLock();
if (UI_CHECK) app.whenReady().then(() => require('./src/main-uicheck').start(currentVault()));
else if (!firstInstance) app.quit();
else {
  app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(createWindow);
}
// Rounds, tasks and deploys are started detached ON PURPOSE and keep running after the dashboard closes (they are
// picked up again by run:reattach). Quitting only stops the dashboard's own watchers and timers.
// (The old line here called runner.stopRun() with no project, which never matched a job: it did nothing.)
const closeAll = () => { closeWatchers(); clearInterval(liveTimer); liveTimer = null; clearInterval(pollTimer); pollTimer = null; try { require('./src/main-reattach').stopAll(); } catch {} };
app.on('before-quit', closeAll);
app.on('window-all-closed', () => { closeAll(); app.quit(); });
