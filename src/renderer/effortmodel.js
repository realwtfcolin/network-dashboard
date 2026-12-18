'use strict';
// V1.2.10: one model icon per model (Haiku leaf, Sonnet spark, Opus gem, Fable book) and one effort icon
// (a row of three dots, 1 / 2 / 3 filled for Low / Medium / High). Inline SVG only. window.EffortModel, also
// required by src/core/chips.js so scripts/check.mjs runs selfTest().
(() => {
  const MODELS = ['haiku', 'sonnet', 'opus', 'fable'];
  const EFFORTS = { low: 1, medium: 2, high: 3 };
  const SHAPES = {
    haiku: { d: 'M3 13C3 7 7 3 13 3C13 9 9 13 3 13ZM3 13L9 7', line: true },
    sonnet: { d: 'M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4Z', line: false },
    opus: { d: 'M4 2H12L15 6L8 14L1 6ZM1 6H15M5.5 6L8 14L10.5 6', line: true },
    fable: { d: 'M2 3.5C5 2.5 7 3 8 4.5C9 3 11 2.5 14 3.5V13C11 12 9 12.5 8 14C7 12.5 5 12 2 13ZM8 4.5V14', line: true },
    dot: { d: 'M8 5A3 3 0 1 1 8 11A3 3 0 1 1 8 5Z', line: false },
  };
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.append(e); return e; };
  const modelKind = (m) => { const k = String(m || '').trim().toLowerCase(); return MODELS.includes(k) ? k : 'dot'; };
  const effortLevel = (e) => EFFORTS[String(e || '').trim().toLowerCase()] || 0;

  function modelIcon(model, color) {
    const kind = modelKind(model), sh = SHAPES[kind], col = color || '#7DF9C8';
    const s = svg('svg', { viewBox: '0 0 16 16', width: 16, height: 16, class: 'mIcon', 'aria-hidden': 'true' });
    const p = svg('path', { d: sh.d }, s);
    if (sh.line) { p.setAttribute('fill', 'none'); p.setAttribute('stroke', col); p.setAttribute('stroke-width', '1.4'); p.setAttribute('stroke-linejoin', 'round'); }
    else p.setAttribute('fill', col);
    return s;
  }
  function effortIcon(effort, color) {
    const n = effortLevel(effort), col = color || '#7DF9C8';
    const s = svg('svg', { viewBox: '0 0 16 16', width: 16, height: 16, class: 'eIcon', 'aria-hidden': 'true' });
    for (let i = 0; i < 3; i++) svg('circle', { cx: 3 + i * 5, cy: 8, r: 2, fill: i < n ? col : 'none', stroke: i < n ? col : '#4a4468', 'stroke-width': '1.2' }, s);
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
