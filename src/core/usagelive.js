'use strict';
// V1.5.40: turns the text of Claude/notes/usage-live.json into what the Overview shows: a reading plus a state.
//  live   a reading at most STALE_MS old        stale  a reading older than that (the UI says how old)
//  none   no file or no numbers yet             error  the file exists but cannot be read
const STALE_MS = 10 * 60e3;
const num = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));

function liveState(text, now) {
  if (!text) return { state: 'none', live: null, lastUpdated: null, liveError: '' };
  let j;
  try { j = JSON.parse(text); } catch { return { state: 'error', live: null, lastUpdated: null, liveError: 'usage-live.json is not valid JSON' }; }
  const at = num(j && j.at), five = num(j && j.five), weekly = num(j && j.weekly);
  if (at == null || (five == null && weekly == null)) return { state: 'none', live: null, lastUpdated: null, liveError: '' };
  const live = { five, weekly, fiveResets: num(j.fiveResets), weekResets: num(j.weekResets), at, source: typeof j.source === 'string' ? j.source : '' };
  return { state: now - at > STALE_MS ? 'stale' : 'live', live, lastUpdated: at, liveError: '' };
}

function selfTest() {
  const f = [], N = 1_000_000_000_000;
  if (liveState('', N).state !== 'none') f.push('empty should be none');
  if (liveState('{bad', N).state !== 'error') f.push('bad json should be error');
  if (liveState('{"at":1}', N).state !== 'none') f.push('no numbers should be none');
  const a = liveState(JSON.stringify({ five: 40, weekly: 9, at: N - 60e3, source: 'status line' }), N);
  if (a.state !== 'live' || a.live.five !== 40 || a.lastUpdated !== N - 60e3) f.push('fresh should be live');
  const b = liveState(JSON.stringify({ five: 40, weekly: null, at: N - 11 * 60e3 }), N);
  if (b.state !== 'stale' || b.live.weekly !== null) f.push('old should be stale with the one number kept');
  return f;
}
module.exports = { liveState, STALE_MS, selfTest };
