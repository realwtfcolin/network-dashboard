'use strict';
// Handoff badges (LESSON / CHANGE / FINDING / NEEDS YOUR OK) and the handoff card shared by the Overview.
const Tags = (() => {
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };

  function badge(def, extra) {
    const b = h('span', 'tag' + (extra ? ' ' + extra : ''), `${def.icon} ${def.label}`);
    b.style.background = def.color;
    return b;
  }

  // x: handoff { date, from, to, type, tag, text, needsColin }; colors: data.config.COLORS.
  function card(x, colors, onPick) {
    const def = colors.tag[x.tag] || colors.tag.other;
    const top = h('div', 'tagRow');
    if (x.needsColin) top.append(badge(colors.needs, 'needsTag'));
    top.append(badge(x.tag === 'other' ? { ...def, label: String(x.type).toUpperCase() } : def));
    // Brief: one short line (about 70 characters); click to expand in place, tooltip has the full text.
    const brief = h('div', x.needsColin ? 'sumText' : 'briefText', x.needsColin ? (x.summary || x.text) : Activity.briefHandoff(x));
    if (!x.needsColin) brief.title = x.text;
    const el = h('div', 'line' + (x.needsColin ? ' needs big' : ''), top, h('div', 'muted', `${x.date} · ${x.from} → ${x.to}`), brief);
    if (!x.needsColin) {
      let open = false;
      el.addEventListener('click', () => { open = !open; brief.textContent = open ? x.text : Activity.briefHandoff(x); });
    }
    if (x.needsColin && x.status === 'open') {
      const fix = h('button', 'fixBtn', 'Fix this issue');
      fix.style.background = colors.needs.color;
      fix.addEventListener('click', (e) => { e.stopPropagation(); FixUI.open(x); });
      el.append(fix);
    }
    if (x.needsColin && x.status === 'open') { el.classList.add('clickable'); el.title = 'Click to review and approve'; el.addEventListener('click', () => FixUI.open(x)); return el; }
    el.addEventListener('click', () => onPick(x.from, x.to));
    return el;
  }

  return { badge, card };
})();
