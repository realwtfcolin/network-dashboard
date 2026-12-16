'use strict';
// Drag handles for the left panel, right panel and console height. Sizes saved via settings:layout.
const Resize = (() => {
  const $ = (id) => document.getElementById(id);
  const L = window.Layout;
  const size = { leftW: L.LEFT.def, rightW: L.RIGHT.def, splitW: L.SPLIT.def, consoleH: L.CONSOLE.def };
  const defs = { leftW: L.LEFT.def, rightW: L.RIGHT.def, splitW: L.SPLIT.def, consoleH: L.CONSOLE.def };
  let saveT = null;

  function apply() {
    const W = window.innerWidth, H = window.innerHeight;
    size.leftW = L.clampLeft(size.leftW, W, size.rightW);
    size.rightW = L.clampRight(size.rightW, W, size.leftW);
    size.splitW = L.clampSplit(size.rightW, size.splitW);
    $('right').style.setProperty('--splitW', size.splitW + 'px');
    size.consoleH = L.clampConsole(size.consoleH, H);
    document.body.style.gridTemplateColumns = `${size.leftW}px 1fr ${size.rightW}px`;
    $('consoleBody').style.height = size.consoleH + 'px';
    place();
  }
  function place() {
    const W = window.innerWidth, c = $('console').getBoundingClientRect();
    $('hLeft').style.left = (size.leftW - 3) + 'px';
    $('hRight').style.left = (W - size.rightW - 3) + 'px';
    const hs = $('hSplit');
    hs.hidden = W < L.STACK_W;
    hs.style.left = (W - size.rightW + size.splitW - 3) + 'px';
    // R5z45: wide window = console sits in the right column only; narrow = old full-width bottom console.
    const wide = W >= L.STACK_W;
    const toConsole = (window.innerHeight - c.top) + 'px';
    $('hLeft').style.bottom = wide ? '0px' : toConsole;
    $('hRight').style.bottom = hs.style.bottom = toConsole;
    const hc = $('hConsole');
    hc.hidden = $('console').classList.contains('collapsed');
    hc.style.top = (c.top - 3) + 'px';
    hc.style.left = wide ? size.leftW + 'px' : '';
    hc.style.right = wide ? '0px' : '';
  }
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(() => window.api.saveLayout({ ...size }), 300);
  }
  function changed() { apply(); if (window.Graph) Graph.keepVisible(); }

  function wire(id, key, dir) {
    const h = $(id);
    let start = null;
    const pos = key === 'leftW' || key === 'splitW';
    const set = (v) => { size[key] = v; changed(); };
    h.addEventListener('pointerdown', (e) => {
      h.setPointerCapture(e.pointerId);
      start = { p: dir === 'y' ? e.clientY : e.clientX, v: size[key] };
      document.body.classList.add('resizing'); h.classList.add('drag');
      e.preventDefault();
    });
    h.addEventListener('pointermove', (e) => {
      if (!start) return;
      const d = (dir === 'y' ? e.clientY : e.clientX) - start.p;
      set(start.v + (pos ? d : -d));
    });
    const end = () => { if (!start) return; start = null; document.body.classList.remove('resizing'); h.classList.remove('drag'); save(); };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
    h.addEventListener('dblclick', () => { set(defs[key]); save(); });
    h.addEventListener('keydown', (e) => {
      const k = e.key; let d = 0;
      if (dir === 'x') d = k === 'ArrowRight' ? L.STEP : k === 'ArrowLeft' ? -L.STEP : 0;
      else d = k === 'ArrowDown' ? L.STEP : k === 'ArrowUp' ? -L.STEP : 0;
      if (!d) return;
      e.preventDefault();
      set(size[key] + (pos ? d : -d)); save();
    });
  }

  function init(saved) {
    Object.assign(size, L.cleanSaved(saved));
    wire('hLeft', 'leftW', 'x');
    wire('hRight', 'rightW', 'x');
    wire('hSplit', 'splitW', 'x');
    wire('hConsole', 'consoleH', 'y');
    window.addEventListener('resize', changed);
    new MutationObserver(place).observe($('console'), { attributes: true, attributeFilter: ['class'] });
    apply();
  }
  function reset() {
    Object.assign(size, defs);
    changed(); save();
  }
  return { init, reset };
})();
