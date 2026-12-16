// R6a preview page script: draws every avatar, the palette swatches and a scroll sample.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const label = (text) => { const s = document.createElement('span'); s.className = 'lbl'; s.textContent = text; return s; };
  const projectColor = { project: '#FF6FA8' };

  function fillGrid(grid) {
    for (const id of window.Avatars.ids()) {
      grid.appendChild(label(id));
      for (const size of [24, 48, 96]) grid.appendChild(window.Avatars.get(id, size, { color: projectColor[id] }));
      const run = window.Avatars.get(id, 48, { running: true, color: projectColor[id] });
      run.classList.add('running');
      run.setAttribute('aria-label', id + ' running');
      grid.appendChild(run);
    }
    grid.appendChild(label('unknown id'));
    for (const size of [24, 48, 96]) grid.appendChild(window.Avatars.get('not-a-role', size));
    grid.appendChild(document.createElement('span'));
  }

  const TOKENS = ['--bg', '--panel', '--raised', '--border', '--purple', '--purple-bright', '--lesson', '--gold', '--gold-light',
    '--running', '--cost', '--revenue', '--warning', '--tasks', '--proj-clip-n-farm', '--proj-network-dashboard', '--text', '--muted'];

  function fillSwatches() {
    const box = $('swatches');
    box.textContent = '';
    const cs = getComputedStyle(document.documentElement);
    for (const t of TOKENS) {
      const sw = document.createElement('div');
      sw.className = 'sw';
      const chip = document.createElement('div');
      chip.className = 'chip';
      chip.style.background = 'var(' + t + ')';
      sw.appendChild(chip);
      sw.appendChild(label(t + '  ' + cs.getPropertyValue(t).trim()));
      box.appendChild(sw);
    }
  }

  function fillScroll() {
    const box = $('scrollSample');
    for (let i = 1; i <= 30; i++) {
      const d = document.createElement('div');
      d.textContent = 'Line ' + i + ': drag the thumb, it turns gold while dragging. This line is long so the box scrolls sideways too.';
      box.appendChild(d);
    }
  }

  fillGrid($('gridDark'));
  fillGrid($('gridLight'));
  fillSwatches();
  fillScroll();
  $('themeBtn').addEventListener('click', () => {
    const root = document.documentElement;
    const light = root.dataset.theme === 'light' || (!root.dataset.theme && matchMedia('(prefers-color-scheme: light)').matches);
    root.dataset.theme = light ? 'dark' : 'light';
    fillSwatches();
  });
})();
