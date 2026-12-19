'use strict';
// V1.2.26-4: usage graph (plain SVG, colours from the theme tokens in style.css). Two series (5-hour, weekly):
// real readings are solid points, estimates are lighter dashed segments with hollow points; a labelled limit line (UsageLimit.MAX_FIVE);
// reset times as dotted lines; hover crosshair and tooltip; ranges 5h / 24h / week. window.UsageGraph.
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 520, H = 220, L = 38, R = 66, T = 14, B = 28, GAP = 8 * 3600e3, LIMIT = UsageLimit.MAX_FIVE;
  const RANGES = { '5h': 5 * 3600e3, '24h': 24 * 3600e3, week: 7 * 24 * 3600e3 };
  const RANGE_NAMES = { '5h': 'Last 5h', '24h': '24h', week: 'Week' };
  const SERIES = [{ key: 'fiveHour', name: '5-hour', short: '5h', cls: 'five' }, { key: 'weekly', name: 'Weekly', short: 'Wk', cls: 'week' }];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const p2 = (n) => String(n).padStart(2, '0');
  const clamp = (v) => Math.max(0, Math.min(100, Number(v) || 0));
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const sv = (tag, attrs, txt) => { const e = document.createElementNS(NS, tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); if (txt != null) e.textContent = txt; return e; };
  const hourText = (d) => { const h = d.getHours(); return `${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}`; };
  const stamp = (t) => { const d = new Date(t), h = d.getHours(); return `${DAYS[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()}, ${h % 12 || 12}:${p2(d.getMinutes())} ${h >= 12 ? 'PM' : 'AM'}`; };

  // Round-number time ticks: every hour (5h), every 4 hours (24h), every midnight (week).
  function ticks(t0, t1, range) {
    const d = new Date(t0);
    if (range === 'week') d.setHours(0, 0, 0, 0); else d.setMinutes(0, 0, 0);
    const out = [];
    for (let i = 0; i < 400; i++) {
      const t = d.getTime();
      if (t > t1) break;
      if (t >= t0 && (range !== '24h' || d.getHours() % 4 === 0)) out.push(t);
      if (range === 'week') d.setDate(d.getDate() + 1); else d.setHours(d.getHours() + 1);
    }
    return out;
  }
  // Past reset times inside the range, counted back from the next known reset.
  function resetTimes(next, span, t0, t1) {
    const out = [];
    if (!next) return out;
    for (let t = next; t >= t0 && out.length < 60; t -= span) if (t <= t1) out.push(t);
    return out;
  }

  // Legend row (HTML): series, real vs estimate, limit, resets.
  function legend() {
    const box = el('div', 'ugLegend');
    const key = (sw, text) => { const k = el('span', 'ugKey'); k.append(sw, document.createTextNode(text)); return k; };
    for (const s of SERIES) box.append(key(el('span', 'ugSw ' + s.cls), s.name));
    box.append(key(el('span', 'ugDot'), 'Real'), key(el('span', 'ugSw est'), 'Estimate'), key(el('span', 'ugSw limit'), 'Limit'), key(el('span', 'ugSw reset'), 'Reset'));
    return box;
  }

  // Range switch (HTML segmented control). onPick(rangeKey).
  function rangeSwitch(cur, onPick) {
    const box = el('div', 'ugRange');
    for (const k of Object.keys(RANGES)) {
      const b = el('button', k === cur ? 'on' : '', RANGE_NAMES[k]);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(k === cur));
      b.addEventListener('click', () => onPick(k));
      box.append(b);
    }
    return box;
  }

  // points: parsed usage lines ({t, hasTime, fiveHour, weekly, est, label}); opts {range, now, resets {five, week}}.
  function draw(points, opts) {
    const o = opts || {}, now = o.now || Date.now(), range = RANGES[o.range] ? o.range : '24h';
    const t1 = now, t0 = now - RANGES[range];
    const all = window.UsageLog.bucketPoints((points || []).filter((p) => p.hasTime), range === 'week' ? 3 * 3600e3 : 15 * 60e3);
    const first = all.findIndex((p) => p.t >= t0);
    // one point before the range so the lines enter from the left edge (clipped)
    const pts = first < 0 ? [] : all.slice(Math.max(0, first - 1)).filter((p) => p.t <= t1 + 60e3);
    const shown = pts.filter((p) => p.t >= t0);
    const wrap = el('div', 'ugWrap');
    if (!shown.length) { wrap.append(el('div', 'ugNone', 'No readings in this range. Log a reading below, or pick a longer range.')); return wrap; }

    const x = (t) => L + (W - L - R) * ((t - t0) / (t1 - t0));
    const y = (v) => T + (H - T - B) * (1 - clamp(v) / 100);
    const last = shown[shown.length - 1];
    const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ugSvg', role: 'img', 'aria-label': `Usage, ${RANGE_NAMES[range].toLowerCase()}: latest 5-hour ${last.fiveHour}%, weekly ${last.weekly}%${last.est ? ' (estimated)' : ''}.` });
    const defs = sv('defs');
    const clip = sv('clipPath', { id: 'ugClip' });
    clip.append(sv('rect', { x: L, y: 0, width: W - L - R, height: H - B + 1 }));
    defs.append(clip); svg.append(defs);

    for (const g of [0, 25, 50, 75, 100]) {
      svg.append(sv('line', { class: 'ugGrid', x1: L, x2: W - R, y1: y(g), y2: y(g) }));
      svg.append(sv('text', { class: 'ugAxis', x: L - 6, y: y(g) + 4, 'text-anchor': 'end' }, g + '%'));
    }
    for (const t of ticks(t0, t1, range)) {
      const tx = x(t);
      if (tx < L + 14 || tx > W - R - 14) continue;
      svg.append(sv('line', { class: 'ugTick', x1: tx, x2: tx, y1: H - B, y2: H - B + 4 }));
      const d = new Date(t);
      svg.append(sv('text', { class: 'ugAxis', x: tx, y: H - 8, 'text-anchor': 'middle' }, range === 'week' ? `${DAYS[d.getDay()]} ${d.getDate()}` : hourText(d)));
    }
    // reset times: 5-hour resets only on the 5h and 24h ranges (a week of them would be clutter)
    const rs = o.resets || {};
    const marks = (range === 'week' ? [] : resetTimes(rs.five, RANGES['5h'], t0, t1).map((t) => [t, '5-hour reset'])).concat(resetTimes(rs.week, RANGES.week, t0, t1).map((t) => [t, 'Weekly reset']));
    for (const [t, name] of marks) {
      const ln = sv('line', { class: 'ugReset', x1: x(t), x2: x(t), y1: T, y2: H - B });
      ln.append(sv('title', null, `${name}: ${stamp(t)}`));
      svg.append(ln);
    }
    svg.append(sv('line', { class: 'ugLimit', x1: L, x2: W - R, y1: y(LIMIT), y2: y(LIMIT) }));
    svg.append(sv('text', { class: 'ugLimitText', x: L + 6, y: y(LIMIT) - 5 }, `${LIMIT}% limit`));

    const plot = sv('g', { 'clip-path': 'url(#ugClip)' });
    for (const s of SERIES) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (b.t - a.t > GAP) continue;
        plot.append(sv('line', { class: `ugSeg ${s.cls}${b.est ? ' est' : ''}`, x1: x(a.t), y1: y(a[s.key]), x2: x(b.t), y2: y(b[s.key]) }));
      }
    }
    for (const s of SERIES) for (const p of shown) plot.append(sv('circle', { class: `ugPt ${s.cls}${p.est ? ' est' : ''}`, cx: x(p.t), cy: y(p[s.key]), r: p.est ? 3 : 4 }));
    svg.append(plot);

    // direct labels at the right end (nudged apart when close)
    const ends = SERIES.map((s) => ({ s, v: last[s.key], ly: y(last[s.key]) + 4 }));
    if (Math.abs(ends[0].ly - ends[1].ly) < 15) { const up = ends[0].v >= ends[1].v ? ends[0] : ends[1], dn = up === ends[0] ? ends[1] : ends[0]; const mid = (up.ly + dn.ly) / 2; up.ly = mid - 7.5; dn.ly = mid + 7.5; }
    for (const e of ends) {
      svg.append(sv('line', { class: 'ugEndSw ' + e.s.cls, x1: W - R + 5, x2: W - R + 13, y1: e.ly - 4, y2: e.ly - 4 }));
      svg.append(sv('text', { class: 'ugEnd', x: W - R + 16, y: e.ly }, `${e.s.short} ${last.est ? '~' : ''}${Math.round(e.v)}%`));
    }

    // hover: crosshair + tooltip on the nearest reading
    const cross = sv('line', { class: 'ugCross', y1: T, y2: H - B, x1: 0, x2: 0, visibility: 'hidden' });
    const hit = sv('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'transparent' });
    svg.append(cross, hit);
    const tip = el('div', 'ugTip'); tip.hidden = true;
    const row = (s, v) => { const r = el('div', 'ugTipRow'); r.append(el('span', 'ugSw ' + s.cls), document.createTextNode(`${s.name} ${Math.round(v)}%`)); return r; };
    hit.addEventListener('mousemove', (e) => {
      const r = svg.getBoundingClientRect(), k = r.width / W;
      const tx = t0 + (((e.clientX - r.left) / k - L) / (W - L - R)) * (t1 - t0);
      let best = null;
      for (const p of shown) if (!best || Math.abs(p.t - tx) < Math.abs(best.t - tx)) best = p;
      if (!best) return;
      const cx = x(best.t);
      cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
      tip.textContent = '';
      tip.append(el('div', 'ugTipTime', stamp(best.t) + (best.runs > 1 ? ` · ${best.runs} runs` : '')), row(SERIES[0], best.fiveHour), row(SERIES[1], best.weekly), el('div', 'ugTipKind' + (best.est ? ' est' : ''), best.est ? 'Estimated (not a reading)' : 'Real reading' + (best.label ? `, after ${best.label}` : '')));
      tip.hidden = false;
      const px = cx * k;
      tip.style.left = (px > r.width * 0.55 ? px - tip.offsetWidth - 12 : px + 12) + 'px';
      tip.style.top = (T * k + 4) + 'px';
    });
    hit.addEventListener('mouseleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
    wrap.append(svg, tip);
    return wrap;
  }

  window.UsageGraph = { draw, legend, rangeSwitch, RANGES };
})();
