'use strict';
// General tasks card: kind toggle chips (Lessons, Changes, Findings with waiting counts) and the waiting tasks with their role.
// V1.2.34: the manual add-task form is gone; the queue fills itself from open handoffs. All text via textContent.
const GtAdd = (() => {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const KEY = 'gtKinds';
  const kindsOn = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const setKinds = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* ignore */ } };

  function build(data, onChange) {
    const gt = data.projects.find((p) => p.general);
    const box = el('div', 'gtAdd');
    if (window.HQueue && gt) {
      const on = kindsOn(), chips = el('div', 'cardRow2 gtKinds');
      for (const k of HQueue.KINDS) {
        const v = HQueue.chipView(k, gt.kinds, on), b = el('button', 'chip gtKind' + (v.on ? ' on' : ''));
        KindIcons.fill(b, k, (gt.kinds || {})[k] || 0); b.setAttribute('aria-label', v.label);
        b.type = 'button'; b.disabled = v.disabled; b.setAttribute('aria-pressed', String(v.on));
        b.title = v.disabled ? `No ${HQueue.LABEL[k].toLowerCase()} waiting` : v.on ? 'On: Run next task takes these first. Click to turn off.' : 'Click so Run next task takes these first';
        b.addEventListener('click', (e) => { e.stopPropagation(); const cur = kindsOn(); setKinds(cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]); if (onChange) onChange(); });
        chips.append(b);
      }
      box.append(chips);
    }
    // V1.2.38: only the next task as one short line, "Tasks waiting: N", and the full list behind a closed fold (no role chips).
    const tasks = (gt && gt.tasks) || [];
    const clean = (t) => t.text.replace(/\s*\[hq \w+ \w+\]$/, '');
    const short = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
    const waiting = gt && gt.waiting != null ? gt.waiting : tasks.length;
    if (tasks.length) {
      const next = el('div', 'cardRow2'), nt = el('span', 'muted', 'Next: ' + short(clean(tasks[0]), 48)); nt.title = clean(tasks[0]);
      next.append(nt); box.append(next);
    }
    box.append(el('div', 'cardRow2 muted', 'Tasks waiting: ' + waiting));
    if (tasks.length) {
      const det = el('details', 'gtQueue'); det.append(el('summary', 'muted', 'Show list'));
      for (const t of tasks) { const row = el('div', 'cardRow2 muted', short(clean(t), 60)); row.title = clean(t); det.append(row); }
      box.append(det);
    }
    return box;
  }
  // Kinds Run next task should prefer: toggled kinds that still have waiting tasks (empty = oldest of any kind).
  const activeKinds = (gt) => (window.HQueue && gt ? HQueue.activeKinds(kindsOn(), gt.kinds) : []);
  return { build, activeKinds, kindsOn };
})();
window.GtAdd = GtAdd;
