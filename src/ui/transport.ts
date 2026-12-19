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
const authListeners = new Set<() => void>();
function signOut() {
  if (unauthorized) return;
  unauthorized = true;
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  authListeners.forEach((cb) => cb());
}
/** Called once when the server says the token is missing or wrong (401). Returns an unsubscribe function. */
export function onUnauthorized(cb: () => void): () => void {
  if (unauthorized) cb();
  authListeners.add(cb);
  return () => { authListeners.delete(cb); };
}

async function call(channel: string, args: unknown[]): Promise<unknown> {
  if (!token) { signOut(); return null; }
  let r: Response;
  try {
    r = await fetch('/api/' + channel, {
      method: 'POST', cache: 'no-store', credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ args }),
    });
  } catch { return { ok: false, error: 'The PC cannot be reached right now.' }; }
  if (r.status === 401) { signOut(); return null; }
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
  let pause = 1000, first = true;
  while (!unauthorized) {
    try {
      const r = await fetch('/events', { cache: 'no-store', credentials: 'omit', headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' } });
      if (r.status === 401) { signOut(); break; }
      if (!r.ok || !r.body) throw new Error('stream');
      if (!first) fire('vault:changed', null);
      first = false; pause = 1000;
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
    await new Promise((res) => setTimeout(res, pause));
    pause = Math.min(pause * 2, 15000);
  }
  streaming = false;
}

const pick = (x: HandoffRef) => ({ date: x.date, from: x.from, to: x.to, type: x.type, text: x.text });

function makeWebApi(): DashboardApi {
  token = takeToken();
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
