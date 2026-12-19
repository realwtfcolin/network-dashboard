'use strict';
// V1.3.6: remote access (Electron side). Off by default; only the local window can switch it on (remote:* is never remote).
//  capture(ipcMain)  must run before any handler is registered: every IPC handler is also kept in one registry, so a
//                    remote call runs the SAME handler as the window (one shared dispatcher, same checks).
//  mirror(win)       every event the window gets is also sent to open /events streams (only events marked remote).
//  register(...)     remote:status / remote:set / remote:rotate / remote:off, the audit log, stop on quit.
const { ipcMain, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');
const R = require('./core/remote');
const qr = require('./core/qr');
const { CONFIG } = require('./core/config');
const { createRemoteServer } = require('./services/remoteserver');

const handlers = new Map();
function capture(ipc) {
  const orig = ipc.handle.bind(ipc);
  ipc.handle = (channel, fn) => { handlers.set(channel, fn); return orig(channel, fn); };
}

// Same argument shaping preload.js does for these channels.
const ref = (x) => (x && typeof x === 'object' ? { date: x.date, from: x.from, to: x.to, type: x.type, text: x.text } : x);
const SHAPE = {
  'vault:load': () => [], 'overview:updates': () => [],
  // V1.4.0: read-only views (argument shaping copied from preload.js)
  'reports:read': (a) => [String(a[0]), String(a[1]), a[2] === true],
  'providers:status': (a) => [!!a[0]],
  'reports:all': () => [], 'brain:data': () => [], 'admin:history': () => [], 'admin:state': () => [], 'usage:overview': () => [], 'fanout:status': () => [], 'agents:list': () => [],
  // V1.4.1: small edits (argument shaping copied from preload.js)
  'brain:suggest': (a) => [String(a[0]), a[1] === 'skill' ? 'skill' : 'role', String(a[2])],
  'task:add': (a) => [a[0], a[1]], 'overview:clearUpdate': (a) => [String(a[0])],
  'fanout:stop': () => [],
  'run:stop': (a) => [a[0], !!a[1]], 'run:stopExternal': (a) => [a[0], !!a[1]],
  'handoff:approve': (a) => [ref(a[0]), a[1] == null ? undefined : String(a[1])],
  'handoff:decline': (a) => [ref(a[0]), a[1] == null ? undefined : String(a[1])],
};
const refused = (status, msg) => Object.assign(new Error(msg), { status });
/** The shared dispatcher for remote calls: allowlist first, then the very handler the window uses. */
async function dispatch(channel, args) {
  if (!R.isRemoteChannel(channel)) throw refused(403, 'This action is only available on the PC.');
  const fn = handlers.get(channel);
  if (!fn) throw refused(404, 'Unknown action.');
  lastUsed = Date.now();
  const a = SHAPE[channel] ? SHAPE[channel](Array.isArray(args) ? args : []) : (Array.isArray(args) ? args : []);
  return fn({ remote: true, sender: null }, ...a);
}

let server = null, token = null, hash = null, deps = null, lastError = '';
function mirror(win) {
  const wc = win.webContents, orig = wc.send.bind(wc);
  wc.send = (channel, ...args) => { orig(channel, ...args); if (server && R.isRemoteEvent(channel)) server.broadcast(channel, args[0]); };
}

const UI_ROOT = path.join(__dirname, '..', 'dist-ui');
const saved = () => { try { return (deps.read().remote) || {}; } catch { return {}; } };
const save = (patch) => { try { deps.update((s) => ({ ...s, remote: { ...(s.remote || {}), ...patch } })); } catch {} };
const portOf = () => { const p = Number(saved().port); return Number.isInteger(p) && p >= 1024 && p <= 65535 ? p : CONFIG.REMOTE.PORT; };
function newToken() { token = R.newToken(); hash = R.hashToken(token); save({ tokenHash: hash, tokenAt: Date.now() }); }   // only the hash and the made-time are stored
let lastUsed = null;   // V1.4.2: time of the last remote request, in memory only (never saved, never the address)

// Tailscale: is it installed and running, and what is this PC's name on the tailnet. Read only; never installs anything.
let tsCache = null;
function tailscale() {
  if (tsCache && Date.now() - tsCache.at < 15000) return Promise.resolve(tsCache.v);
  const pf = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
  const exe = fs.existsSync(pf) ? pf : 'tailscale';
  return new Promise((resolve) => {
    execFile(exe, ['status', '--json'], { timeout: 5000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      let v;
      if (err && err.code === 'ENOENT') v = { installed: false, running: false, dnsName: null };
      else {
        let j = null; try { j = JSON.parse(String(stdout || '')); } catch {}
        const dns = j && j.Self && typeof j.Self.DNSName === 'string' ? j.Self.DNSName.replace(/\.$/, '') : null;
        v = { installed: true, running: !!(j && j.BackendState === 'Running'), dnsName: dns && /^[a-z0-9.-]+\.ts\.net$/i.test(dns) ? dns.toLowerCase() : null };
      }
      tsCache = { at: Date.now(), v };
      resolve(v);
    });
  });
}

async function status(note) {
  const port = portOf(), ts = await tailscale();
  const localLink = token ? `http://127.0.0.1:${port}/#token=${token}` : null;
  const phoneLink = token && ts.running && ts.dnsName ? `https://${ts.dnsName}/#token=${token}` : null;
  const code = phoneLink ? qr.encode(phoneLink) : null;
  return {
    ok: true, on: !!server, port, address: `http://127.0.0.1:${port}/`, localLink, phoneLink, linkShown: !!token,
    qr: code ? code.rows : null, command: `tailscale serve --bg ${port}`, tailscale: ts, download: 'https://tailscale.com/download',
    uiBuilt: fs.existsSync(path.join(UI_ROOT, 'index.html')), error: lastError || null, note: note || null,
    lastUsed, tokenHours: CONFIG.REMOTE.TOKEN_HOURS,
  };
}

async function start() {
  if (server) return;
  if (!token) newToken();   // after a restart the old link is not known (only its hash), so switching on gives a new link
  const srv = createRemoteServer({
    port: portOf(), root: UI_ROOT, getHash: () => hash, dispatch, audit: appendAudit,
    rateMax: CONFIG.REMOTE.RATE_MAX, rateWindowMs: CONFIG.REMOTE.RATE_WINDOW_MS, bodyMax: CONFIG.REMOTE.BODY_MAX, pingMs: CONFIG.REMOTE.SSE_PING_MS,
    getMadeAt: () => saved().tokenAt, tokenHours: CONFIG.REMOTE.TOKEN_HOURS,
  });
  try { await srv.listen(); } catch (e) { lastError = e && e.code === 'EADDRINUSE' ? `Port ${portOf()} is already in use.` : String(e && e.message || e); throw e; }
  lastError = '';
  server = srv;
  save({ enabled: true, port: portOf() });
}
async function stop() {
  const s = server; server = null;
  if (s) { try { await s.close(); } catch {} }
}

// Audit: one line per remote call that changed something, in Projects/Network Dashboard/notes/Remote Log.md,
// appended through the Safe Edit script (safe-write.mjs). Calls are queued so two lines never race.
let auditQueue = Promise.resolve();
const HEADER = (d) => `---\ntitle: Remote Log\ntags: [network-dashboard, log]\nupdated: ${d}\n---\n\nPart of [[Network Dashboard]]\n\n# Remote Log\n\n`
  + 'Every remote request that changed something: time, remote address, channel, result. Tokens are never written here.\n\n## Log\n';
function appendAudit(line) {
  auditQueue = auditQueue.then(async () => {
    const vault = deps && deps.getVault();
    if (!vault) return;
    const dir = path.join(vault, 'Projects', 'Network Dashboard', 'notes'), file = path.join(dir, 'Remote Log.md');
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true });
      try { fs.writeFileSync(file, HEADER(new Date().toISOString().slice(0, 10)), { flag: 'wx' }); } catch {}
    }
    const sw = await import(pathToFileURL(path.join(vault, 'Claude', 'Automation', 'safe-write.mjs')).href);
    let r = sw.safeWrite(file, { appendUnder: ['## Log', line] });
    if (r && r.code === 2) sw.safeWrite(file, { appendUnder: ['## Log', line] });
  }).catch(() => {});
}

function register(getVault, settings) {
  deps = { getVault, read: settings.read, update: settings.update };
  save({ enabled: false });   // never on at start: Colin switches it on each time from the window
  const local = (e) => !!(e && e.sender && !e.remote);   // only the real window (never the remote dispatcher)
  const guard = (fn) => async (e, ...a) => {
    if (!local(e)) return { ok: false, error: 'Only the dashboard window on the PC can change remote access.' };
    try { return await fn(...a); } catch (err) { return { ok: false, error: lastError || String(err && err.message || err) }; }
  };
  ipcMain.handle('remote:status', guard(() => status()));
  ipcMain.handle('remote:set', guard(async (on) => {
    if (on === true) { await start(); return status('Remote access is on.'); }
    await stop(); save({ enabled: false });
    return status('Remote access is off.');
  }));
  ipcMain.handle('remote:rotate', guard(async () => {
    newToken(); lastUsed = null;
    if (server) server.dropClients();   // open streams used the old token
    return status('New link made. The old link stopped working.');
  }));
  ipcMain.handle('remote:off', guard(async () => {
    await stop();
    token = null; hash = null;
    lastUsed = null;
    save({ enabled: false, tokenHash: null, tokenAt: null });
    return status('Remote access is off and the link is revoked.');
  }));
  app.on('before-quit', () => { const s = server; server = null; if (s) s.close().catch(() => {}); save({ enabled: false }); });
}

module.exports = { capture, mirror, register, dispatch };
