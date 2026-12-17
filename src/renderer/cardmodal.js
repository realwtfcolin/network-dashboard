'use strict';
// Centered pop-up with the full text of an Overview handoff card. Esc, X or a click outside closes it; focus returns to the card.
const CardModal = (() => {
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let back = null, from = null;

  function close() {
    if (!back) return;
    back.remove(); back = null;
    document.removeEventListener('keydown', onKey, true);
    if (from && from.focus) from.focus();
    from = null;
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }

  function open(x, colors, card) {
    close();
    from = card;
    const x2 = h('button', 'cmX', '✕'); x2.setAttribute('aria-label', 'Close'); x2.addEventListener('click', close);
    const box = h('div', 'cmBox', x2, window.Tags ? Tags.badge(colors.tag[x.tag] || colors.tag.other) : null,
      h('div', 'handRoute', `${x.from} → ${x.to}  ${x.date || ''}`), h('div', 'cmText', x.text));
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    back = h('div', 'cmBack', box);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    document.addEventListener('keydown', onKey, true);
    x2.focus();
  }
  // V1.0.17: same pop-up with caller-built content (run history). wide: bigger box for the full list.
  function openContent(nodes, opener, wide) {
    close();
    from = opener;
    const x2 = h('button', 'cmX', '✕'); x2.setAttribute('aria-label', 'Close'); x2.addEventListener('click', close);
    const box = h('div', 'cmBox', x2, ...nodes);
    if (wide) box.style.maxWidth = '900px';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    back = h('div', 'cmBack', box);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    document.addEventListener('keydown', onKey, true);
    x2.focus();
  }
  return { open, openContent, close };
})();
