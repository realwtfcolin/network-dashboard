'use strict';
// Live follow camera helper (R5z33). Pure: frameFor() works out the view that frames two points.
// window.Follow in the renderer; required by src/core/follow.js for selfTest.
(() => {
  // a, b: {x, y} (b may be missing: a alone). viewport: {w, h}. padding: world units around the points.
  function frameFor(a, b, viewport, padding) {
    const A = a || { x: 0, y: 0 }, B = b || A;
    const w = Math.max(1, (viewport && viewport.w) || 800), h = Math.max(1, (viewport && viewport.h) || 600);
    const pad = Number.isFinite(padding) ? padding : 0;
    const x0 = Math.min(A.x, B.x) - pad, x1 = Math.max(A.x, B.x) + pad;
    const y0 = Math.min(A.y, B.y) - pad, y1 = Math.max(A.y, B.y) + pad;
    const zoom = Math.min(w / Math.max(1, x1 - x0), h / Math.max(1, y1 - y0), 1.5); // same clamp as fit()
    return { zoom, px: w / 2 - ((x0 + x1) / 2) * zoom, py: h / 2 - ((y0 + y1) / 2) * zoom };
  }

  function selfTest() {
    const f = [];
    const close = (x, y) => Math.abs(x - y) < 1e-6;
    const r = frameFor({ x: 0, y: 0 }, { x: 400, y: 0 }, { w: 800, h: 600 }, 100);
    if (!close(r.zoom, 1.5) && !(r.zoom <= 1.5)) f.push('two: zoom ' + r.zoom);
    if (!close(r.px + 200 * r.zoom, 400)) f.push('two: not centred ' + JSON.stringify(r));
    const one = frameFor({ x: 50, y: 50 }, null, { w: 800, h: 600 }, 60);
    if (!close(one.zoom, 1.5)) f.push('one: zoom ' + one.zoom);
    if (!close(one.px + 50 * one.zoom, 400) || !close(one.py + 50 * one.zoom, 300)) f.push('one: not centred');
    const same = frameFor({ x: 10, y: 10 }, { x: 10, y: 10 }, { w: 800, h: 600 }, 0);
    if (!close(same.zoom, 1.5) || !Number.isFinite(same.px)) f.push('identical points');
    const tiny = frameFor({ x: 0, y: 0 }, { x: 1000, y: 1000 }, { w: 0, h: 0 }, 50);
    if (!(tiny.zoom > 0) || !Number.isFinite(tiny.px)) f.push('tiny viewport');
    const wide = frameFor({ x: 0, y: 0 }, { x: 2000, y: 0 }, { w: 800, h: 600 }, 0);
    if (!(wide.zoom < 1)) f.push('wide: should zoom out');
    return f;
  }

  const F = { frameFor, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = F;
  else window.Follow = F;
})();
