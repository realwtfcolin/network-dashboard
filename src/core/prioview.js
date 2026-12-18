'use strict';
// Priority area view: locks to the start level while a run is going. Loaded by the renderer as window.PrioView.
(() => {
  // p: { running, deploying, suggested:{level} }; runInfo: { mine, startLevel }; chosen: the user's level
  function priorityView(p, runInfo, chosen) {
    const running = !!(p && (p.running || p.deploying || (runInfo && runInfo.mine)));
    if (running) {
      const start = (runInfo && runInfo.startLevel) || '';
      return { locked: true, level: start || chosen, label: start ? 'Running on ' : 'Running', startLevel: start, suggested: '' };
    }
    const sug = (p && p.suggested && p.suggested.level) || '';
    // V1.2.20: under Auto, autoPick is the level Auto chose (glows, grayed); '' when undecided or a manual pick.
    return { locked: false, level: chosen, label: '', startLevel: '', suggested: sug, autoPick: chosen === 'auto' ? sug : '' };
  }
  function selfTest() {
    const f = [], p = { running: true, currentRound: 'R1', suggested: { level: 'high' } };
    const a = priorityView(p, { startLevel: 'low' }, 'medium');
    if (!a.locked || a.level !== 'low' || a.suggested) f.push('locked view must keep start level, no suggestion');
    const b = priorityView({ ...p, currentRound: 'R2', suggested: { level: 'medium' } }, { startLevel: 'low' }, 'medium');
    if (b.level !== a.level || b.suggested) f.push('round change during run must not move the view');
    if (priorityView(p, null, 'high').label !== 'Running') f.push('external run shows plain Running');
    const c = priorityView({ running: false, suggested: { level: 'medium' } }, null, 'low');
    if (c.locked || c.suggested !== 'medium' || c.level !== 'low') f.push('unlocked view returns suggestion, keeps chosen');
    if (priorityView({ running: false }, null, 'auto').autoPick !== '') f.push('Auto undecided: no glow');
    if (priorityView({ running: false, suggested: { level: 'high' } }, null, 'auto').autoPick !== 'high') f.push('Auto decided: glow on chosen level');
    if (priorityView({ running: false, suggested: { level: 'high' } }, null, 'low').autoPick !== '') f.push('manual pick: no glow');
    return f;
  }
  const T = { priorityView, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T; else window.PrioView = T;
})();
