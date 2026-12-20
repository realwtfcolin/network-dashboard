// V1.3.6: transport for the new UI, chosen once at start.
//  - Electron bridge: `window.api` from preload.js (the window on the PC).
//  - Web: the built UI served by the remote access server (src/services/remoteserver.js): POST /api/<channel> with
//    `Authorization: Bearer <token>`, and the window's events over a fetch-read Server-Sent Events stream.
//    The token arrives once in the URL fragment (#token=...), is kept in sessionStorage and removed from the address.
//  - Otherwise (dev server in a plain browser): the caller's safe stub.
// Local-only actions (open folders or reports, full screen, Claude Code, copy) do nothing in the web transport.
import type { DashboardApi, HandoffRef } from './api';

const KEY = 'nd-remote-token';
type Fn = (...a: never[]) => unknown;

/** True when the page runs as the remote web app (no Electron bridge). */
export const isRemote = typeof window !== 'undefined' && !window.api && !import.meta.env.DEV && /^https?:$/.test(location.protocol);

function takeToken(): string | null {
  try {
    const m = /(?:^#|&)token=([A-Za-z0-9_-]{20,200})/.exec(location.hash);
    if (m) {
      sessionStorage.setItem(KEY, m[1]);
      history.replaceState(null, '', location.pathname + location.search);   // the token never stays in the address bar
    }
    return sessionStorage.getItem(KEY);
  } catch { return null; }
}

let token: string | null = null;
let unauthorized = false;
/** V1.4.2: why the page is signed out: the server said so (expired or wrong token), the user pressed Sign out, or 12 h without use. */
export type SignOutReason = 'expired' | 'manual' | 'idle';
let outReason: SignOutReason = 'expired';
const authListeners = new Set<(why: SignOutReason) => void>();
function signOut(why: SignOutReason = 'expired') {
  if (unauthorized) return;
  unauthorized = true; outReason = why;
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  token = null;
  setConn('expired');
  authListeners.forEach((cb) => cb(why));
}
/** The "Sign out" button in the web header: clears the stored token and shows the signed-out page. */
export function signOutNow() { signOut('manual'); }
/** Called once when the page is signed out (401, Sign out button, or idle). Returns an unsubscribe function. */
export function onUnauthorized(cb: (why: SignOutReason) => void): () => void {
  if (unauthorized) cb(outReason);
  authListeners.add(cb);
  return () => { authListeners.delete(cb); };
}

// V1.4.2: connection status for the header chip and banner. 'connected' (stream or call worked), 'reconnecting' (event stream
// down, quiet retry), 'offline' (the PC cannot be reached: a call failed or the stream kept failing), 'expired' (signed out).
export type Connection = 'connected' | 'reconnecting' | 'offline' | 'expired';
let conn: Connection = 'connected';
const connListeners = new Set<(c: Connection) => void>();
function setConn(c: Connection) {
  if (conn === c || (conn === 'expired' && c !== 'expired')) return;
  conn = c;
  connListeners.forEach((cb) => cb(c));
}
export const getConnection = () => conn;
export function onConnection(cb: (c: Connection) => void): () => void {
  connListeners.add(cb);
  return () => { connListeners.delete(cb); };
}

// V1.4.2: idle sign-out after 12 hours with no interaction (checked once a minute; web only).
const IDLE_MS = 12 * 3600 * 1000;
let lastTouch = Date.now(), idleOn = false;
function watchIdle() {
  if (idleOn || typeof window === 'undefined') return;
  idleOn = true;
  const touch = () => { lastTouch = Date.now(); };
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) window.addEventListener(ev, touch, { passive: true });
  setInterval(() => { if (!unauthorized && Date.now() - lastTouch >= IDLE_MS) signOut('idle'); }, 60000);
}

// V1.4.1: every call that changes something is sent with `confirmed: true`, and only after the user pressed a pop-up's confirm
// button: either the page's own pop-up (it calls armConfirmed() when its confirm is pressed) or the one asked here through
// the confirmer that <RemoteConfirm /> registers. The server refuses a change without the flag (400 "Needs confirmation").
type Confirmer = (title: string, text: string, ok: string) => Promise<boolean>;
let confirmer: Confirmer | null = null;
let armedUntil = 0;
export function setConfirmer(c: Confirmer | null) { confirmer = c; }
/** The page's own pop-up was just confirmed: change calls in the next few seconds do not ask again. */
export function armConfirmed() { armedUntil = Date.now() + 10000; }
const ASK: Record<string, [string, string, string]> = {
  'run:start': ['Start this run?', 'The run starts on the PC and uses some of your usage.', 'Start'],
  'run:stop': ['Stop this run?', 'The run finishes its current step, saves where it was, then stops.', 'Stop'],
  'run:stopExternal': ['Stop this run?', 'The run finishes its current step, saves where it was, then stops.', 'Stop'],
  'run:clearPause': ['Resume this project?', 'The pause is cleared on the PC, so runs are available again.', 'Resume'],
  'priority:set': ['Change the level?', 'This project\'s Low, Medium, High or Auto level is saved on the PC.', 'Change'],
  'handoff:approve': ['Approve this handoff?', 'It is marked approved in Handoffs on the PC.', 'Approve'],
  'handoff:decline': ['Decline this handoff?', 'It is marked declined in Handoffs on the PC.', 'Decline'],
  'brain:suggest': ['Send this suggestion?', 'One line is added to Handoffs for the Project Manager. No role or skill changes until they act on it.', 'Send'],
  'task:add': ['Queue this task?', 'The task is added to the General task list on the PC. Nothing runs yet.', 'Queue'],
  'overview:clearUpdate': ['Clear this notice?', 'It is marked as seen on the PC.', 'Clear'],
  'fanout:stop': ['Stop all workers?', 'This ends every worker and the merge now.', 'Stop all'],
};

async function call(channel: string, args: unknown[]): Promise<unknown> {
  if (!token) { signOut(); return null; }
  let confirmed = false;
  const ask = ASK[channel];
  if (ask) {
    if (Date.now() < armedUntil) confirmed = true;
    else if (confirmer && (await confirmer(ask[0], ask[1], ask[2]))) confirmed = true;
    else return { ok: false, cancelled: true, error: 'Cancelled.' };
  }
  let r: Response;
  try {
    r = await fetch('/api/' + channel, {
      method: 'POST', cache: 'no-store', credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(confirmed ? { args, confirmed: true } : { args }),
    });
  } catch { setConn('offline'); return { ok: false, error: 'The PC cannot be reached right now.' }; }
  if (r.status === 401) { signOut('expired'); return null; }
  setConn('connected');
  const j = (await r.json().catch(() => null)) as { result?: unknown; error?: string } | null;
  if (!r.ok) return { ok: false, error: (j && j.error) || `Request failed (${r.status}).` };
  return j ? (j.result ?? null) : null;
}

// Events: one stream, reconnects with a growing pause; after a reconnect the views reload (events may have been missed).
const listeners = new Map<string, Set<(d: unknown) => void>>();
let streaming = false;
const fire = (ev: string, d: unknown) => listeners.get(ev)?.forEach((cb) => { try { cb(d); } catch { /* a bad listener must not stop the rest */ } });
function listen(ev: string, cb: (d: unknown) => void) {
  if (!listeners.has(ev)) listeners.set(ev, new Set());
  listeners.get(ev)!.add(cb);
  void stream();
}
function block(text: string) {
  let ev = 'message', data = '';
  for (const line of text.split('\n')) {
    if (line.startsWith('event: ')) ev = line.slice(7).trim();
    else if (line.startsWith('data: ')) data += line.slice(6);
  }
  if (!data) return;
  try { fire(ev, JSON.parse(data)); } catch { /* ignore a broken message */ }
}
async function stream() {
  if (streaming || !token) return;
  streaming = true;
  let pause = 1000, first = true, fails = 0;
  while (!unauthorized) {
    try {
      const r = await fetch('/events', { cache: 'no-store', credentials: 'omit', headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' } });
      if (r.status === 401) { signOut('expired'); break; }
      if (!r.ok || !r.body) throw new Error('stream');
      if (!first) fire('vault:changed', null);   // V1.4.2: after a reconnect the vault and the current view reload once
      first = false; pause = 1000; fails = 0;
      setConn('connected');
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value.replace(/\r\n/g, '\n');
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) { block(buf.slice(0, i)); buf = buf.slice(i + 2); }
      }
    } catch { /* retry below */ }
    if (unauthorized) break;
    fails += 1;
    setConn(fails >= 3 ? 'offline' : 'reconnecting');
    await new Promise((res) => setTimeout(res, pause));
    pause = Math.min(pause * 2, 15000);
  }
  streaming = false;
}

const pick = (x: HandoffRef) => ({ date: x.date, from: x.from, to: x.to, type: x.type, text: x.text });

function makeWebApi(): DashboardApi {
  token = takeToken();
  watchIdle();
  // Only the calls the server allows remotely (src/ipc/channels.js `remote: true`); every other call resolves to null
  // and every fire-and-forget send or local-only event does nothing.
  const calls: Partial<Record<keyof DashboardApi, Fn>> = {
    loadVault: () => call('vault:load', []),
    now: (live: unknown) => call('now:build', [live]),
    runStart: (opts: unknown) => call('run:start', [opts]),
    runStop: (p: string, force?: boolean) => call('run:stop', [p, !!force]),
    runStopExternal: (p: string, force?: boolean) => call('run:stopExternal', [p, !!force]),
    clearPause: (p: string) => call('run:clearPause', [p]),
    setPriority: (p: string, level: string) => call('priority:set', [p, level]),
    overviewUpdates: () => call('overview:updates', []),
    approveHandoff: (x: HandoffRef, note?: string) => call('handoff:approve', [pick(x), note]),
    declineHandoff: (x: HandoffRef, note?: string) => call('handoff:decline', [pick(x), note]),
    // V1.4.1: small edits (each confirmed in a pop-up and logged on the PC)
    brainSuggest: (target: string, kind: string, text: string) => call('brain:suggest', [String(target), kind === 'skill' ? 'skill' : 'role', String(text)]),
    taskAdd: (text: string, role?: string) => call('task:add', [text, role]),
    clearUpdate: (key: string) => call('overview:clearUpdate', [String(key)]),
    fanoutStop: () => call('fanout:stop', []),
    // V1.4.0: read-only views
    reportsAll: () => call('reports:all', []),
    reportsRead: (name: string, file: string, archived?: boolean) => call('reports:read', [String(name), String(file), archived === true]),
    brainData: () => call('brain:data', []),
    adminHistory: () => call('admin:history', []),
    adminState: () => call('admin:state', []),
    usageOverview: () => call('usage:overview', []),
    usageTokens: () => call('usage:tokens', []),
    runLogList: (name: string) => call('runlog:list', [name]),
    runLogDetail: (name: string, file: string) => call('runlog:detail', [name, file]),
    agentsList: () => call('agents:list', []),
    providersStatus: (force?: boolean) => call('providers:status', [!!force]),
    fanoutStatus: () => call('fanout:status', []),
    onVaultChanged: (cb: () => void) => listen('vault:changed', () => cb()),
    onLive: (cb: (m: unknown) => void) => listen('live:update', cb),
    onRunLine: (cb: (m: unknown) => void) => listen('run:line', cb),
    onRunExit: (cb: (m: never) => void) => listen('run:exit', cb as (m: unknown) => void),
  };
  const QUIET = new Set(['onFullscreenChanged', 'flash', 'saveAlert', 'saveLayout', 'savePanels', 'savePositions']);
  if (!token) setTimeout(signOut, 0);
  return new Proxy({} as DashboardApi, {
    get: (_t, prop) => calls[prop as keyof DashboardApi] ?? (QUIET.has(String(prop)) ? () => undefined : () => Promise.resolve(null)),
  });
}

/** Pick the transport once: the Electron bridge, the web transport, or the given stub. */
export function chooseTransport(stub: () => DashboardApi): DashboardApi {
  if (typeof window !== 'undefined' && window.api) return window.api;
  return isRemote ? makeWebApi() : stub();
}
