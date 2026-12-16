'use strict';
// Second number on "Pending changes": unfinished items in the CURRENT ROUND's section of TWEAKS.md. Pure.
// Loaded by the renderer as window.Queued (after checklist.js) and by Node.
(() => {
  const CL = typeof module !== 'undefined' && module.exports ? require('./checklist') : window.Checklist;

  function queuedCount(tweaksText, round) {
    const items = CL.parseItems(tweaksText, round);
    if (!items.length) return 0;
    const t = String(tweaksText || '');
    const m = t.search(/^##\s+Done\b/m);
    const done = m < 0 ? '' : t.slice(m).toLowerCase();
    return items.filter((it) => !(it.id ? done.includes(it.id.toLowerCase()) : !!it.key && done.includes(it.key))).length;
  }

  // "5 (3)" from a project object.
  const pendingText = (p) => `${(p && p.inboxNew) || 0} (${(p && p.queuedNew) || 0})`;

  function selfTest() {
    const f = [];
    const base = '**CURRENT ROUND: R9**\n\n## R9: x\n- **R9-1. A.**\n**R9-1. A.**\n**R9-2. B.**\n**R9-3. C.**\n\n## Done\n';
    if (queuedCount(base, 'R9') !== 3) f.push('3 open items');
    if (queuedCount(base + '- R9-1 done\n', 'R9') !== 2) f.push('one done');
    if (queuedCount(base, 'none') !== 0) f.push('none');
    if (queuedCount(base, 'R8') !== 0) f.push('missing section');
    if (queuedCount('', '') !== 0) f.push('empty');
    if (pendingText({ inboxNew: 5, queuedNew: 3 }) !== '5 (3)') f.push('format');
    return f;
  }

  const Q = { queuedCount, pendingText, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = Q;
  else window.Queued = Q;
})();
