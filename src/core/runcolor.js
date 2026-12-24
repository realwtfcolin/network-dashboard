'use strict';
// V1.5.137-2: "the run color", one rule for the sidebar, the Graph status box, the run bar and Roles & Skills: the color of the run
// the run bar shows (selected) if it is running, else of the first running one (fixed order, so it never flickers).
// The colors themselves are in ui/projects/runColor.ts. Works in Node (selfTest) and the renderer.
(() => {
  const SLOTS = { debug: 'General tasks debug', vault: 'General tasks vault' };
  const GT = 'General tasks';

  const pickRun = (shown, running) => (running.includes(shown) ? shown : running[0] || '');

  function selfTest() {
    const f = [];
    // Which runs are going is core/runstate.js (the one shared source).
    const runningOf = typeof require === 'function' ? (projects, mine) => require('./runstate').runState({ projects, mine }).running : null;
    if (!runningOf) return f;
    const projects = [{ name: 'A', running: true }, { name: 'B', running: true }, { name: GT, general: true, slots: {} }];
    const two = runningOf(projects, new Set());
    if (two.join() !== 'A,B') f.push('two runs, in vault order');
    if (pickRun('B', two) !== 'B') f.push('the shown run wins while it runs');
    if (pickRun('C', two) !== 'A' || pickRun('', two) !== 'A') f.push('else the first running one');
    if (runningOf(projects, new Set(['B', 'A'])).join() !== 'A,B') f.push('the order does not follow who started last');
    if (pickRun('A', []) !== '') f.push('nothing running');
    const q = runningOf([{ name: 'A' }, { name: GT, general: true, slots: { vault: true }, laneQueues: ['debug'] }], new Set());
    if (q.join() !== `${SLOTS.debug},${SLOTS.vault}`) f.push('task queues and own lanes count');
    return f;
  }

  const R = { pickRun, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = R;
  else window.RunColor = R;
})();
