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
    const st = window.Titles ? Titles.shortTitle(x.needsColin ? (x.summary || x.text) : x.text) : '';
    if (st) { const t = h('span', 'tagTitle', st); t.title = x.text; top.append(t); }
    const chipEl = (role) => {
      const c = h('span', 'roleChip');
      if (window.Avatars) { try { c.append(window.Avatars.get(role, 16)); } catch {} }
      c.append(String(role));
      return c;
    };
    const route = h('div', 'handRoute', chipEl(x.from), h('span', 'handArrow', '→'), chipEl(x.to), h('span', 'handDate muted', x.date));
    // Brief: one short line (about 70 characters); click to expand in place, tooltip has the full text.
    const brief = h('div', x.needsColin ? 'sumText' : 'briefText', x.needsColin ? (x.summary || x.text) : Activity.briefHandoff(x));
    if (!x.needsColin) brief.title = x.text;
    const askEl = x.needsColin && x.ask && x.ask.ask ? h('div', 'askLine', 'Asking you to: ' + x.ask.ask) : null;
    const el = h('div', 'line' + (x.needsColin ? ' needs big' : ''), top, route, ...(askEl ? [askEl] : []), brief, ...(x.needsColin ? [decisionBlock(x.ask)] : []));
    if (!x.needsColin && window.CardModal) {
      el.tabIndex = 0;
      el.addEventListener('click', () => CardModal.open(x, colors, el));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') CardModal.open(x, colors, el); });
    }
    if (x.needsColin && x.status === 'open') { el.classList.add('clickable'); el.title = 'Click to review and approve'; el.addEventListener('click', () => FixUI.open(x)); return el; }
    el.addEventListener('click', () => onPick(x.from, x.to));
    return el;
  }

  // V1.0.4: "Suggested decision" as its own block (divider, heading, chip, reason). Muted chip when missing.
  function decisionBlock(ask) {
    const sd = (ask && ask.decision) === 'Approve' ? 'Approve' : 'Decline';
    const chip = h('span', 'chip decChip ' + (sd === 'Approve' ? 'dec-approve' : 'dec-decline'), sd);
    const reason = (ask && ask.reason) || 'the sender gave no reason, so ask before approving';
    return h('div', 'decBlock', h('div', 'decHead muted', 'Suggested decision'), chip, h('div', ask && ask.incomplete ? 'decReason muted' : 'decReason', reason), ...(ask && ask.incomplete ? [h('div', 'muted', 'Incomplete hand-off')] : []));
  }

  // V1.2.49-2: small round count badge for a group of identical handoffs (2 or more); `99+` above 99.
  function countBadge(n) {
    const b = h('span', 'dupBadge', n > 99 ? '99+' : String(n));
    b.title = `${n} identical items`;
    return b;
  }
  // Puts the badge at the right edge of a card or row (no badge for a single item).
  function addCount(el, n) { if (n >= 2) { el.classList.add('hasDup'); el.append(countBadge(n)); } return el; }
  return { badge, card, decisionBlock, countBadge, addCount };
})();
