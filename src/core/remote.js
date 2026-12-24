'use strict';
// V1.3.6: remote access safety core (plain Node, no Electron). Used by src/services/remoteserver.js and src/main-remote.js.
//  - token: 32 random bytes, base64url; only its hash is stored; checks run in constant time
//  - allowlist: a channel is remote only when src/ipc/channels.js marks it `remote: true` AND it is not on the NEVER list
//  - rate limiter (default 30 requests per 10 s per key), Host check, the audit line format (never holds a token)
const crypto = require('crypto');
const { CHANNELS } = require('../ipc/channels');

// Never callable remotely, even if someone marks them `remote: true` by mistake (defense in depth; selfTest flags it).
const NEVER = [/^open:/, /openClaude$/i, /^setup:/, /^settings:/, /^remote:/, /^window:/, /^gh:/, /^deploy:/, /^publish:/, /^site:/,
  /^vault:(choose|cleanReports|savePositions)$/, /^run:(clearLock|reattach)$/, /^providers:set$/, /delete/i,
  /^report:(open|send)$/, /^usage:setResets$/, /^alert:flash$/, /^fanout:(start|plan)$/,   // V1.4.2: starting workers stays on the PC
  /^install:/, /^inbox:act/];   // V1.5.158: the action buttons of an Inbox message
// V1.4.0: the read-only channels (beyond vault:load, now:build and overview:updates) that may cross; selfTest pins the exact set.
const READ_ONLY = ['reports:all', 'reports:read', 'brain:data', 'admin:history', 'admin:state', 'usage:overview', 'runlog:list', 'runlog:detail', 'agents:list', 'agents:board', 'providers:status', 'fanout:status'];
const BASE_READ = ['vault:load', 'now:build', 'overview:updates'];
// Remote calls that change something: each one gets a line in notes/Remote Log.md and must carry `confirmed: true` (V1.4.1).
const CHANGES = new Set(['run:start', 'run:stop', 'run:stopExternal', 'run:clearPause', 'priority:set', 'handoff:approve', 'handoff:decline',
  'task:add', 'overview:clearUpdate', 'fanout:stop']);

const never = (name) => NEVER.some((re) => re.test(name));
function isRemoteChannel(name, list = CHANNELS) {
  const c = typeof name === 'string' && Object.prototype.hasOwnProperty.call(list, name) ? list[name] : null;
  return !!(c && c.remote === true && c.kind === 'invoke' && !never(name));
}
function isRemoteEvent(name, list = CHANNELS) {
  const c = typeof name === 'string' && Object.prototype.hasOwnProperty.call(list, name) ? list[name] : null;
  return !!(c && c.remote === true && c.kind === 'event' && !never(name));
}
const changes = (name) => CHANGES.has(name);
/** True when a remote call to this channel must be refused because the body lacks `confirmed: true` (exactly the boolean true). */
const needsConfirm = (name, body) => CHANGES.has(name) && !(body && body.confirmed === true);

const newToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = (t) => 'sha256:' + crypto.createHash('sha256').update(String(t), 'utf8').digest('hex');
/** Constant-time check of a presented token against the stored hash (both sides hashed to equal length first). */
function checkToken(given, storedHash) {
  if (typeof given !== 'string' || !given || given.length > 200 || typeof storedHash !== 'string' || !storedHash.startsWith('sha256:')) return false;
  const a = Buffer.from(hashToken(given)), b = Buffer.from(storedHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/** V1.4.2: the link's token also expires `hours` after it was made (madeAt = ms). A missing madeAt counts as expired. */
const EXPIRED_MESSAGE = 'This link has expired. Make a new one in Settings on the PC.';
function tokenExpired(madeAt, hours, now = Date.now()) {
  const h = Number(hours), m = Number(madeAt);
  return !Number.isFinite(m) || !(h > 0) || now - m >= h * 3600 * 1000 || now < m - 60000;
}
/** 'ok' | 'bad' (wrong token) | 'expired' (right token, too old). */
function tokenState(given, storedHash, madeAt, hours, now = Date.now()) {
  if (!checkToken(given, storedHash)) return 'bad';
  return tokenExpired(madeAt, hours, now) ? 'expired' : 'ok';
}
/** Token from an `Authorization: Bearer ...` header, or null. */
function bearer(header) {
  const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(typeof header === 'string' ? header.trim() : '');
  return m ? m[1] : null;
}

/** Sliding-window limiter: hit(key) is true while the key made fewer than `max` requests in the last `windowMs`. */
function createLimiter({ max = 30, windowMs = 10000, now = Date.now } = {}) {
  const seen = new Map();
  return {
    hit(key) {
      const t = now(), k = String(key), list = (seen.get(k) || []).filter((x) => t - x < windowMs);
      const ok = list.length < max;
      if (ok) list.push(t);
      seen.set(k, list);
      if (seen.size > 1000) for (const [kk, v] of seen) if (!v.length || t - v[v.length - 1] >= windowMs) seen.delete(kk);
      return ok;
    },
  };
}

/** Only the loopback address may be bound; Tailscale serve forwards to it. */
const bindOk = (host) => host === '127.0.0.1';
/** Host header check (DNS-rebinding guard): the local address, or a Tailscale *.ts.net name. */
function hostOk(host, port) {
  const h = String(host || '').toLowerCase();
  if (h === `127.0.0.1:${port}` || h === `localhost:${port}`) return true;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net(:443)?$/.test(h);
}

const pad = (n) => String(n).padStart(2, '0');
const clean = (s, max) => String(s == null ? '' : s).replace(/[\r\n|`\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** One audit line: time, remote address, channel, result. Nothing else (never a token or the call's arguments). */
function auditLine({ at = new Date(), addr, channel, result }) {
  const d = at instanceof Date ? at : new Date(at);
  const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const a = String(addr || '').replace(/[^0-9a-fA-F.:]/g, '').slice(0, 45) || 'unknown';
  const ch = /^[a-z]+:[A-Za-z]+$/.test(String(channel)) ? channel : 'bad-channel';
  return `- ${when} · ${a} · ${ch} · ${clean(result, 80).replace(/[A-Za-z0-9_-]{40,}/g, '[hidden]') || 'n/a'}`;
}

function selfTest() {
  const f = [];
  for (const n of ['open:folder', 'open:vault', 'setup:openClaude', 'project:openClaude', 'setup:fix', 'vault:cleanReports', 'settings:alert', 'gh:push', 'gh:commit', 'deploy:start', 'publish:start', 'remote:set', 'remote:off', 'window:fullscreen', 'nope:nothing', '__proto__', 'constructor'])
    if (isRemoteChannel(n)) f.push(`"${n}" must not be remote`);
  for (const n of ['vault:load', 'now:build', 'run:start', 'run:stop', 'run:clearPause', 'priority:set', 'handoff:approve', 'handoff:decline'])
    if (!isRemoteChannel(n)) f.push(`"${n}" should be remote`);
  if (!isRemoteEvent('run:line') || isRemoteEvent('window:fullscreenChanged') || isRemoteEvent('vault:load')) f.push('remote events wrong');
  for (const [n, c] of Object.entries(CHANNELS)) if (c.remote === true && never(n)) f.push(`channels.js marks "${n}" remote but it is on the NEVER list`);
  for (const n of CHANGES) if (!isRemoteChannel(n)) f.push(`CHANGES lists "${n}" that is not remote`);
  // V1.4.0: every channel marked remote passes the gate, the local-only list is unreachable, and the read set is exactly the audited one.
  for (const [n, c] of Object.entries(CHANNELS)) if (c.remote === true && !(c.kind === 'event' ? isRemoteEvent(n) : c.kind === 'invoke' && isRemoteChannel(n))) f.push(`"${n}" is marked remote but does not pass the gate`);
  for (const n of ['vault:choose', 'vault:cleanReports', 'report:open', 'report:send', 'usage:setResets', 'providers:set', 'run:clearLock', 'run:reattach', 'alert:flash', 'autoall:summary', 'deploy:start', 'publish:start', 'gh:push', 'gh:commit', 'gh:refresh', 'site:offline', 'site:online', 'remote:set'])
    if (isRemoteChannel(n) || isRemoteEvent(n)) f.push(`"${n}" must stay local only`);
  for (const n of ['vault:choose', 'vault:cleanReports', 'report:open', 'report:send', 'usage:setResets', 'providers:set', 'run:clearLock', 'run:reattach', 'alert:flash'])
    if (!never(n)) f.push(`"${n}" must be on the NEVER list`);
  const readSet = Object.entries(CHANNELS).filter(([n, c]) => c.remote === true && c.kind === 'invoke' && !CHANGES.has(n)).map(([n]) => n).sort().join(',');
  if (readSet !== [...BASE_READ, ...READ_ONLY].sort().join(',')) f.push('the remote read channels are not exactly the audited list: ' + readSet);
  // V1.4.1: the confirm rule. A change channel needs `confirmed: true` in the body; a read channel never does; the never-list stays unreachable.
  for (const n of ['task:add','overview:clearUpdate', 'fanout:stop']) if (!changes(n) || !isRemoteChannel(n)) f.push(`"${n}" should be a confirmed change`);
  // V1.4.2: the remote Fan Out set is exactly stop (a change) and status (a read); start and plan are PC-only.
  const fo = Object.entries(CHANNELS).filter(([n, c]) => /^fanout:/.test(n) && c.remote === true).map(([n]) => n).sort().join(',');
  if (fo !== 'fanout:status,fanout:stop') f.push('the remote Fan Out channels must be exactly fanout:stop and fanout:status: ' + fo);
  for (const n of ['fanout:start', 'fanout:plan']) if (isRemoteChannel(n) || !never(n) || changes(n)) f.push(`"${n}" must stay on the PC`);
  for (const n of ['vault:load', 'reports:all', 'fanout:status']) if (needsConfirm(n, {})) f.push(`"${n}" is a read channel and must not need confirm`);
  for (const n of CHANGES) {
    if (!needsConfirm(n, {}) || !needsConfirm(n, { confirmed: 'true' }) || !needsConfirm(n, { confirmed: 1 }) || needsConfirm(n, { confirmed: true })) f.push(`"${n}" confirm rule wrong`);
  }
  if (isRemoteChannel('deploy:start') || isRemoteChannel('publish:start') || isRemoteChannel('gh:push') || isRemoteChannel('gh:commit') || isRemoteChannel('remote:set')) f.push('the never-list must stay unreachable');
  if (!isRemoteChannel('x:y', { 'x:y': { remote: true, kind: 'invoke' } }) || isRemoteChannel('x:y', { 'x:y': { kind: 'invoke' } })) f.push('allowlist flag ignored');
  const t = newToken(), h = hashToken(t);
  // V1.4.2: expiry with a fake clock (168 h by default): fresh is ok, a wrong token is bad, a token past its hours is expired, a missing made-time is expired.
  const T0 = 1_800_000_000_000, HRS = 168, edge = T0 + HRS * 3600 * 1000;
  if (tokenState(t, h, T0, HRS, T0 + 1000) !== 'ok' || tokenState(t, h, T0, HRS, edge - 1) !== 'ok') f.push('fresh token must be ok');
  if (tokenState(t, h, T0, HRS, edge) !== 'expired' || tokenState(t, h, T0, HRS, edge + 86400000) !== 'expired') f.push('old token must be expired');
  if (tokenState(t, h, undefined, HRS, T0) !== 'expired' || tokenState(t, h, T0, 0, T0) !== 'expired') f.push('missing made-time or hours must count as expired');
  if (tokenState('x'.repeat(43), h, T0, HRS, T0) !== 'bad') f.push('wrong token must be bad');
  if (!/expired/.test(EXPIRED_MESSAGE)) f.push('expiry message missing');
  if (!/^[A-Za-z0-9_-]{43}$/.test(t)) f.push('token must be 32 bytes base64url');
  if (newToken() === t) f.push('tokens repeat');
  if (h === t || h.includes(t)) f.push('stored value must not be the token');
  if (!checkToken(t, h)) f.push('right token refused');
  if (checkToken(t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'), h) || checkToken('', h) || checkToken(undefined, h) || checkToken(t, undefined) || checkToken(t, t)) f.push('wrong or missing token accepted');
  if (bearer('Bearer ' + t) !== t || bearer(t) !== null || bearer('Bearer a b') !== null || bearer(undefined) !== null) f.push('bearer parse wrong');
  let clock = 0;
  const lim = createLimiter({ max: 30, windowMs: 10000, now: () => clock });
  let okCount = 0;
  for (let i = 0; i < 31; i++) if (lim.hit('k')) okCount++;
  if (okCount !== 30) f.push('rate limit must allow 30 then refuse (allowed ' + okCount + ')');
  if (!lim.hit('other')) f.push('rate limit must be per key');
  clock = 10001;
  if (!lim.hit('k')) f.push('rate limit must recover after the window');
  if (!bindOk('127.0.0.1') || bindOk('0.0.0.0') || bindOk('::') || bindOk('localhost') || bindOk('192.168.1.5')) f.push('bind check wrong');
  if (!hostOk('127.0.0.1:5190', 5190) || !hostOk('pc.tail1234.ts.net', 5190) || hostOk('evil.com', 5190) || hostOk('127.0.0.1:80', 5190) || hostOk('ts.net.evil.com', 5190) || hostOk('', 5190)) f.push('host check wrong');
  const line = auditLine({ at: new Date(2026, 11, 19, 9, 5, 7), addr: '100.64.0.1', channel: 'run:start', result: 'ok ' + t });
  if (line !== '- 2026-12-19 09:05:07 · 100.64.0.1 · run:start · ok [hidden]') f.push('audit line format: ' + line);
  if (auditLine({ addr: 'x\n## Bad', channel: 'bad channel', result: 'a\nb' }).includes('\n')) f.push('audit line must be one line');
  return f;
}

module.exports = { NEVER, CHANGES, isRemoteChannel, isRemoteEvent, changes, needsConfirm, newToken, hashToken, checkToken, tokenExpired, tokenState, EXPIRED_MESSAGE, bearer, createLimiter, bindOk, hostOk, auditLine, selfTest };
