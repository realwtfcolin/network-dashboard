'use strict';
// V1.0.16: usage graph pop-over (plain SVG) and the "Log usage" form. Click the usage bar to open it.
(function () {
  let points = [], range = '24h';
  const STALE_MS = 2 * 3600e3;

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  // V1.2.26-3: "Last real reading: Xh ago" (amber when older than 2 hours).
  function ageBadge(now) {
    const M = window.UsageModel, real = M.lastReal(points);
    const b = el('span', 'ugBadge' + (!real || now - real.t > STALE_MS ? ' stale' : ''), real ? `Last real reading: ${M.ageText(now - real.t)} ago` : 'No real reading yet');
    if (real) b.title = `Real reading: 5-hour ${real.fiveHour}%, weekly ${real.weekly}% (${M.stampLine(new Date(real.t))}). Estimates after it are marked est.`;
    return b;
  }

  // V1.2.26-4: graph redesign (drawing in usagegraph.js).
  function render(panel) {
    panel.textContent = '';
    const G = window.UsageGraph, M = window.UsageModel, now = Date.now();
    const series = window.UsageLog.buildSeries(points);
    const top = el('div', 'ucTop');
    top.append(el('div', 'ucHead', 'Usage over time'), ageBadge(now));
    panel.append(top);
    if (series.empty) {
      panel.append(el('div', 'muted ucNone', 'No data yet. Real readings arrive after the next run, or log one below.'));
    } else {
      const big = el('div', 'ucBig');
      const l = series.latest, est = !!l.est;
      big.append(el('span', 'ucPlan', series.plan || 'Plan: not reported'));
      for (const [cls, name, v] of [['five', '5h', l.fiveHour], ['week', 'Week', l.weekly]]) {
        const n = el('span', 'ucNum ' + cls); n.append(el('span', 'ugSw ' + cls), document.createTextNode(` ${name} ${est ? '~' : ''}${v}%`));
        big.append(n);
      }
      if (est) big.append(el('span', 'ucEst', 'estimate'));
      const bar = el('div', 'ugBar');
      bar.append(G.legend(), G.rangeSwitch(range, (k) => { range = k; render(panel); }));
      const rs = (state && state.resets) || {};
      const next = [M.resetsIn(rs.five, now) && '5-hour ' + M.resetsIn(rs.five, now).toLowerCase(), M.resetsIn(rs.week, now) && 'weekly ' + M.resetsIn(rs.week, now).toLowerCase()].filter(Boolean).join(' · ');
      panel.append(big, bar, G.draw(points, { range, now, resets: rs }));
      if (next) panel.append(el('div', 'ucNext', next));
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
    // V1.2.28-4: real readings now arrive by themselves after each run (status line / run scripts) and plot as solid points;
    // this box is only for a correction.
    const hint = el('span', 'muted', 'Correction:');
    hint.title = 'Real readings are logged automatically after each run and drawn as solid points. Type here only to correct one.';
    btn.textContent = 'Log';
    f.classList.add('ucFix');
    f.append(hint, a, b, btn, msg);
    panel.append(f);
    modelSection(panel);
  }

  // V1.0.31: learned model line, reset times (asked once, kept), Refresh button.
  const toLocal = (ms) => { if (!ms) return ''; const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  function modelSection(panel) {
    const M = window.UsageModel;
    const box = el('div', 'ucModel muted', 'Estimator: ' + M.learnedText(state && state.model) + '.');
    // V1.2.40-3: two tidy rows (label left, selector right), saving on change.
    const f5 = el('input'), fw = el('input'), ref = el('button', null, 'Refresh'), msg = el('span', 'muted');
    f5.type = fw.type = 'datetime-local';
    f5.value = toLocal(state && state.resets && state.resets.five); fw.value = toLocal(state && state.resets && state.resets.week);
    const mk = (label, inp) => { const r = el('div', 'ucRow'); r.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px'; r.append(el('span', null, label), inp); return r; };
    const save = async () => { const r = await window.api.usageSetResets(f5.value, fw.value); applyState(r); msg.textContent = r && r.ok ? 'Saved.' : 'Could not save.'; };
    f5.addEventListener('change', save); fw.addEventListener('change', save);
    ref.addEventListener('click', async () => { msg.textContent = 'Recalculating...'; const r = await window.api.usageModel(); applyState(r); render(panel); });
    const foot = el('div', 'ucRow'); foot.append(ref, msg);
    panel.append(box, mk('5-hour reset:', f5), mk('Weekly reset:', fw), foot);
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
    // V1.2.26-3: how old the last real reading is; "est." when the bars show an estimate.
    const age = $('usageAge'), real = M.lastReal(lastPts);
    if (age) {
      age.hidden = !l;
      age.textContent = (l && l.est ? 'est. · ' : '') + (real ? 'real ' + M.ageText(now - real.t) + ' ago' : 'no real reading');
      age.classList.toggle('stale', !real || now - real.t > STALE_MS);
      age.title = real ? `Last real reading ${M.stampLine(new Date(real.t))}: 5-hour ${real.fiveHour}%, weekly ${real.weekly}%.` + (l && l.est ? ' The bars show an estimate since then.' : '') : 'No real reading logged yet.';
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
    setInterval(() => window.UsageChart.refresh(), 5 * 60e3); // V1.2.40-2: redraw on a timer
  }

  window.UsageChart = { decorate, applyState, setPoints:(p) => { points = p || []; if (window.UsageChart.refresh) window.UsageChart.refresh(); }, init };
  window.addEventListener('DOMContentLoaded', init);
})();
