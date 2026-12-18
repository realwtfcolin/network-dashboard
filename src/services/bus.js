'use strict';
// Main-process event bus: one place where services announce things ("vault:changed", "run:line", "run:exit",
// "providers:changed") so new features subscribe here instead of being wired into main.js one by one.
// Plain Node, no Electron. A listener that throws never breaks the sender or the other listeners.
const listeners = new Map();   // event -> Set<fn>

function on(event, fn) {
  if (typeof fn !== 'function') return () => {};
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => off(event, fn);
}
function off(event, fn) { const s = listeners.get(event); if (s) { s.delete(fn); if (!s.size) listeners.delete(event); } }
function emit(event, payload) {
  const s = listeners.get(event);
  if (!s) return 0;
  let n = 0;
  for (const fn of Array.from(s)) { try { fn(payload, event); n++; } catch { /* a bad listener must not stop the rest */ } }
  return n;
}
const count = (event) => (listeners.get(event) ? listeners.get(event).size : 0);

function selfTest() {
  const f = [];
  const E = 'selftest:' + Math.random();
  let got = 0;
  const stop = on(E, (p) => { got += p; });
  on(E, () => { throw new Error('bad listener'); });
  const stop3 = on(E, (p) => { got += p * 10; });
  if (emit(E, 1) !== 2 || got !== 11) f.push('emit must reach every good listener (got ' + got + ')');
  stop(); stop3();
  emit(E, 1);
  if (got !== 11) f.push('listener still called after off');
  for (const fn of Array.from(listeners.get(E) || [])) off(E, fn);
  if (count(E) !== 0) f.push('listeners not cleaned up');
  if (emit('nobody:listens', 1) !== 0) f.push('emit without listeners');
  return f;
}

module.exports = { on, off, emit, count, selfTest };
