'use strict';
// V1.0.16: usage graph pop-over (plain SVG) and the "Log usage" form. Click the usage bar to open it.
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 440, H = 170, L = 30, R = 10, T = 10, B = 22;
  let points = [];

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const sv = (tag, attrs, txt) => { const e = document.createElementNS(NS, tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); if (txt != null) e.textContent = txt; return e; };

  function chart(series) {
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ucSvg', width: W, height: H });
    const y = (v) => T + (H - T - B) * (1 - Math.max(0, Math.min(100, v)) / 100);
    const span = Math.max(series.max - series.min, 3600e3);
    const x = (t) => L + (W - L - R) * ((t - series.min) / span);
    svg.append(sv('rect', { x: L, y: y(100), width: W - L - R, height: y(80) - y(100), fill: '#f08a24', opacity: '0.18' }));
    for (const g of [0, 50, 100]) {
      svg.append(sv('line', { x1: L, x2: W - R, y1: y(g), y2: y(g), stroke: '#3a3556', 'stroke-width': 1 }));
      svg.append(sv('text', { x: L - 4, y: y(g) + 3, 'text-anchor': 'end', fill: '#9a96b3', 'font-size': 9 }, g + '%'));
    }
    const line = (segs, color) => {
      for (const s of segs) {
        if (s.length === 1) { svg.append(sv('circle', { cx: x(s[0].t), cy: y(s[0].v), r: 2.5, fill: color })); continue; }
        svg.append(sv('polyline', { points: s.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' '), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      }
    };
    line(series.weekly, '#b78cf2');
    line(series.five, '#f5c542');
    for (const m of series.marks) {
      const c = sv('circle', { cx: x(m.t), cy: y(m.fiveHour), r: 4, fill: '#1b1830', stroke: '#fff', 'stroke-width': 1.5 });
      c.append(sv('title', null, `${m.label}${m.cost != null ? ', about $' + m.cost.toFixed(2) + ' estimated' : ''} (5-hour ${m.fiveHour}%, weekly ${m.weekly}%)`));
      svg.append(c);
    }
    const d0 = new Date(series.min), d1 = new Date(series.max);
    const fmt = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
    svg.append(sv('text', { x: L, y: H - 6, fill: '#9a96b3', 'font-size': 9 }, fmt(d0)));
    svg.append(sv('text', { x: W - R, y: H - 6, 'text-anchor': 'end', fill: '#9a96b3', 'font-size': 9 }, fmt(d1)));
    return svg;
  }

  function render(panel) {
    panel.textContent = '';
    const series = window.UsageLog.buildSeries(points);
    panel.append(el('div', 'ucHead', 'Usage over time'));
    if (series.empty) {
      panel.append(el('div', 'muted ucNone', 'No data yet. Log a reading below to start the graph.'));
    } else {
      const big = el('div', 'ucBig');
      const l = series.latest;
      big.append(el('span', 'ucPlan', series.plan || 'Plan: not reported'));
      big.append(el('span', 'ucNum five', `5h ${l.fiveHour}%`), el('span', 'ucNum week', `Week ${l.weekly}%`));
      panel.append(big, chart(series));
      panel.append(el('div', 'muted ucKey', 'Gold: 5-hour. Purple: weekly. White dots: rounds (hover for cost). Orange band: above 80%.'));
    }
    const f = el('div', 'ucForm');
    const a = el('input'), b = el('input'), btn = el('button', null, 'Log usage'), msg = el('span', 'muted');
    for (const [i, ph] of [[a, '5-hour %'], [b, 'Weekly %']]) { i.type = 'number'; i.min = 0; i.max = 100; i.placeholder = ph; }
    const save = async () => {
      if (a.value === '' || b.value === '') { msg.textContent = 'Enter both numbers.'; return; }
      const r = await window.api.usageLog(window.UsageLog.clamp(a.value), window.UsageLog.clamp(b.value));
      msg.textContent = r && r.ok ? 'Saved.' : (r && r.error) || 'Could not save.';
      if (r && r.ok) { a.value = ''; b.value = ''; }
    };
    for (const i of [a, b]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    btn.addEventListener('click', save);
    f.append(a, b, btn, msg);
    panel.append(f);
    modelSection(panel);
  }

  // V1.0.31: learned model line, reset times (asked once, kept), Refresh button.
  const toLocal = (ms) => { if (!ms) return ''; const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  function modelSection(panel) {
    const M = window.UsageModel;
    const box = el('div', 'ucModel muted', 'Estimator: ' + M.learnedText(state && state.model) + '.');
    const row = el('div', 'ucRow');
    const f5 = el('input'), fw = el('input'), save = el('button', null, 'Save resets'), ref = el('button', null, 'Refresh'), msg = el('span', 'muted');
    f5.type = fw.type = 'datetime-local';
    f5.value = toLocal(state && state.resets && state.resets.five); fw.value = toLocal(state && state.resets && state.resets.week);
    row.append(el('span', null, '5-hour resets at'), f5, el('span', null, 'Weekly resets at'), fw, save, ref, msg);
    save.addEventListener('click', async () => { const r = await window.api.usageSetResets(f5.value, fw.value); applyState(r); msg.textContent = r && r.ok ? 'Saved.' : 'Could not save.'; });
    ref.addEventListener('click', async () => { msg.textContent = 'Recalculating...'; const r = await window.api.usageModel(); applyState(r); render(panel); });
    panel.append(box, row);
  }

  // Bars: latest reading (estimates drawn lighter and dashed, with the range), "resets in ..." text on each bar, model state.
  let state = null, lastFetch = 0, lastPts = [];
  function applyState(r) { if (r && r.ok) { state = r; paint(); } }
  function paint() {
    const M = window.UsageModel, now = Date.now(), l = lastPts[lastPts.length - 1];
    const $ = (id) => document.getElementById(id);
    if (!$('usage5r')) return;
    const rs = (state && state.resets) || {};
    if (l) {
      $('usage5').style.width = l.fiveHour + '%'; $('usageW').style.width = l.weekly + '%';
      for (const id of ['usage5', 'usageW']) $(id).closest('.um').classList.toggle('est', !!l.est);
      $('usage5r').textContent = M.resetsIn(rs.five, now);
      $('usageWr').textContent = M.resetsIn(rs.week, now);
      if (l.est) $('usageMeter').title = 'Estimate: ' + (l.raw || '').replace(/^-\s*/, '') + '. A real reading replaces it.';
    }
  }
  function decorate(pts) {
    lastPts = pts || [];
    paint();
    if (Date.now() - lastFetch > 60000 && window.api && window.api.usageModel) {
      lastFetch = Date.now();
      window.api.usageModel().then(applyState).catch(() => {});
    }
  }
  setInterval(paint, 30000);

  function init() {
    const meter = document.getElementById('usageMeter');
    if (!meter) return;
    const panel = el('div', 'ucPanel'); panel.id = 'usagePanel'; panel.hidden = true;
    document.body.append(panel);
    meter.style.cursor = 'pointer';
    meter.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) { const r = meter.getBoundingClientRect(); panel.style.top = (r.bottom + 6) + 'px'; panel.style.right = Math.max(8, window.innerWidth - r.right) + 'px'; render(panel); }
    });
    document.addEventListener('mousedown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !meter.contains(e.target)) panel.hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') panel.hidden = true; });
    window.UsageChart.refresh = () => { if (!panel.hidden && !panel.contains(document.activeElement)) render(panel); };
  }

  window.UsageChart = { decorate, applyState, setPoints:(p) => { points = p || []; if (window.UsageChart.refresh) window.UsageChart.refresh(); }, init };
  window.addEventListener('DOMContentLoaded', init);
})();
