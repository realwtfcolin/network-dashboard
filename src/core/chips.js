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

  function modelIcon(model, color) {
    const kind = modelKind(model), s = svg('svg', { viewBox: '0 0 16 16', width: 16, height: 16, class: 'mIcon', 'aria-hidden': 'true' });
    const p = svg('path', { d: SHAPES[kind] }, s);
    if (kind === 'haiku' || kind === 'opus') { p.setAttribute('fill', 'none'); p.setAttribute('stroke', color || '#7DF9C8'); p.setAttribute('stroke-width', '1.4'); p.setAttribute('stroke-linejoin', 'round'); }
    else p.setAttribute('fill', color || '#7DF9C8');
    return s;
  }
  // R5z44: Low star (five points), Medium lightning bolt, High plain diamond. Auto returns null (own icon).
  const LEVEL_SHAPES = {
    low: { d: 'M8 1.2L9.9 5.9L14.9 6.2L11 9.4L12.3 14.3L8 11.6L3.7 14.3L5 9.4L1.1 6.2L6.1 5.9Z', color: '#7DF9C8', label: 'Low' },
    medium: { d: 'M9.5 1L3 9H7.5L6.5 15L13 7H8.5Z', color: '#F5C542', label: 'Medium' },
    high: { d: 'M8 1L14 8L8 15L2 8Z', color: '#FF6B9A', label: 'High' },
  };
  const levelKey = (l) => { const k = String(l || '').trim().toLowerCase(); return LEVEL_SHAPES[k] ? k : null; };
  function levelIcon(level, opts) {
    const k = levelKey(level); if (!k) return null;
    const L = LEVEL_SHAPES[k], s = svg('svg', { viewBox: '0 0 16 16', width: 16, height: 16, class: 'lIcon', 'aria-hidden': 'false', role: 'img' });
    svg('title', {}, s).textContent = L.label;
    svg('path', { d: L.d, fill: opts && opts.dim ? '#6b6585' : L.color, stroke: opts && opts.dim ? '#6b6585' : L.color, 'stroke-width': '1.4', 'stroke-linejoin': 'round' }, s);
    return s;
  }
  function effortBars(effort, color) {
    const n = effortLevel(effort), s = svg('svg', { viewBox: '0 0 14 14', width: 14, height: 14, class: 'eBars', 'aria-hidden': 'true' });
    for (let i = 1; i <= 3; i++) svg('rect', { x: (i - 1) * 5, y: 14 - 4 * i - 1, width: 3, height: 4 * i + 1, rx: 1, fill: i <= n ? (color || '#7DF9C8') : '#4a4468' }, s);
    return s;
  }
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
    const ds = ['low', 'medium', 'high'].map((k) => LEVEL_SHAPES[k].d);
    if (new Set(ds).size !== 3) f.push('level shapes not distinct');
    if (ds.some((d) => Object.values(SHAPES).includes(d))) f.push('level shape equals a model shape');
    eq(levelKey('HIGH'), 'high', 'level case'); eq(levelKey('auto'), null, 'auto level'); eq(levelKey('x'), null, 'unknown level'); eq(levelKey(), null, 'missing level');
    return f;
  }

  const T = { modelKind, effortLevel, modelIcon, levelIcon, effortBars, chip, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Chips = T;
})();
