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

  // Two labelled chips: Pending notes (Inbox New) and Waiting on you (items needing Colin's OK; `waiting` is passed in).
  const pendingChips = (p, waiting) => [
    { text: 'Pending notes: ' + ((p && p.inboxNew) || 0), title: 'New notes waiting in the pending changes note' },
    { text: 'Waiting on you: ' + (waiting || 0), title: 'Items that need your OK before they go ahead' },
  ];
  // "Pending notes: 5 · Waiting on you: 3" for tooltips and the pop-up.
  const pendingText = (p, waiting) => pendingChips(p, waiting).map((c) => c.text).join(' · ');

  function selfTest() {
    const f = [];
    const base = '**CURRENT ROUND: R9**\n\n## R9: x\n- **R9-1. A.**\n**R9-1. A.**\n**R9-2. B.**\n**R9-3. C.**\n\n## Done\n';
    if (queuedCount(base, 'R9') !== 3) f.push('3 open items');
    if (queuedCount(base + '- R9-1 done\n', 'R9') !== 2) f.push('one done');
    if (queuedCount(base, 'none') !== 0) f.push('none');
    if (queuedCount(base, 'R8') !== 0) f.push('missing section');
    if (queuedCount('', '') !== 0) f.push('empty');
    if (pendingText({ inboxNew: 5 }, 3) !== 'Pending notes: 5 · Waiting on you: 3') f.push('format');
    if (pendingText(null) !== 'Pending notes: 0 · Waiting on you: 0' || /\(/.test(pendingText({ inboxNew: 1 }, 1))) f.push('format empty');
    return f;
  }

  const Q = { queuedCount, pendingChips, pendingText, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = Q;
  else window.Queued = Q;
})();
