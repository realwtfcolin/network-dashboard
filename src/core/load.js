'use strict';
// Simulated load meter: depends only on how many projects are running. Works in Node and in the renderer (window.Load).
(() => {
  const LEVELS = [
    { level: 'idle', label: 'Idle', fill: 0 },
    { level: 'light', label: 'Light load', fill: 1 / 3 },
    { level: 'busy', label: 'Busy', fill: 2 / 3 },
    { level: 'heavy', label: 'Heavy load', fill: 1 },
  ];
  function loadLevel(runningCount) {
    const n = Number.isFinite(runningCount) && runningCount > 0 ? Math.floor(runningCount) : 0;
    return { count: n, ...LEVELS[Math.min(n, 3)] };
  }
  function selfTest() {
    const f = [];
    const want = [[0, 'idle', 0], [1, 'light', 1 / 3], [2, 'busy', 2 / 3], [3, 'heavy', 1], [5, 'heavy', 1], [-1, 'idle', 0], ['x', 'idle', 0]];
    for (const [i, lv, fill] of want) {
      const r = loadLevel(i);
      if (r.level !== lv || r.fill !== fill) f.push(`loadLevel(${i}) gave ${r.level} ${r.fill}`);
    }
    if (loadLevel(5).count !== 5 || loadLevel(2).label !== 'Busy' || loadLevel(3).label !== 'Heavy load') f.push('count or label');
    return f;
  }
  const L = { loadLevel, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else window.Load = L;
})();
