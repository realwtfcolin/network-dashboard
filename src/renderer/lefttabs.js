'use strict';
// V1.2.53: left sidebar tabs: Tasks (General card), Projects (project cards), Subagents (agentsui.js pane).
// Pure show/hide through data-ltab on #left (see style.css); the last tab is remembered.
(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = 'leftTab', TABS = ['tasks', 'projects', 'agents'];
  const left = $('left');
  if (!left) return;
  function show(name) {
    if (!TABS.includes(name)) name = 'tasks';
    left.dataset.ltab = name;
    for (const b of document.querySelectorAll('#ltabs .tab')) b.classList.toggle('on', b.dataset.t === name);
    const ag = name === 'agents';
    $('paneAgents').hidden = !ag;
    if (window.AgentsUI) AgentsUI.shown(ag);
    try { localStorage.setItem(KEY, name); } catch (e) { /* ignore */ }
  }
  for (const b of document.querySelectorAll('#ltabs .tab')) b.addEventListener('click', () => show(b.dataset.t));
  let last = 'tasks';
  try { last = localStorage.getItem(KEY) || 'tasks'; } catch (e) { /* ignore */ }
  show(last);
})();
