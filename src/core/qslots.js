'use strict';
// V1.5.136-1: one run slot per task queue (general / debug / vault). Each has its own job key, lock, Stop file and live log
// (all named from the key's slug, as run-task.mjs does). Works in Node (selfTest) and the renderer (window.QSlots).
(() => {
  const KEYS = { general: 'General tasks', debug: 'General tasks debug', vault: 'General tasks vault' };
  const ROLE_QUEUE = { Debugger: 'debug', 'Vault Librarian': 'vault' };
  const keyOf = (queue) => KEYS[queue] || KEYS.general;
  const queueOf = (name) => Object.keys(KEYS).find((q) => KEYS[q] === name) || '';
  const isSlotKey = (name) => !!queueOf(name);
  const isTaskKey = (name) => isSlotKey(name) || /^General tasks lane[1-9]$/.test(String(name));
  // The key of a run-bar task card (by its role; '' = the General tasks card).
  const keyOfRole = (role) => keyOf(ROLE_QUEUE[role]);
  // The queue a run takes tasks from. Assistant lanes go by role only ('').
  const queueFor = (o) => o.queue || (o.project !== KEYS.general && queueOf(o.project)) || (o.lane ? '' : !o.role ? 'general' : o.role === 'Debugger' ? 'debug' : '');

  function selfTest() {
    const f = [];
    if (keyOfRole('') !== KEYS.general || keyOfRole('Debugger') !== KEYS.debug || keyOfRole('Vault Librarian') !== KEYS.vault) f.push('keyOfRole');
    if (queueOf(KEYS.debug) !== 'debug' || queueOf('General tasks lane2') !== '' || !isTaskKey('General tasks lane2') || isSlotKey('General tasks lane2')) f.push('queueOf');
    if (queueFor({ project: KEYS.general }) !== 'general' || queueFor({ project: KEYS.general, role: 'Debugger' }) !== 'debug' || queueFor({ project: KEYS.vault }) !== 'vault' || queueFor({ project: KEYS.general, role: 'Debugger', lane: 1 }) !== '') f.push('queueFor');
    // run-task.mjs must name a slot per queue and claim the task it takes.
    if (typeof require === 'function') {
      const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', '..', 'Claude', 'Automation', 'run-task.mjs'), 'utf8');
      if (!src.includes('${BASE_SLUG}_${QUEUE}') || !src.includes('claimFile(t.line)')) f.push('run-task.mjs lacks a per-queue slot or task claim');
    }
    return f;
  }

  const Q = { KEYS, keyOf, keyOfRole, queueOf, queueFor, isSlotKey, isTaskKey, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = Q;
  else window.QSlots = Q;
})();
