'use strict';
// Compact model + effort chips (inline SVG, no image files). Loaded by the renderer as window.Chips and by
// scripts/check.mjs for the selfTest. Haiku = leaf, Sonnet = spark (four-point star), Opus = gem, unknown = dot.
(() => {
  const MODELS = ['haiku', 'sonnet', 'opus'];
  const BARS = { low: 1, medium: 2, high: 3 };
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const modelKind = (m) => { const k = String(m || '').trim().toLowerCase(); return MODELS.includes(k) ? k : 'dot'; };
  const effortLevel = (e) => BARS[String(e || '').trim().toLowerCase()] || 0;
  const SHAPES = {
    haiku: 'M3 13C3 7 7 3 13 3C13 9 9 13 3 13ZM3 13L9 7',
    sonnet: 'M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4Z',
    opus: 'M4 2H12L15 6L8 14L1 6ZM1 6H15M5.5 6L8 14L10.5 6',
    dot: 'M8 5A3 3 0 1 1 8 11A3 3 0 1 1 8 5Z',
  };
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.append(e); return e; };

  // V1.2.10: icons come from src/renderer/effortmodel.js (model icons + one effort-dots style); no bolts or bars.
  const EM = typeof module !== 'undefined' && module.exports ? require('../renderer/effortmodel.js') : window.EffortModel;
  const modelIcon = (model, color) => EM.modelIcon(model, color);
  const LEVEL_SHAPES = {
    low: { n: 1, color: '#7DF9C8', label: 'Low' },
    medium: { n: 2, color: '#F5C542', label: 'Medium' },
    high: { n: 3, color: '#FF6B9A', label: 'High' },
  };
  const levelKey = (l) => { const k = String(l || '').trim().toLowerCase(); return LEVEL_SHAPES[k] ? k : null; };
  // Same effort icon as the role tags. Auto returns null (own icon).
  function levelIcon(level, opts) {
    const k = levelKey(level); if (!k) return null;
    const s = EM.effortIcon(k, opts && opts.dim ? '#6b6585' : LEVEL_SHAPES[k].color);
    s.setAttribute('class', 'eIcon lIcon'); s.setAttribute('role', 'img'); s.setAttribute('aria-hidden', 'false');
    svg('title', {}, s).textContent = LEVEL_SHAPES[k].label;
    return s;
  }
  const effortBars = (effort, color) => EM.effortIcon(effort, color);
  // label: role name for the tooltip ("Builder: Sonnet, medium effort"); color: the project's accent color.
  function chip(label, model, effort, color, showName, active) {
    const c = document.createElement('span');
    c.className = 'agentChip' + (active ? ' active' : '');
    if (color) c.style.setProperty('--accent', color);
    if (showName && label) { const n = document.createElement('span'); n.className = 'chipName'; n.textContent = label; c.append(n); }
    c.title = `${label ? label + ': ' : ''}${cap(String(model || '').toLowerCase()) || 'default model'}, ${effort ? String(effort).toLowerCase() : 'default'} effort`;
    c.append(modelIcon(model, color), effortBars(effort, color));
    return c;
  }

  function selfTest() {
    const f = [];
    const eq = (a, b, why) => { if (a !== b) f.push(`${why}: ${a}`); };
    eq(modelKind('Haiku'), 'haiku', 'haiku'); eq(modelKind(' SONNET '), 'sonnet', 'sonnet'); eq(modelKind('opus'), 'opus', 'opus');
    eq(modelKind('gpt'), 'dot', 'unknown model'); eq(modelKind(''), 'dot', 'empty model'); eq(modelKind(undefined), 'dot', 'missing model');
    eq(effortLevel('low'), 1, 'low'); eq(effortLevel('Medium'), 2, 'medium'); eq(effortLevel('HIGH'), 3, 'high');
    eq(effortLevel('x'), 0, 'unknown effort'); eq(effortLevel(null), 0, 'missing effort');
    for (const k of ['haiku', 'sonnet', 'opus', 'dot']) if (!SHAPES[k]) f.push('no shape for ' + k);
    ['low', 'medium', 'high'].forEach((k, i) => eq(LEVEL_SHAPES[k].n, i + 1, 'effort level ' + k));
    f.push(...EM.selfTest());
    eq(levelKey('Medium'), 'medium', 'level case medium');
    eq(levelKey('HIGH'), 'high', 'level case'); eq(levelKey('auto'), null, 'auto level'); eq(levelKey('x'), null, 'unknown level'); eq(levelKey(), null, 'missing level');
    return f;
  }

  const T = { modelKind, effortLevel, modelIcon, levelIcon, effortBars, chip, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Chips = T;
})();
