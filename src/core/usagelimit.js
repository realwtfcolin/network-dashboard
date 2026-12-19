'use strict';
// V1.2.63: the one renderer/core-side copy of the 5-hour usage stop. A selfTest checks it equals MAX_FIVE in
// Claude/Automation/until-done.mjs. Every text, gate and graph line reads MAX_FIVE from here; no other file hard-codes it.
// Works in Node (selfTest) and the renderer (window.UsageLimit).
(() => {
  const MAX_FIVE = 90;
  const selfTest = () => {
    const f = [];
    try {
      const fs = require('fs'), path = require('path');
      const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'Claude', 'Automation', 'until-done.mjs'), 'utf8');
      const m = /MAX_FIVE\s*=\s*(\d+)/.exec(src);
      if (!m || Number(m[1]) !== MAX_FIVE) f.push('MAX_FIVE differs from until-done.mjs (' + (m && m[1]) + ' vs ' + MAX_FIVE + ')');
    } catch (e) { if (e && e.code !== 'ENOENT') f.push('read until-done.mjs ' + e.message); }
    return f;
  };
  const T = { MAX_FIVE, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.UsageLimit = T;
})();
