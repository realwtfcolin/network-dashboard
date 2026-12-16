'use strict';
// "Recent changes" block under STATUS NOW (built from the newest Round Reports, read-only) plus the drag handle that sizes the History box.
const RecentUI = (() => {
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const MAX = 10;
  let projects = [], cache = [], loading = false, pending = false;
  const store = (k, d) => { const n = Number(localStorage.getItem(k)); return Number.isFinite(n) && n >= 60 ? n : d; };

  // A row-resize handle. sign +1: handle sits below the box (drag down grows it); -1: above it (drag up grows it).
  function sizer(handle, key, def, sign, apply) {
    let h0 = store(key, def);
    const set = (v) => { h0 = Math.max(60, Math.min(Math.round(window.innerHeight * 0.7), Math.round(v))); apply(h0); };
    set(h0);
    handle.tabIndex = 0; handle.setAttribute('role', 'separator'); handle.setAttribute('aria-orientation', 'horizontal');
    handle.title = 'Drag to resize. Double-click to reset.';
    handle.addEventListener('pointerdown', (e) => {
      handle.setPointerCapture(e.pointerId);
      const y0 = e.clientY, s0 = h0;
      document.body.style.userSelect = 'none';
      const move = (m) => set(s0 + sign * (m.clientY - y0));
      const up = () => {
        handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
        document.body.style.userSelect = ''; localStorage.setItem(key, String(h0));
      };
      handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
    });
    handle.addEventListener('dblclick', () => { set(def); localStorage.removeItem(key); });
    handle.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault(); set(h0 + (e.key === 'ArrowDown' ? 16 : -16) * sign); localStorage.setItem(key, String(h0));
    });
  }

  function initHistory() {
    const hb = document.getElementById('histBox'), hh = document.getElementById('histHandle');
    if (hb && hh) sizer(hh, 'histH', 200, -1, (v) => { hb.style.height = v + 'px'; });
  }

  async function load() {
    if (loading) { pending = true; return; }
    loading = true;
    try {
      const all = [];
      for (const p of projects) {
        const r = await window.api.listReports(p.name);
        if (r && r.ok) for (const x of r.reports.slice(0, 5)) all.push({ ...x, project: p.name });
      }
      cache = all;
    } catch {}
    loading = false;
    const box = document.getElementById('recentSlot');
    if (box) fill(box);
    if (pending) { pending = false; load(); }
  }

  function fill(box) {
    box.replaceChildren();
    const groups = RecentChanges.groupRecent(cache, MAX);
    if (!groups.length) { box.append(h('div', 'nowline idle hist', 'No recent changes')); return; }
    for (const g of groups) {
      box.append(h('div', 'recHead', `${g.round} · ${g.stamp}${projects.length > 1 && g.project ? ' · ' + g.project : ''}`));
      for (const l of g.lines) box.append(h('div', 'recLine', '• ' + l));
    }
  }

  // Builds the section into parent (called on every STATUS render; uses the cached reports, then refreshes them).
  function build(parent) {
    parent.append(h('div', 'nowdivider'));
    parent.append(h('h3', 'nowhead hist', 'RECENT CHANGES'));
    const box = h('div', 'recentBox'); box.id = 'recentSlot';
    const hd = h('div', 'recentHandle');
    parent.append(box, hd);
    sizer(hd, 'recentH', 200, 1, (v) => { box.style.maxHeight = v + 'px'; });
    fill(box);
    const more = h('button', 'nowmore', 'Show more');
    more.addEventListener('click', () => { const g = RecentChanges.groupRecent(cache, MAX)[0]; ReportsUI.show(g ? g.project : undefined); });
    parent.append(more);
  }

  function setData(d) { projects = (d.projects || []).filter((p) => !p.general); load(); }

  initHistory();
  return { build, setData };
})();
