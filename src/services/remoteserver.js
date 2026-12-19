'use strict';
// V1.3.6: the remote access web server (plain Node `http`, no Electron, no new dependency).
//  - binds ONLY to 127.0.0.1 (Tailscale serve forwards to it); any other host is refused before anything listens
//  - serves the built new UI (dist-ui/) as static files (no data in them, so no token needed for the page itself)
//  - POST /api/<channel>  JSON {args:[...]} in, {result} out, through the shared dispatcher (same handlers as IPC)
//  - GET  /events         Server-Sent Events with the same events the window gets (only channels marked remote)
//  /api and /events need `Authorization: Bearer <token>`; Host must match; no CORS headers at all; body size limit;
//  security headers on every answer; rate limit per token (and per address for failed sign-ins).
const http = require('http');
const fs = require('fs');
const path = require('path');
const R = require('../core/remote');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Content-Security-Policy': CSP };

/** File under `root` for a URL path, or null (outside root, bad encoding, NUL byte). */
function staticPath(root, urlPath) {
  let p;
  try { p = decodeURIComponent(String(urlPath || '/').split(/[?#]/)[0]); } catch { return null; }
  if (p.includes('\0')) return null;
  if (p === '' || p === '/') p = '/index.html';
  const full = path.resolve(root, '.' + p), rel = path.relative(root, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return full;
}

const fail = (status, message) => Object.assign(new Error(message), { status });
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > max) { reject(fail(413, 'Request too large.')); req.resume(); return; }
    const parts = []; let size = 0, done = false;
    req.on('data', (c) => { if (done) return; size += c.length; if (size > max) { done = true; reject(fail(413, 'Request too large.')); req.resume(); return; } parts.push(c); });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(parts).toString('utf8')); } });
    req.on('error', (e) => { if (!done) { done = true; reject(fail(400, e.message)); } });
  });
}

/**
 * opts: port, root (dist-ui), getHash() -> stored token hash, dispatch(channel, args, info) -> result,
 *       audit(line) for remote calls that change something; optional host (must be 127.0.0.1), rateMax, rateWindowMs, bodyMax, pingMs.
 */
function createRemoteServer(opts) {
  const { host = '127.0.0.1', port, root, getHash, dispatch, audit = () => {}, rateMax = 30, rateWindowMs = 10000, bodyMax = 64 * 1024, pingMs = 25000,
    getMadeAt = () => Date.now(), tokenHours = 168, now = Date.now } = opts || {};
  if (!R.bindOk(host)) throw new Error(`Remote access only binds to 127.0.0.1 (refused "${host}").`);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Remote access port must be 1024 to 65535.');
  if (typeof getHash !== 'function' || typeof dispatch !== 'function') throw new Error('Remote server needs getHash and dispatch.');
  const limiter = R.createLimiter({ max: rateMax, windowMs: rateWindowMs });
  const failLimiter = R.createLimiter({ max: rateMax, windowMs: rateWindowMs });
  const clients = new Set();

  const answer = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => {
    if (res.headersSent) { try { res.end(); } catch {} return; }
    res.writeHead(code, { ...SECURITY, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const addrOf = (req) => {
    const a = String(req.socket.remoteAddress || '');
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(a) && fwd ? fwd : a;   // behind Tailscale serve the socket is loopback
  };
  // V1.4.2: the token also stops working `tokenHours` after it was made (`getMadeAt()` in ms; `now` is injectable for tests).
  const signedIn = (req) => { const t = R.bearer(req.headers.authorization); return !!t && R.tokenState(t, getHash(), getMadeAt(), tokenHours, now()) === 'ok'; };

  function openStream(req, res) {
    res.writeHead(200, { ...SECURITY, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(': connected\n\n');
    const c = { res, ping: setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, pingMs) };
    clients.add(c);
    const drop = () => { clearInterval(c.ping); clients.delete(c); };
    req.on('close', drop); res.on('error', drop);
  }

  async function handle(req, res) {
    const url = String(req.url || '/');
    if (!R.hostOk(req.headers.host, port)) return answer(res, 403, { error: 'Bad host.' });
    if (req.headers.origin) {
      let oh = ''; try { oh = new URL(String(req.headers.origin)).host.toLowerCase(); } catch {}
      if (oh !== String(req.headers.host).toLowerCase()) return answer(res, 403, { error: 'Bad origin.' });
    }
    const isApi = url.startsWith('/api/'), isEvents = url === '/events' || url.startsWith('/events?');
    if (isApi || isEvents) {
      const addr = addrOf(req);
      if (!signedIn(req)) {
        if (!failLimiter.hit(addr)) return answer(res, 429, { error: 'Too many requests.' }, undefined, { 'Retry-After': '10' });
        return answer(res, 401, { error: R.EXPIRED_MESSAGE });
      }
      if (!limiter.hit('token')) return answer(res, 429, { error: 'Too many requests.' }, undefined, { 'Retry-After': '10' });
      if (isEvents) return req.method === 'GET' ? openStream(req, res) : answer(res, 405, { error: 'Use GET.' }, undefined, { Allow: 'GET' });
      if (req.method !== 'POST') return answer(res, 405, { error: 'Use POST.' }, undefined, { Allow: 'POST' });
      const channel = url.slice(5).split(/[?#]/)[0];
      if (!R.isRemoteChannel(channel)) return answer(res, 403, { error: 'This action is only available on the PC.' });
      if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return answer(res, 415, { error: 'Send JSON.' });
      let args, body = {};
      try {
        const text = await readBody(req, bodyMax), j = text.trim() ? JSON.parse(text) : {};
        body = j && typeof j === 'object' ? j : {};
        args = Array.isArray(body.args) ? body.args : [];
      } catch (e) { return answer(res, e.status || 400, { error: e.status ? e.message : 'Bad JSON.' }); }
      // V1.4.1: a change needs the page's confirm pop-up (`confirmed: true`); refused before the handler runs, and logged.
      if (R.needsConfirm(channel, body)) {
        try { audit(R.auditLine({ addr, channel, result: 'refused: needs confirmation' })); } catch {}
        return answer(res, 400, { error: 'Needs confirmation' });
      }
      if (args.length > 8) return answer(res, 400, { error: 'Too many arguments.' });
      let result = null, status = 200, outcome = 'ok', message = '';
      try {
        result = await dispatch(channel, args, { addr });
        if (result && typeof result === 'object' && result.ok === false) outcome = 'failed: ' + (result.error || 'no reason');
      } catch (e) { status = (e && e.status) || 500; message = status === 500 ? 'The action failed.' : String(e.message); outcome = 'refused: ' + message; }
      if (R.changes(channel)) { try { audit(R.auditLine({ addr, channel, result: outcome })); } catch {} }
      return status === 200 ? answer(res, 200, { result: result === undefined ? null : result }) : answer(res, status, { error: message });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return answer(res, 405, { error: 'Use GET.' }, undefined, { Allow: 'GET, HEAD' });
    const file = staticPath(root, url);
    if (!file) return answer(res, 404, 'Not found.', 'text/plain; charset=utf-8');
    fs.readFile(file, (err, buf) => {
      const index = path.basename(file) === 'index.html';
      if (err) return answer(res, 404, index ? 'The new UI is not built yet (run npm run ui:build on the PC).' : 'Not found.', 'text/plain; charset=utf-8');
      answer(res, 200, req.method === 'HEAD' ? '' : buf, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', { 'Cache-Control': index ? 'no-store' : 'max-age=3600' });
    });
  }

  const srv = http.createServer((req, res) => { handle(req, res).catch(() => answer(res, 500, { error: 'Server error.' })); });
  srv.headersTimeout = 10000;
  srv.maxHeadersCount = 60;

  return {
    port,
    listen: () => new Promise((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(port, host, () => { srv.off('error', reject); resolve(srv.address().port); });
    }),
    close: () => new Promise((resolve) => {
      dropClients();
      srv.close(() => resolve());
      if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
    }),
    /** Send one window event to every open /events stream (only events marked remote). */
    broadcast(event, payload) {
      if (!R.isRemoteEvent(event) || !clients.size) return 0;
      let data; try { data = JSON.stringify(payload === undefined ? null : payload); } catch { return 0; }
      const msg = `event: ${event}\ndata: ${data}\n\n`;
      for (const c of clients) { try { c.res.write(msg); } catch {} }
      return clients.size;
    },
    dropClients,
    clientCount: () => clients.size,
  };
  function dropClients() { for (const c of clients) { clearInterval(c.ping); try { c.res.end(); } catch {} } clients.clear(); }
}

function selfTest() {
  const f = [];
  const root = path.resolve('/srv/ui');
  if (staticPath(root, '/') !== path.join(root, 'index.html')) f.push('/ must serve index.html');
  if (staticPath(root, '/assets/a.js?v=1') !== path.join(root, 'assets', 'a.js')) f.push('query must be ignored');
  for (const bad of ['/../secret', '/..%2f..%2fsecret', '/%2e%2e/x', '/a/../../x', '/..\\..\\x', '/%00', '/%E0%A4%A']) if (staticPath(root, bad) !== null) f.push(`path "${bad}" must be refused`);
  const ok = { port: 5190, root, getHash: () => null, dispatch: async () => null };
  for (const h of ['0.0.0.0', '::', 'localhost', '192.168.1.10', '100.64.0.1']) {
    let threw = false; try { createRemoteServer({ ...ok, host: h }); } catch { threw = true; }
    if (!threw) f.push(`bind to ${h} must be refused`);
  }
  try { createRemoteServer(ok); } catch (e) { f.push('127.0.0.1 must be allowed: ' + e.message); }
  let threw = false; try { createRemoteServer({ ...ok, port: 80 }); } catch { threw = true; }
  if (!threw) f.push('low port must be refused');
  return f;
}

module.exports = { createRemoteServer, staticPath, selfTest };
