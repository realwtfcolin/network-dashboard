'use strict';
// Pending changes chip effects: pulse while > 0, one bounce when the number goes up. Window.PendFx in the renderer.
(() => {
  const last = new Map(); // project id -> last first-number
  const wentUp = (prev, next) => typeof prev === 'number' && typeof next === 'number' && next > prev;

  const processed = new Map(); // project id -> count when its run started (hidden until it changes)
  // processed: mark (number) or undefined. New notes (n above the mark) bring the pulse back.
  const shouldPulse = (n, mark, prevCount) => {
    if (!(n > 0)) return false;
    if (typeof mark !== 'number') return true;
    return n > mark && (typeof prevCount !== 'number' || n > mark);
  };
  const markProcessed = (key, n) => { processed.set(key, typeof n === 'number' ? n : 0); };
  const clearProcessed = (key) => { processed.delete(key); };
  // Count to show: 0 while the run's own pending notes are marked processed.
  function shown(key, n) {
    const m = processed.get(key);
    if (typeof m !== 'number') return n;
    if (n === m) return 0;
    processed.delete(key); // count dropped (planned) or rose (new notes): real count again
    return n;
  }

  // Call once per project per render with the chip element and the shown count; returns nothing.
  function apply(chip, key, n) {
    if (shouldPulse(n, processed.get(key))) chip.classList.add('pending-pulse');
    const prev = last.get(key);
    last.set(key, n);
    if (wentUp(prev, n)) {
      chip.classList.add('pending-bounce');
      chip.addEventListener('animationend', (e) => { if (e.animationName === 'pendBounce') chip.classList.remove('pending-bounce'); });
    }
  }

  function selfTest() {
    const f = [];
    if (!wentUp(1, 2)) f.push('up');
    if (wentUp(2, 2) || wentUp(3, 1)) f.push('not up');
    if (wentUp(undefined, 3)) f.push('first load');
    if (shouldPulse(3, 3)) f.push('processed hides pulse');
    if (!shouldPulse(4, 3)) f.push('new notes bring it back');
    if (!shouldPulse(2, undefined)) f.push('normal pulse');
    if (shouldPulse(0, undefined)) f.push('zero');
    markProcessed('t', 3);
    if (shown('t', 3) !== 0) f.push('shown processed');
    if (shown('t', 5) !== 5 || shown('t', 3) !== 3) f.push('mark cleared');
    return f;
  }

  const P = { wentUp, apply, shouldPulse, markProcessed, clearProcessed, shown, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else window.PendFx = P;
})();
