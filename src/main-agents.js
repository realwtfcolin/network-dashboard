'use strict';
// IPC for the Subagents tab and the agent provider status (Electron side). Read-only except `providers:set`, which
// saves one on/off flag in settings.json. Nothing here starts a process: deploying a role goes through the existing
// task:add + run:start path, and provider detection only looks at file names (see src/providers/detect.js).
const { ipcMain } = require('electron');
const store = require('./services/vaultstore');
const roster = require('./services/roster');
const registry = require('./providers/registry');
const bus = require('./services/bus');
const runner = require('./core/runner');

const STATUS_TTL_MS = 30000;   // provider detection result is reused for 30 s (it is a PATH scan, cheap but not free)

// settings: { read(): object, update(fn) }, the shared settings.json store from main.js.
function register(getVault, settings) {
  let cached = null;   // { at, list }
  const provSettings = () => { try { return (settings.read() || {}).providers || {}; } catch { return {}; } };
  const statuses = (force) => {
    if (!force && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.list;
    let list = [];
    try { list = registry.statusAll(provSettings()); } catch { list = []; }   // detection can never break the tab
    cached = { at: Date.now(), list };
    return list;
  };
  const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });

  // Every role note plus what each role is doing right now (see services/roster.js).
  ipcMain.handle('agents:list', () => {
    try {
      const v = getVault();
      if (!v) return { ok: false, error: 'No vault folder chosen.' };
      // peek(): the copy the window already loaded (a lock or note change reloads it through the file watchers), so the
      // 5-second poll of this tab never re-reads the whole vault. The live logs and Tasks.md are read fresh every time.
      const data = store.peek() && store.peek().vaultPath === v ? store.peek() : store.loadVault(v);
      return roster.buildRoster(data, roster.collectRuns(data, new Set(runner.jobPids())), statuses(false), Date.now(), roster.waitingTasks(data));
    } catch (e) { return fail(e); }
  });

  ipcMain.handle('providers:status', (_e, force) => { try { return { ok: true, providers: statuses(!!force) }; } catch (e) { return fail(e); } });

  // Switch an optional provider on or off. Built-in providers (Claude Code) cannot be switched.
  ipcMain.handle('providers:set', (_e, id, enabled) => {
    try {
      const p = typeof id === 'string' ? registry.get(id) : null;
      if (!p || p.builtIn) throw new Error('That provider cannot be switched.');
      settings.update((s) => { s.providers = { ...(s.providers || {}), [p.id]: { ...((s.providers || {})[p.id] || {}), enabled: enabled === true } }; });
      cached = null;
      bus.emit('providers:changed', { id: p.id, enabled: enabled === true });
      return { ok: true, providers: statuses(true) };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register };
