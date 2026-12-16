'use strict';
// Panel size limits and clamping. Works in Node (core) and in the renderer (window.Layout).
(() => {
  const L = {
    LEFT: { min: 200, max: 480, def: 270 },
    RIGHT: { min: 300, max: 1200, def: 700 },
    SPLIT: { min: 220, def: 340, statusMin: 240 },
    STACK_W: 1100,
    CONSOLE: { min: 80, def: 160 },
    GRAPH_MIN: 320,
    STEP: 16,
  };
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  // winW: window width; the graph always keeps GRAPH_MIN.
  L.clampLeft = (v, winW, rightW) => {
    if (!num(v)) return L.LEFT.def;
    let max = L.LEFT.max;
    if (num(winW)) max = Math.min(max, winW - (num(rightW) ? rightW : L.RIGHT.def) - L.GRAPH_MIN);
    return Math.round(Math.max(L.LEFT.min, Math.min(max, v)));
  };
  L.clampRight = (v, winW, leftW) => {
    if (!num(v)) return L.RIGHT.def;
    let max = L.RIGHT.max;
    if (num(winW)) max = Math.min(max, Math.floor(winW * 0.7), winW - (num(leftW) ? leftW : L.LEFT.def) - L.GRAPH_MIN);
    return Math.round(Math.max(L.RIGHT.min, Math.min(max, v)));
  };
  // total: right region width; split: Overview column width. Both columns keep their minimum.
  L.clampSplit = (total, split) => {
    const mo = L.SPLIT.min, ms = L.SPLIT.statusMin;
    if (!num(split)) split = L.SPLIT.def;
    if (!num(total)) return Math.round(Math.max(mo, split));
    if (total < mo + ms) return Math.max(0, Math.floor(total * mo / (mo + ms)));
    return Math.round(Math.max(mo, Math.min(total - ms, split)));
  };
  L.clampConsole =(v, winH) => {
    if (!num(v)) return L.CONSOLE.def;
    // Leave about 160 px for Overview and Status above it (top bar 48 + console bar 40 + 160).
    const max = num(winH) ? Math.max(L.CONSOLE.min, Math.min(Math.floor(winH * 0.6), winH - 248)) : 600;
    return Math.round(Math.max(L.CONSOLE.min, Math.min(max, v)));
  };
  // Validate saved sizes: keep only numbers, clamp to the fixed limits (window size is applied on load).
  L.cleanSaved = (o) => {
    const r = {};
    if (!o || typeof o !== 'object') return r;
    if (num(o.leftW)) r.leftW = L.clampLeft(o.leftW);
    if (num(o.rightW)) r.rightW = L.clampRight(o.rightW);
    if (num(o.splitW)) r.splitW = L.clampSplit(undefined, o.splitW);
    if (num(o.consoleH)) r.consoleH = L.clampConsole(o.consoleH);
    return r;
  };
  L.selfTest = () => {
    const f = [];
    if (L.clampLeft(50) !== 200) f.push('left min');
    if (L.clampLeft(9999) !== 480) f.push('left max');
    if (L.clampRight(9999) !== 1200) f.push('right max');
    if (L.clampRight(1) !== 300) f.push('right min');
    if (L.clampLeft(480, 1000, 330) !== 350) f.push('graph keeps 320 (left)');
    if (L.clampRight(640, 1000, 270) !== 410) f.push('graph keeps 320 (right)');
    if (L.clampConsole(10, 800) !== 80) f.push('console min');
    if (L.clampConsole(900, 800) !== 480) f.push('console max 60%');
    if (L.clampConsole(900, 500) !== 252) f.push('console leaves room above');
    if (L.clampLeft('x') !== 270 || L.clampRight(NaN) !== 700 || L.clampConsole(null) !== 160) f.push('non-numbers');
    const c = L.cleanSaved({ leftW: 'a', rightW: 1000, consoleH: 100, extra: 1 });
    if ('leftW' in c || c.rightW !== 1000 || c.consoleH !== 100 || 'extra' in c) f.push('cleanSaved');
    if (L.clampSplit(600, 100) !== 220 || L.clampSplit(600, 900) !== 360 || L.clampSplit(600, 300) !== 300) f.push('split clamp');
    if (L.clampSplit(100, 300) !== 47 || L.clampSplit(0, 300) !== 0 || L.clampSplit(NaN, 'x') !== 340) f.push('split small total');
    if (Object.keys(L.cleanSaved(5)).length) f.push('cleanSaved non-object');
    return f;
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else window.Layout = L;
})();
