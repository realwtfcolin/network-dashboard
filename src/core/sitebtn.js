'use strict';
// Pure view model for the Live / Offline status box beside the rocket (indicator only). Loaded as window.Sitebtn and by scripts/check.mjs.
(() => {
  function siteBtnView(state) {
    if (state === 'live') return { cls: 'on', label: 'Live' };
    if (state === 'offline') return { cls: 'off', label: 'Offline' };
    return { cls: 'unk', label: 'Unknown' };
  }

  // V1.0.12: the rocket box follows the site state.
  function rocketView(state) {
    if (state === 'live') return { action: 'disconnect', label: 'Disconnect', cls: 'disc', icon: '⏻' };
    if (state === 'offline') return { action: 'reconnect', label: 'Reconnect', cls: 'reco', icon: '🔌' };
    return { action: 'publish', label: 'Publish live', cls: '', icon: '🚀' };
  }

  function selfTest() {
    const f = [];
    const eq = (a, b, m) => { if (a !== b) f.push(m + ': got ' + a + ', want ' + b); };
    eq(rocketView('live').action, 'disconnect', 'rocket live');
    eq(rocketView('offline').action, 'reconnect', 'rocket offline');
    eq(rocketView('checking').action, 'publish', 'rocket other');
    eq(rocketView(undefined).label, 'Publish live', 'rocket undefined');
    let v = siteBtnView('live');
    eq(v.cls, 'on', 'live cls'); eq(v.label, 'Live', 'live label'); eq(v.hint, undefined, 'no hint');
    v = siteBtnView('offline');
    eq(v.cls, 'off', 'offline cls'); eq(v.label, 'Offline', 'offline label');
    v = siteBtnView('checking');
    eq(v.cls, 'unk', 'unknown cls'); eq(v.label, 'Unknown', 'unknown label');
    v = siteBtnView(undefined); eq(v.cls, 'unk', 'undefined cls');
    return f;
  }

  const T = { siteBtnView, rocketView, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Sitebtn = T;
})();
