'use strict';
// Detects the run script's "Nothing to do" line. Pure. Loaded by the renderer as window.Nothing and by Node.
(() => {
  const isNothingToDo = (line) => typeof line === 'string' && /^\s*Nothing to do/.test(line);
  function selfTest() {
    const f = [];
    if (!isNothingToDo('Nothing to do: there are no new pending changes and CURRENT ROUND is none.')) f.push('match');
    if (isNothingToDo('Builder is building R5')) f.push('other');
    if (isNothingToDo('')) f.push('empty');
    return f;
  }
  const N = { isNothingToDo, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = N;
  else window.Nothing = N;
})();
