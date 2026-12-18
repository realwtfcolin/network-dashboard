'use strict';
// V1.2.56-3: finished handoffs (the lines under ## Done in Handoffs.md) in the History section, newest first,
// with the same kind icons as the filter bar. All text via textContent.
const HistHandoffs = (() => {
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const SHOW = 15;
  let done = [];

  // Done lines, newest first (same date: later lines in the file are newer).
  const finished = (hs) => (Array.isArray(hs) ? hs : []).map((x, i) => ({ x, i })).filter((r) => r.x.status === 'done')
    .sort((a, b) => (a.x.date < b.x.date ? 1 : a.x.date > b.x.date ? -1 : b.i - a.i)).map((r) => r.x);

  function row(x) {
    const r = h('div', 'runEntry hhRow');
    const ico = h('span', 'hhIco k-' + x.tag); ico.innerHTML = window.KindIcons ? KindIcons.svg(x.tag in { lesson: 1, change: 1, finding: 1, note: 1 } ? x.tag : 'finding', 14) : '';   // static icon strings only
    const kind = String(x.tag === 'other' ? x.type : x.tag);
    ico.title = kind;
    r.append(h('div', 'runTop', `${x.date}  ·  ${x.from} → ${x.to}`));
    r.firstChild.prepend(ico, document.createTextNode(' '));
    const t = x.summary || x.text || '';
    r.append(h('div', 'runSum', t.length > 140 ? t.slice(0, 139).trimEnd() + '…' : t));
    r.title = x.text;
    return r;
  }

  function fill(box) {
    box.replaceChildren();
    if (!done.length) { box.append(h('div', 'nowline idle hist', 'No finished handoffs yet.')); return; }
    for (const x of done.slice(0, SHOW)) box.append(row(x));
    if (done.length > SHOW) {
      const b = h('button', 'nowmore', `See all (${done.length})`);
      b.addEventListener('click', () => { const wrap = h('div', 'runAll'); for (const x of done) wrap.append(row(x)); CardModal.openContent([h('h3', null, 'Finished handoffs'), wrap], b, true); });
      box.append(b);
    }
  }

  function build(parent) {
    parent.append(h('h3', 'nowhead hist', 'HANDOFFS'));
    const box = h('div', 'runHist'); box.id = 'histHandoffsSlot';
    parent.append(box);
    fill(box);
  }
  function setData(d) { done = finished(d && d.handoffs); const box = document.getElementById('histHandoffsSlot'); if (box) fill(box); }
  return { build, setData, finished };
})();
window.HistHandoffs = HistHandoffs;
