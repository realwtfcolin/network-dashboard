'use strict';
// Draggable dividers between side-by-side console panes (R5z29). Core maths: ../core/splitdrag.js
(() => {
  const C = window.SplitDragCore, KEY = 'consoleSplitFr';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const save = (k, fr) => { try { const o = load(); o[k] = fr; localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } };
  const reset = (k) => { try { const o = load(); delete o[k]; localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } };

  function setWidths(panes, fr) { panes.forEach((p, i) => { p.style.flex = `${fr[i]} 1 0`; }); }

  // Call after the panes were (re)built inside `el`. Adds one divider between each pair; none for a single pane.
  function apply(el) {
    const panes = [...el.querySelectorAll(':scope > .cpane')];
    if (panes.length < 2) return;
    const key = panes.map((p) => p.dataset.box).join('|');
    const total = el.clientWidth || 1;
    const saved = load()[key];
    const w = C.toWidths(total, saved, panes.length);
    let fr = w.map((x) => x / total);
    setWidths(panes, fr);
    for (let i = panes.length - 1; i > 0; i--) {
      const d = document.createElement('div');
      d.className = 'cdivider'; d.tabIndex = 0; d.setAttribute('role', 'separator'); d.setAttribute('aria-orientation', 'vertical');
      d.title = 'Drag to resize. Double-click to make the panes equal.';
      panes[i].before(d);
      const left = panes[i - 1], right = panes[i];
      d.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); d.setPointerCapture(ev.pointerId);
        document.body.style.userSelect = 'none';
        const x0 = ev.clientX, a0 = left.getBoundingClientRect().width, b0 = right.getBoundingClientRect().width;
        const move = (e) => {
          const [a, b] = C.clampPair(a0, b0, e.clientX - x0);
          const all = panes.map((p) => p.getBoundingClientRect().width);
          all[i - 1] = a; all[i] = b;
          const s = all.reduce((p, c) => p + c, 0);
          fr = all.map((x) => x / s);
          setWidths(panes, fr);
        };
        const up = () => {
          d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up);
          document.body.style.userSelect = '';
          save(key, fr);
        };
        d.addEventListener('pointermove', move); d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
      });
      d.addEventListener('dblclick', () => { reset(key); fr = panes.map(() => 1 / panes.length); setWidths(panes, fr); });
    }
  }
  window.SplitDrag = { apply };
})();
