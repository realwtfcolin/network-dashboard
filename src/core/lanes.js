'use strict';
// V1.2.54: parallel assistant lanes for the Subagents tab. Pure logic: lane ids, lane cap, the usage gate before each
// Deploy, the same-role conflict, and the result line. Works in Node (selfTest) and the renderer (window.Lanes).
// A lane is one run-task.mjs process started with --role and --lane N. Its job key, lock, Stop file and live log all use
// "General tasks lane<N>" (slug General_tasks_lane<N>), so lanes never share a lock. The first lane (and Auto run) keep
// using the plain "General tasks" key as before.
(() => {
  const MAX_FIVE = (typeof module !== 'undefined' && module.exports ? require('./usagelimit') : window.UsageLimit).MAX_FIVE;
  const DEFAULT_CAP = 3, STALE_MS = 2 * 3600e3;
  const cap = (c) => Math.max(1, Math.min(9, Math.floor(Number(c)) || DEFAULT_CAP));
  const laneKey = (n) => `General tasks lane${n}`;
  const isLaneKey = (k) => /^General tasks lane[1-9]$/.test(String(k || ''));
  const laneNum = (k) => (isLaneKey(k) ? Number(String(k).slice(-1)) : 0);
  const laneName = (n) => `Assistant ${n}`;
  // lanes: Map or array of live lane objects { n, role }. Returns the lowest free lane number, or 0 when the cap is reached.
  function nextFree(lanes, capValue) {
    const used = new Set(Array.from(lanes || []).map((l) => (Array.isArray(l) ? l[1].n : l.n)));
    for (let n = 1; n <= cap(capValue); n++) if (!used.has(n)) return n;
    return 0;
  }
  // Two lanes never work on the same role at once (they would take the same waiting task).
  function conflict(lanes, role) {
    const hit = Array.from(lanes || []).map((l) => (Array.isArray(l) ? l[1] : l)).find((l) => l.role === role);
    return hit ? `${laneName(hit.n)} is already working as ${role}. Wait for it to finish, or pick another role.` : '';
  }
  // The usage rule before each Deploy: needs a real or recently calibrated reading, and stops at about MAX_FIVE% of the 5-hour window.
  // latest: the last usage point { fiveHour, t, hasTime } (or null). Returns '' when a lane may start, else the reason.
  function usageGate(latest, nowMs) {
    if (!latest) return 'No usage number has been logged yet. Log a reading first, then Deploy again.';
    if (!latest.hasTime || nowMs - latest.t > STALE_MS) return 'Your last usage number is more than 2 hours old. Log a new reading first.';
    if (Number(latest.fiveHour) >= MAX_FIVE) return `Your last 5-hour reading was ${latest.fiveHour}% (limit about ${MAX_FIVE}%). No new assistant is started.`;
    return '';
  }
  // The line under the Deploy box once a lane has started.
  const startedLine = (n, role, running, capValue) => `${laneName(n)} started as ${role}.` + (running < cap(capValue) ? ' The next Deploy starts another assistant.' : ` ${cap(capValue)} assistants are running (the most at once).`);

  function selfTest() {
    const f = [];
    if (laneKey(2) !== 'General tasks lane2' || !isLaneKey('General tasks lane2') || isLaneKey('General tasks') || isLaneKey('General tasks lane0') || laneNum('General tasks lane3') !== 3) f.push('lane keys');
    if (laneName(2) !== 'Assistant 2') f.push('lane name');
    if (nextFree([], 3) !== 1 || nextFree([{ n: 1 }], 3) !== 2 || nextFree([{ n: 1 }, { n: 3 }], 3) !== 2) f.push('lane ids reuse the lowest free number');
    if (nextFree([{ n: 1 }, { n: 2 }, { n: 3 }], 3) !== 0) f.push('cap reached gives 0');
    if (nextFree(new Map([[1, { n: 1 }]]), 2) !== 2 || nextFree(new Map([[1, { n: 1 }], [2, { n: 2 }]]), 2) !== 0) f.push('works on a Map');
    if (cap(undefined) !== 3 || cap(0) !== 3 || cap(99) !== 9 || cap(2) !== 2) f.push('cap clamp');
    const now = Date.UTC(2026, 11, 18, 12);
    if (!usageGate(null, now)) f.push('gate: no reading must refuse');
    if (!usageGate({ fiveHour: 10, t: now - 3 * 3600e3, hasTime: true }, now)) f.push('gate: old reading must refuse');
    if (!usageGate({ fiveHour: 10, t: now, hasTime: false }, now)) f.push('gate: reading without a time must refuse');
    if (!new RegExp(MAX_FIVE + '%').test(usageGate({ fiveHour: MAX_FIVE, t: now - 600e3, hasTime: true }, now))) f.push('gate: the limit must refuse');
    if (usageGate({ fiveHour: MAX_FIVE - 1, t: now - 600e3, hasTime: true }, now) !== '') f.push('gate: just under the limit, fresh, must allow');
    if (!/Assistant 2/.test(conflict([{ n: 2, role: 'Builder' }], 'Builder')) || conflict([{ n: 2, role: 'Builder' }], 'Art Director') !== '') f.push('same-role conflict');
    if (!/next Deploy starts another/.test(startedLine(1, 'Builder', 1, 3)) || /next Deploy/.test(startedLine(3, 'Builder', 3, 3))) f.push('started line');
    // Same-file conflict at the lock level: the second claim of one role lock (the "wx" flag run-task.mjs uses) must fail.
    try {
      const fs = require('fs'), os = require('os'), path = require('path');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanes-'));
      const claim = path.join(dir, '.lock-General_tasks-role-builder');
      fs.writeFileSync(claim, '1 t', { flag: 'wx' });
      let second = true; try { fs.writeFileSync(claim, '2 t', { flag: 'wx' }); } catch { second = false; }
      if (second) f.push('role claim: second lane must be refused');
      fs.rmSync(dir, { recursive: true, force: true });
      const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'Claude', 'Automation', 'run-task.mjs'), 'utf8');
      if (!/--lane/.test(src) || !/safeWrite/.test(src) || !/ROLE_LOCK/.test(src)) f.push('run-task.mjs lacks --lane / safe-write / role claim');
    } catch (e) { if (e && e.code !== 'ENOENT') f.push('lock test ' + e.message); }
    return f;
  }

  const T = { DEFAULT_CAP, MAX_FIVE, cap, laneKey, isLaneKey, laneNum, laneName, nextFree, conflict, usageGate, startedLine, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Lanes = T;
})();
