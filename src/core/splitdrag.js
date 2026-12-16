'use strict';
// Pure helpers for the draggable dividers between split console panes. Works in Node and as window.SplitDragCore.
(() => {
  const MIN = 220;
  const num = (x) => typeof x === 'number' && isFinite(x);
  // Move the divider between two neighbours: a and b are pixel widths, dx the drag. Returns the new [a, b] (sum kept).
  function clampPair(a, b, dx, min) {
    min = num(min) ? min : MIN;
    const sum = a + b;
    if (!num(a) || !num(b) || !num(dx) || sum < 2 * min) return [a, b];
    const na = Math.max(min, Math.min(sum - min, a + dx));
    return [na, sum - na];
  }
  // Turn saved fractions into pixel widths for n panes in `total` px (equal widths if saved data is unusable).
  function toWidths(total, fr, n, min) {
    min = num(min) ? min : MIN;
    const ok = Array.isArray(fr) && fr.length === n && fr.every((x) => num(x) && x > 0);
    const s = ok ? fr.reduce((p, c) => p + c, 0) : 0;
    const w = Array.from({ length: n }, (_, i) => (ok ? (fr[i] / s) * total : total / n));
    return w.map((x) => Math.max(min, x));
  }
  function selfTest() {
    const f = [];
    let r = clampPair(300, 300, 500, 220);
    if (r[0] !== 380 || r[1] !== 220) f.push('clamp right');
    r = clampPair(300, 300, -500, 220);
    if (r[0] !== 220 || r[1] !== 380) f.push('clamp left');
    r = clampPair(300, 300, 40, 220);
    if (r[0] !== 340 || r[1] !== 260) f.push('plain move');
    r = clampPair(300, 100, 10, 220);
    if (r[0] !== 300 || r[1] !== 100) f.push('too narrow stays');
    if (!Number.isNaN(clampPair(NaN, 300, 5)[0])) f.push('NaN not kept');
    const w = toWidths(900, null, 3);
    if (w.length !== 3 || w[0] !== 300) f.push('equal widths');
    const v = toWidths(800, [1, 3], 2);
    if (v[0] !== 220 || v[1] !== 600) f.push('fractions clamp');
    if (toWidths(600, [1, 'x'], 2)[0] !== 300) f.push('bad saved data');
    return f;
  }
  const api = { MIN, clampPair, toWidths, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.SplitDragCore = api;
})();
