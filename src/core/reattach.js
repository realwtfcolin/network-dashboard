'use strict';
// Pure helpers for reattaching to a run that kept going after the dashboard closed. Plain Node.
const MAX_LINES = 2000;

// Lock text like "1234 2026-12-16T15:41:00.000Z" -> { pid, started: Date|null }, or null if there is no pid.
function readLock(text) {
  const m = String(text || '').trim().match(/^(\d+)\b\s*(.*)$/);
  if (!m) return null;
  const pid = Number(m[1]);
  if (!(pid > 0)) return null;
  const d = m[2] ? new Date(m[2].trim()) : null;
  return { pid, started: d && !isNaN(d) ? d : null };
}

// New complete lines since offset (a character offset) and the new offset. A partial last line waits for its newline.
// A shrunk or reset file restarts from 0. Only the last MAX_LINES lines are returned.
function tailLog(text, offset) {
  const t = String(text || '');
  let from = Number.isInteger(offset) && offset >= 0 && offset <= t.length ? offset : 0;
  const end = t.lastIndexOf('\n') + 1;
  if (end <= from) return { lines: [], offset: from };
  let lines = t.slice(from, end).split(/\r?\n/);
  lines.pop();
  if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES);
  return { lines, offset: end };
}

// 'running' (pid alive: replay and tail), 'finished' (dead pid and a report exists: show it), 'stale' (dead pid, nothing else), 'none'.
function reattachState(lock, pidAlive, newestReport) {
  if (!lock) return { state: 'none' };
  if (pidAlive) return { state: 'running', started: lock.started };
  return { state: newestReport ? 'finished' : 'stale', report: newestReport || null };
}

const clock = (d) => { let h = d.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${String(h).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${ap}`; };
const reattachedLine = (lock) => `Reattached to the run in progress${lock && lock.started ? ` (started ${clock(lock.started)})` : ''}`;

function selfTest() {
  const f = [];
  const l = readLock('1234 2026-12-16T15:41:00');
  if (!l || l.pid !== 1234 || !l.started) f.push('readLock alive text');
  if (readLock('') !== null || readLock('garbage') !== null || readLock('0 x') !== null) f.push('readLock empty or corrupt');
  if (readLock('77').started !== null) f.push('readLock no time');
  let t = tailLog('a\nb\npart', 0);
  if (t.lines.join() !== 'a,b' || t.offset !== 4) f.push('tail partial line ' + JSON.stringify(t));
  t = tailLog('a\nb\npart\n', t.offset);
  if (t.lines.join() !== 'part' || t.offset !== 9) f.push('tail next chunk');
  if (tailLog('a\n', 99).lines.join() !== 'a') f.push('tail reset offset');
  if (tailLog('a\n', 2).lines.length) f.push('tail nothing new');
  const big = Array.from({ length: 2500 }, (_, i) => 'l' + i).join('\n') + '\n';
  if (tailLog(big, 0).lines.length !== MAX_LINES || tailLog(big, 0).lines.pop() !== 'l2499') f.push('tail cap');
  if (reattachState(l, true, null).state !== 'running') f.push('state alive');
  if (reattachState(l, false, 'r.md').state !== 'finished') f.push('state dead+report');
  if (reattachState(l, false, null).state !== 'stale') f.push('state dead');
  if (reattachState(null, false, null).state !== 'none') f.push('state no lock');
  if (!/^Reattached to the run in progress \(started \d\d:\d\d [AP]M\)$/.test(reattachedLine(l))) f.push('line text ' + reattachedLine(l));
  return f;
}

module.exports = { readLock, tailLog, reattachState, reattachedLine, selfTest };
