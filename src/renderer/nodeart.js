'use strict';
// R6b: graph art. Role badges from art/avatars.js inside each node's ring, one shared soft-glow
// SVG filter (used only by live lines and running or selected nodes) and the faint gradient on each line.
// Layout, clicking and dragging stay in graph.js; the ring is still the node's .shape.
window.NodeArt = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (name, attrs, parent) => {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const has = () => !!window.Avatars;
  const isProject = (n) => n.type === 'project' && !(n.data && n.data.general);
  // Which avatar a graph node uses.
  const avatarId = (n) => (n.type === 'agent' ? n.id : n.type === 'colin' ? 'colin' : n.type === 'assistant' ? 'assistant' : n.type === 'project' && !isProject(n) ? 'general-tasks' : 'project');
  // Ring color: the role's own tint (purple family), the project's own color for projects.
  function ringColor(n) {
    if (isProject(n) || !has()) return n.color;
    const ring = window.Avatars.spec(avatarId(n)).shapes[1];
    return (ring && ring[1].stroke) || n.color;
  }

  // The one reusable glow filter. userSpaceOnUse so a straight (zero-height) line still renders.
  function defs(defsEl) {
    const f = mk('filter', { id: 'softGlow', filterUnits: 'userSpaceOnUse', x: -20000, y: -20000, width: 40000, height: 40000 }, defsEl);
    mk('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 3, result: 'blur' }, f);
    const m = mk('feMerge', {}, f);
    mk('feMergeNode', { in: 'blur' }, m);
    mk('feMergeNode', { in: 'SourceGraphic' }, m);
  }

  // Avatar inside the node group g, which already holds its .shape ring; the node radius is unchanged.
  function badge(g, n, r) {
    g.classList.add(isProject(n) ? 'proj' : 'badge');
    g.style.setProperty('--ring', ringColor(n));
    if (!has()) return;
    const size = Math.round(2 * (r - 3));
    const svg = window.Avatars.get(avatarId(n), size, n.type === 'project' ? { color: n.color } : null);
    svg.setAttribute('x', String(-size / 2));
    svg.setAttribute('y', String(-size / 2));
    svg.setAttribute('aria-hidden', 'true');
    g.appendChild(svg);
  }

  // Faint gradient along a line: dim at the start, full color at the arrow end.
  function gradient(defsEl, id, color) {
    const lg = mk('linearGradient', { id, gradientUnits: 'userSpaceOnUse' }, defsEl);
    mk('stop', { offset: 0, 'stop-color': color, 'stop-opacity': 0.45 }, lg);
    mk('stop', { offset: 1, 'stop-color': color, 'stop-opacity': 1 }, lg);
    return lg;
  }
  function placeGradient(lg, s, t) {
    if (!lg || !s || !t) return;
    lg.setAttribute('x1', s.x); lg.setAttribute('y1', s.y);
    lg.setAttribute('x2', t.x); lg.setAttribute('y2', t.y);
  }

  return { defs, badge, gradient, placeGradient, avatarId };
})();
