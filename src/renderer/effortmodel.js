'use strict';
// V1.2.10: one model icon per model (Haiku leaf, Sonnet spark, Opus gem, Fable book) and one effort icon
// (a row of three dots, 1 / 2 / 3 filled for Low / Medium / High). Inline SVG only. window.EffortModel, also
// required by src/core/chips.js so scripts/check.mjs runs selfTest().
(() => {
  const MODELS = ['haiku', 'sonnet', 'opus', 'fable'];
  const EFFORTS = { low: 1, medium: 2, high: 3 };
  const SHAPES = {
    // V1.2.13: models as written works, bigger model = bigger work (all one line style).
    haiku: { d: 'M5 5H11M3.5 8H12.5M6 11H10', line: true }, // tiny three-line poem
    sonnet: { d: 'M3.5 1.5H12.5V14.5H3.5ZM6 5H10M6 7.5H10M6 10H8.5', line: true }, // single page, a few lines
    opus: { d: 'M5 1.5H14V11.5M2 4H11V14.5H2ZM4.5 7.5H8.5M4.5 10H8.5', line: true }, // stack of pages
    fable: { d: 'M1.5 3C4.5 2 7 2.5 8 4C9 2.5 11.5 2 14.5 3V13C11.5 12 9 12.5 8 14C7 12.5 4.5 12 1.5 13ZM8 4V14M3.5 5.5L6 5.8M3.5 8L6 8.3M10 5.8L12.5 5.5M10 8.3L12.5 8', line: true }, // open storybook
    dot: { d: 'M8 5A3 3 0 1 1 8 11A3 3 0 1 1 8 5Z', line: false },
  };
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.append(e); return e; };
  const modelKind = (m) => { const k = String(m || '').trim().toLowerCase(); return MODELS.includes(k) ? k : 'dot'; };
  const effortLevel = (e) => EFFORTS[String(e || '').trim().toLowerCase()] || 0;

  function modelIcon(model, color) {
    const kind = modelKind(model), sh = SHAPES[kind], col = color || '#6F9BD1';
    const s = svg('svg', { viewBox: '0 0 16 16', width: 16, height: 16, class: 'mIcon', 'aria-hidden': 'true' });
    const p = svg('path', { d: sh.d }, s);
    if (sh.line) { p.setAttribute('fill', 'none'); p.setAttribute('stroke', col); p.setAttribute('stroke-width', '1.4'); p.setAttribute('stroke-linejoin', 'round'); }
    else p.setAttribute('fill', col);
    return s;
  }
  function effortIcon(effort, color) {
    const n = effortLevel(effort), col = color || '#6F9BD1';
    const s = svg('svg', { viewBox: '0 0 16 16', width: 16, height: 16, class: 'eIcon', 'aria-hidden': 'true' });
    for (let i = 0; i < 3; i++) svg('circle', { cx: 3 + i * 5, cy: 8, r: 2, fill: i < n ? col : 'none', stroke: i < n ? col : '#3A3D42', 'stroke-width': '1.2' }, s);
    return s;
  }
  function selfTest() {
    const f = [];
    for (const k of MODELS.concat('dot')) if (!SHAPES[k] || !SHAPES[k].d) f.push('no model icon for ' + k);
    const seen = new Set(MODELS.map((k) => SHAPES[k].d));
    if (seen.size !== MODELS.length) f.push('model icons are not all distinct');
    for (const k of Object.keys(EFFORTS)) if (!(EFFORTS[k] >= 1 && EFFORTS[k] <= 3)) f.push('no effort icon for ' + k);
    if (modelKind('Fable') !== 'fable') f.push('fable kind');
    if (effortLevel('HIGH') !== 3 || effortLevel('x') !== 0) f.push('effort level');
    return f;
  }
  const T = { MODELS, modelKind, effortLevel, modelIcon, effortIcon, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.EffortModel = T;
})();
