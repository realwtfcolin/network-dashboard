'use strict';
// Graph motion mode: 'fluid' (nodes float and drift) or 'static' (nodes stay put; only drag and Reorganize move them).
(function (root) {
  const MODES = ['fluid', 'static'];
  const normalizeMode = (saved) => (MODES.includes(saved) ? saved : 'fluid');
  const nextMode = (mode) => (normalizeMode(mode) === 'fluid' ? 'static' : 'fluid');
  const forcesOn = (mode) => normalizeMode(mode) === 'fluid';
  function selfTest() {
    const t = [];
    const ck = (n, ok) => { if (!ok) t.push(n); };
    ck('default', normalizeMode(undefined) === 'fluid' && normalizeMode(null) === 'fluid');
    ck('bad value', normalizeMode('wobbly') === 'fluid' && normalizeMode(5) === 'fluid');
    ck('remembered', normalizeMode('static') === 'static' && normalizeMode('fluid') === 'fluid');
    ck('switch', nextMode('fluid') === 'static' && nextMode('static') === 'fluid' && nextMode('zzz') === 'static');
    ck('forces', forcesOn('fluid') && !forcesOn('static') && forcesOn('zzz'));
    return t;
  }
  const api = { normalizeMode, nextMode, forcesOn, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MotionMode = api;
})(typeof window !== 'undefined' ? window : globalThis);
