// R6a: original role badges for the graph (Art Brief). Classic script: window.Avatars in the
// renderer, module.exports in Node (selfTest is run by scripts/check.mjs). All shapes are
// constant data turned into SVG with createElementNS; no innerHTML, no external files.
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const C = {
    disc: '#18191C', discLight: '#1F2125', line: '#E4E6E9', gold: '#F5C542', goldLight: '#FFE08A',
    teal: '#29B6F6', green: '#4CAF50', pink: '#FF6FA8', neutral: '#9BA1AA',
  };
  const S = (w) => ({ fill: 'none', stroke: C.line, 'stroke-width': w || 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  const F = (fill, stroke) => ({ fill, stroke: stroke || C.line, 'stroke-width': 2, 'stroke-linejoin': 'round' });

  // Each avatar: ring tint (purple family, distinct per role) and its shapes [tag, attrs, children?].
  const ART = {
    'project-manager': { tint: '#8B5CF6', shapes: (t) => [
      ['rect', { x: 19, y: 16, width: 26, height: 33, rx: 4, ...F(t) }],
      ['rect', { x: 26, y: 12, width: 12, height: 7, rx: 2, ...F(C.discLight) }],
      ['path', { d: 'M25 33l5 5 9-10', ...S(3) }],
    ] },
    builder: { tint: '#9C8AC8', shapes: (t) => [
      ['g', { transform: 'rotate(-45 32 32)' }, [
        ['rect', { x: 29.5, y: 27, width: 5, height: 22, rx: 2.5, ...F(t) }],
        ['path', { d: 'M25 20a7 7 0 0 0 14 0l-3-5v5h-8v-5z', ...F(t) }],
      ]],
      ['g', { transform: 'rotate(45 32 32)' }, [
        ['rect', { x: 29.5, y: 24, width: 5, height: 25, rx: 2.5, ...F(C.discLight) }],
        ['rect', { x: 21, y: 15, width: 22, height: 9, rx: 2.5, ...F(C.gold, C.goldLight) }],
      ]],
    ] },
    'qa-reviewer': { tint: '#7C6FE0', shapes: (t) => [
      ['path', { d: 'M37 37l9 9', ...S(5) }],
      ['circle', { cx: 28, cy: 28, r: 12, ...F(t) }],
      ['path', { d: 'M22 28l4 4 8-8', ...S(3) }],
    ] },
    'spec-writer': { tint: '#A78BFA', shapes: (t) => [
      ['rect', { x: 14, y: 20, width: 26, height: 30, rx: 3, ...F(t) }],
      ['path', { d: 'M19 28h13M19 34h13M19 40h8', ...S(2) }],
      ['path', { d: 'M50 11c-11 2-17 10-19 23l3 1c4-9 9-15 16-24z', ...F(C.goldLight, C.gold) }],
      ['path', { d: 'M32 35l-3 7', ...S(2) }],
    ] },
    researcher: { tint: '#6D5BD0', shapes: (t) => [
      ['path', { d: 'M31 38L22 52M31 38L40 52M31 38v14', ...S(2.5) }],
      ['g', { transform: 'rotate(-25 32 30)' }, [
        ['rect', { x: 12, y: 25, width: 30, height: 10, rx: 3, ...F(t) }],
        ['rect', { x: 41, y: 22, width: 9, height: 16, rx: 2.5, ...F(C.discLight) }],
        ['circle', { cx: 46, cy: 30, r: 3, fill: C.gold }],
      ]],
    ] },
    'art-director': { tint: '#C084FC', shapes: (t) => [
      ['path', { d: 'M31 13c-10 0-19 8-19 19 0 9 7 16 15 16 3 0 4-2 4-4s-2-3-2-5 2-3 4-3h5c6 0 10-4 10-9 0-8-8-14-17-14z', ...F(t) }],
      ['circle', { cx: 22, cy: 30, r: 3, fill: C.gold }],
      ['circle', { cx: 27, cy: 21, r: 3, fill: C.pink }],
      ['circle', { cx: 37, cy: 20, r: 3, fill: C.teal }],
      ['circle', { cx: 25, cy: 39, r: 3, fill: C.green }],
      ['path', { d: 'M54 30L41 45', ...S(3) }],
      ['path', { d: 'M41 45l-4 6 6-3z', ...F(C.gold, C.goldLight) }],
    ] },
    'vault-librarian': { tint: '#B388FF', shapes: (t) => [
      ['rect', { x: 12, y: 41, width: 30, height: 8, rx: 2, ...F(t) }],
      ['rect', { x: 15, y: 32, width: 28, height: 8, rx: 2, ...F(C.discLight) }],
      ['rect', { x: 13, y: 23, width: 26, height: 8, rx: 2, ...F(t) }],
      ['circle', { cx: 48, cy: 19, r: 5, fill: 'none', stroke: C.gold, 'stroke-width': 3 }],
      ['path', { d: 'M48 24v20M48 37h4M48 42h3', fill: 'none', stroke: C.gold, 'stroke-width': 3, 'stroke-linecap': 'round' }],
    ] },
    'production-director': { tint: '#9F7AEA', shapes: (t) => [
      ['path', { d: 'M24 34l-7 8 8 1zM40 34l7 8-8 1z', ...F(C.discLight) }],
      ['path', { d: 'M28 45l4 9 4-9z', ...F(C.gold, C.goldLight) }],
      ['path', { d: 'M32 9c7 6 10 14 10 24l-4 11H26l-4-11c0-10 3-18 10-24z', ...F(t) }],
      ['circle', { cx: 32, cy: 26, r: 4.5, ...F(C.disc) }],
    ] },
    // V1.2.59: Debugger (Fix a Report): a beetle body with legs and a small gold check.
    debugger: { tint: '#8E7CF0', shapes: (t) => [
      ['path', { d: 'M20 28l-6-4M20 36h-7M21 44l-6 4M44 28l6-4M44 36h7M43 44l6 4M27 19l-3-5M37 19l3-5', ...S(2.5) }],
      ['ellipse', { cx: 32, cy: 37, rx: 12, ry: 15, ...F(t) }],
      ['circle', { cx: 32, cy: 21, r: 6, ...F(C.discLight) }],
      ['path', { d: 'M32 24v27', ...S(2) }],
      ['path', { d: 'M38 38l3 3 6-7', fill: 'none', stroke: C.gold, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
    ] },
    colin: { tint: C.gold, shapes: () => [
      ['circle', { cx: 32, cy: 22, r: 9, ...F(C.gold, C.goldLight) }],
      ['path', { d: 'M14 51c0-11 8-18 18-18s18 7 18 18z', ...F(C.gold, C.goldLight) }],
    ] },
    assistant: { tint: '#B388FF', shapes: (t) => [
      ['rect', { x: 15, y: 20, width: 34, height: 26, rx: 9, ...F(t) }],
      ['circle', { cx: 25, cy: 33, r: 3.5, fill: C.disc }],
      ['circle', { cx: 39, cy: 33, r: 3.5, fill: C.disc }],
      ['path', { d: 'M32 20v-7', ...S(2.5) }],
      ['circle', { cx: 32, cy: 11, r: 3, ...F(C.gold, C.goldLight) }],
    ] },
    hub: { tint: C.gold, shapes: () => [
      ['ellipse', { cx: 32, cy: 32, rx: 22, ry: 8, transform: 'rotate(-25 32 32)', fill: 'none', stroke: C.goldLight, 'stroke-width': 2 }],
      ['circle', { cx: 32, cy: 32, r: 10, ...F(C.gold, C.goldLight) }],
      ['circle', { cx: 29, cy: 29, r: 3, fill: C.goldLight }],
      ['circle', { cx: 51, cy: 24, r: 2.5, fill: C.goldLight }],
    ] },
    'general-tasks': { tint: C.teal, shapes: () => [
      ['rect', { x: 15, y: 13, width: 34, height: 39, rx: 4, ...F('#0E4E6E', C.teal) }],
      ['path', { d: 'M20 23l3 3 5-5M20 33l3 3 5-5', ...S(2.5) }],
      ['rect', { x: 20, y: 41, width: 7, height: 6, rx: 1.5, fill: 'none', stroke: C.line, 'stroke-width': 2 }],
      ['path', { d: 'M32 24h12M32 34h12M32 44h9', ...S(2.5) }],
    ] },
    project: { tint: '#9C8AC8', shapes: (t) => [
      ['rect', { x: 13, y: 16, width: 38, height: 32, rx: 4, ...F(t) }],
      ['path', { d: 'M13 24h38', ...S(2) }],
      ['circle', { cx: 18, cy: 20, r: 1.5, fill: C.line }],
      ['circle', { cx: 23, cy: 20, r: 1.5, fill: C.line }],
      ['path', { d: 'M20 32h16M20 38h24M20 43h10', ...S(2) }],
    ] },
  };
  const UNKNOWN = { tint: C.neutral, shapes: () => [
    ['circle', { cx: 32, cy: 32, r: 14, fill: '#2A2448', stroke: C.neutral, 'stroke-width': 2 }],
    ['path', { d: 'M27 28a5 5 0 1 1 7 4.5c-1.5.8-2 1.8-2 3.5', ...S(2.5) }],
    ['circle', { cx: 32, cy: 41, r: 1.8, fill: C.line }],
  ] };

  const norm = (id) => String(id == null ? '' : id).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const SAFE_COLOR = /^#[0-9a-fA-F]{3,8}$/;

  // Data form of one badge: { viewBox, known, shapes }. opts: { running, color } (color = project color).
  function spec(roleId, opts) {
    const o = opts || {};
    const key = norm(roleId);
    const art = ART[key];
    const a = art || UNKNOWN;
    const tint = key === 'project' && SAFE_COLOR.test(o.color || '') ? o.color : a.tint;
    const ring = o.running ? C.gold : tint;
    const shapes = [
      ['circle', { cx: 32, cy: 32, r: 29, fill: C.disc, stroke: ring, 'stroke-width': o.running ? 3.5 : 2.5 }],
      ['circle', { cx: 32, cy: 32, r: 25, fill: 'none', stroke: tint, 'stroke-opacity': 0.25, 'stroke-width': 1 }],
      ...a.shapes(tint),
    ];
    return { viewBox: '0 0 64 64', known: !!art, shapes };
  }

  function make(doc, [tag, attrs, kids]) {
    const el = doc.createElementNS(NS, tag);
    for (const k of Object.keys(attrs)) el.setAttribute(k, String(attrs[k]));
    if (kids) for (const k of kids) el.appendChild(make(doc, k));
    return el;
  }

  // get(roleId, size, opts) -> <svg> element. Accepts an id or a title ("Project Manager").
  function get(roleId, size, opts, doc) {
    const d = doc || root.document;
    const s = spec(roleId, opts);
    const px = Math.max(8, Math.min(512, Number(size) || 48));
    const svg = make(d, ['svg', { viewBox: s.viewBox, width: px, height: px, role: 'img', class: 'avatar' }, s.shapes]);
    svg.setAttribute('data-avatar', s.known ? norm(roleId) : 'unknown');
    return svg;
  }

  const ids = () => Object.keys(ART);

  function selfTest() {
    const fails = [];
    const mk = (tag) => ({ tag, attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.kids.push(c); return c; } });
    const doc = { createElementNS: (ns, tag) => (ns === NS ? mk(tag) : null) };
    const roles = ['Project Manager', 'Builder', 'QA Reviewer', 'Spec Writer', 'Researcher', 'Art Director', 'Vault Librarian', 'Production Director'];
    for (const id of [...roles, ...ids()]) {
      const svg = get(id, 48, null, doc);
      if (!svg || svg.tag !== 'svg') fails.push(`${id}: no svg`);
      else if (svg.attrs.viewBox !== '0 0 64 64') fails.push(`${id}: viewBox ${svg.attrs.viewBox}`);
      else if (svg.attrs['data-avatar'] === 'unknown') fails.push(`${id}: fell back to unknown`);
      else if (svg.kids.length < 3) fails.push(`${id}: too few shapes`);
    }
    const u = get('Mystery Role', 24, null, doc);
    if (!u || u.attrs.viewBox !== '0 0 64 64' || u.attrs['data-avatar'] !== 'unknown') fails.push('unknown id does not fall back');
    if (get(null, 24, null, doc).attrs['data-avatar'] !== 'unknown') fails.push('null id does not fall back');
    if (spec('builder', { running: true }).shapes[0][1].stroke !== C.gold) fails.push('running ring is not gold');
    if (spec('project', { color: '#FF6FA8' }).shapes[0][1].stroke !== '#FF6FA8') fails.push('project color not used');
    if (spec('project', { color: 'red;x' }).shapes[0][1].stroke === 'red;x') fails.push('unsafe project color accepted');
    return fails;
  }

  const api = { get, ids, spec, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Avatars = api;
})(typeof window !== 'undefined' ? window : globalThis);
