'use strict';
// R5z50: the little orange runner that travels along live lines (our own design: a tiny pixel critter, two legs and an antenna).
// TO SWAP THE ART: change only the body of runnerArt(color) below; it must return an SVG <g> centered on (0,0),
// facing right (+x), about `size` px long. Everything else (speed, spacing, rotation) is done by graph.js.
window.RunnerArt = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const size = 14;
  const BODY = '#ff8a1f', DARK = '#c2570a';
  const mk = (name, attrs, parent) => {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  // `color` is the project color, used only for the soft glow (two stacked translucent circles: no filter, cheap per frame).
  function runnerArt(color) {
    const g = mk('g', { class: 'runner' });
    mk('circle', { r: 13, fill: color, opacity: 0.16 }, g);
    mk('circle', { r: 9, fill: color, opacity: 0.28 }, g);
    mk('path', { d: 'M-3 3L-5 7M2 3L4 7', stroke: DARK, 'stroke-width': 2, 'stroke-linecap': 'round', fill: 'none' }, g); // legs
    mk('path', { d: 'M4 -3L6 -7', stroke: DARK, 'stroke-width': 1.5, 'stroke-linecap': 'round', fill: 'none' }, g); // antenna
    mk('rect', { x: -6, y: -4, width: 12, height: 8, rx: 3, fill: BODY }, g); // body
    mk('rect', { x: 2, y: -3, width: 5, height: 6, rx: 2, fill: BODY }, g); // head
    mk('rect', { x: 4.5, y: -1.8, width: 1.6, height: 1.6, fill: '#3a1a00' }, g); // eye
    return g;
  }
  function selfTest() {
    const g = runnerArt('#ff4fa3');
    if (!g || g.tagName !== 'g' || g.childNodes.length < 5) throw new Error('RunnerArt: bad group');
    if (!(size >= 12 && size <= 16)) throw new Error('RunnerArt: size out of range');
    return true;
  }
  return { runnerArt, size, selfTest };
})();
