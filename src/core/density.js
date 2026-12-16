'use strict';
// Arrow density shows effort (R5z35): how many moving arrows a live line carries. Works in Node and in the renderer (window.Density).
(() => {
  const MAX_PER_LINE = 6; // hard cap on moving items per line
  const TABLE = { low: { count: 2, speed: 1 }, medium: { count: 4, speed: 1.15 }, high: { count: 6, speed: 1.3 } };
  // speed is a multiplier on the base dot speed.
  function densityFor(level) {
    const k = String(level || '').toLowerCase();
    const d = Object.prototype.hasOwnProperty.call(TABLE, k) ? TABLE[k] : TABLE.medium;
    return { count: Math.min(MAX_PER_LINE, d.count), speed: d.speed };
  }
  // Level of the step actually running: a chosen level wins; under Auto use the step's own level.
  function stepLevel(chosen, step, auto) {
    const c = String(chosen || 'auto').toLowerCase();
    if (c === 'low' || c === 'medium' || c === 'high') return c;
    const a = auto || {};
    if (step === 'pm-plan') return a.plan || 'medium';
    if (step === 'pm-review') return a.review || 'low';
    return a.build || 'medium';
  }
  function selfTest() {
    const f = [];
    const l = densityFor('Low'), m = densityFor('medium'), h = densityFor('HIGH');
    if (!(l.count < m.count && m.count < h.count)) f.push('counts do not increase');
    if (!(l.speed <= m.speed && m.speed <= h.speed)) f.push('speeds do not increase');
    for (const k of ['low', 'medium', 'high', 'x', undefined]) if (densityFor(k).count > MAX_PER_LINE) f.push('cap broken');
    if (densityFor('junk').count !== m.count || densityFor(undefined).count !== m.count || densityFor('toString').count !== m.count) f.push('fallback is not medium');
    const A = { plan: 'high', build: 'medium', review: 'low' };
    if (stepLevel('auto', 'pm-plan', A) !== 'high' || stepLevel('auto', 'builder', A) !== 'medium' || stepLevel('auto', 'pm-review', A) !== 'low') f.push('auto steps');
    if (stepLevel('high', 'pm-review', A) !== 'high' || stepLevel(undefined, 'builder', null) !== 'medium') f.push('chosen or default level');
    return f;
  }
  const D = { densityFor, stepLevel, MAX_PER_LINE, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = D;
  else window.Density = D;
})();
