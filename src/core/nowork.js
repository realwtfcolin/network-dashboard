'use strict';
// "Nothing to run" rule for the Run round / Test run / Run all buttons. Pure.
// Loaded by the renderer as window.NoWork and by Node.
(() => {
  const TIP = 'Nothing to run: no rounds and no pending changes';

  function nothingToRun(p) {
    if (!p || p.general || p.running) return false;
    if ((p.inboxNew || 0) > 0) return false;
    const r = String(p.currentRound || '').trim();
    const noRound = !r || /^none$/i.test(r);
    return noRound || !(p.queuedNew > 0);
  }

  function selfTest() {
    const f = [];
    if (!nothingToRun({ inboxNew: 0, currentRound: 'none', queuedNew: 0 })) f.push('none');
    if (nothingToRun({ inboxNew: 2, currentRound: 'none', queuedNew: 0 })) f.push('pending');
    if (nothingToRun({ inboxNew: 0, currentRound: 'R9', queuedNew: 3 })) f.push('round');
    if (!nothingToRun({ inboxNew: 0, currentRound: 'R9', queuedNew: 0 })) f.push('round no items');
    if (nothingToRun({ general: true, inboxNew: 0, currentRound: '' })) f.push('general');
    if (nothingToRun({ running: true, inboxNew: 0, currentRound: '' })) f.push('running');
    return f;
  }

  const N = { nothingToRun, TIP, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = N;
  else window.NoWork = N;
})();
