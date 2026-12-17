'use strict';
// V1.0.31: usage estimator. Pure functions (Node and renderer, window.UsageModel).
// fit(points): per meter, points = k x dollars, learned from consecutive real readings where the later line names a round cost.
// estimate / fits: what a run would use. rollover: moves a window on by itself once its reset time has passed.
(function () {
  const CUTOFF = new Date('2026-12-16T01:50:00').getTime(); // readings before this are ignored
  const FIVE_MS = 5 * 3600e3, WEEK_MS = 7 * 24 * 3600e3, MAX_PAIR_GAP = 5 * 3600e3;
  const pad = (n) => String(n).padStart(2, '0');

  // points: parsed usage lines ({t, hasTime, fiveHour, weekly, cost, est}); runs in progress at reading time carry `midRun`.
  function pairs(points) {
    const real = (points || []).filter((p) => !p.est && !p.midRun && p.hasTime && p.t >= CUTOFF).sort((a, b) => a.t - b.t);
    const out = [];
    for (let i = 1; i < real.length; i++) {
      const a = real[i - 1], b = real[i];
      if (b.cost == null || !(b.cost > 0) || b.t - a.t > MAX_PAIR_GAP) continue;
      out.push({ cost: b.cost, d5: b.fiveHour - a.fiveHour, dw: b.weekly - a.weekly, model: b.model || '', effort: b.effort || '' });
    }
    return out;
  }
  function slope(rows, key) {
    const use = rows.filter((r) => r[key] >= 0);
    let xy = 0, xx = 0;
    for (const r of use) { xy += r.cost * r[key]; xx += r.cost * r.cost; }
    if (!use.length || !xx) return { k: 0, err: 0, n: 0 };
    const k = xy / xx;
    const err = use.reduce((s, r) => s + Math.abs(r[key] - k * r.cost), 0) / use.length;
    return { k, err, n: use.length };
  }
  function fit(points) {
    const rows = pairs(points);
    const f = slope(rows, 'd5'), w = slope(rows, 'dw');
    // model/effort factors only with about 5 readings per extra factor value
    const extra = new Set(rows.map((r) => r.model + '/' + r.effort).filter((s) => s !== '/'));
    const factors = rows.length >= 5 * Math.max(1, extra.size) && extra.size > 1 ? Array.from(extra) : [];
    return { kFive: f.k, kWeek: w.k, errFive: Math.max(1, Math.round(f.err)), errWeek: Math.max(1, Math.round(w.err)), n: Math.min(f.n, w.n) || rows.length, factors, at: new Date().toISOString() };
  }
  const learnedText = (m) => (m && m.n ? `learned from ${m.n} reading${m.n === 1 ? '' : 's'}, usually within about ${Math.max(m.errFive, m.errWeek)} points` : 'not enough readings yet (needs a reading after a run that has a cost)');

  const parseCost = (s) => { const m = /\$\s?(\d+(?:\.\d+)?)/.exec(String(s || '')); return m ? Number(m[1]) : null; };
  function estimate(model, cost) {
    const c = Number(cost) > 0 ? Number(cost) : 0;
    if (!model || !model.n || !c) return null;
    const mid5 = model.kFive * c, midW = model.kWeek * c;
    return { five: Math.round(mid5), week: Math.round(midW), fiveLo: Math.max(0, Math.round(mid5 - model.errFive)), fiveHi: Math.round(mid5 + model.errFive), weekLo: Math.max(0, Math.round(midW - model.errWeek)), weekHi: Math.round(midW + model.errWeek) };
  }
  // Before a run: `cost` is the expected cost (average of recent runs, or the last run).
  function preview(model, cost, cur) {
    const e = estimate(model, cost);
    if (!e) return 'No usage estimate yet: ' + learnedText(model) + '.';
    const room = cur ? 100 - (cur.weekly || 0) : 100;
    return `This round would use about ${e.five} points of the 5-hour window and ${e.week} of the week; fits this week: ${e.weekHi <= room ? 'yes' : 'no'}.`;
  }
  const stampLine = (d) => { const h = d.getHours(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}, ${pad(h % 12 || 12)}:${pad(d.getMinutes())} ${h >= 12 ? 'PM' : 'AM'}`; };
  const clamp = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  // Log line for an estimated reading. It parses as a usage point (est: true) and a real entry later replaces it.
  function estLine(d, five, weekly, why) {
    return `- ${stampLine(d)}, est.: 5-hour ${clamp(five)}%, weekly ${clamp(weekly)}% (${why ? 'est. ' + why : 'est.'})`;
  }
  const noteLine = (d, text) => `- ${stampLine(d)}, note: ${text}`;
  const isEst = (line) => /^-\s*\d{4}-\d{2}-\d{2},?\s*(?:\d{1,2}:\d{2}\s*[AP]M)?,?\s*est\.\s*:\s*5-hour/i.test(line);

  // Move a window on once its reset has passed. cur {five, weekly}; resets {five, week} in ms (null = unknown). Returns changes.
  function rollover(cur, resets, nowMs) {
    const r = { five: resets && resets.five, week: resets && resets.week };
    const out = { cur: { five: cur.five, weekly: cur.weekly }, resets: Object.assign({}, r), notes: [], changed: false };
    if (r.five && nowMs >= r.five) {
      const n = Math.floor((nowMs - r.five) / FIVE_MS) + 1;
      out.cur.five = 0; out.resets.five = r.five + n * FIVE_MS; out.changed = true;
      out.notes.push('5-hour window reset; bar back to 0%, next reset ' + stampLine(new Date(out.resets.five)));
    }
    if (r.week && nowMs >= r.week) {
      const n = Math.floor((nowMs - r.week) / WEEK_MS) + 1;
      out.cur.weekly = 0; out.resets.week = r.week + n * WEEK_MS; out.changed = true;
      out.notes.push('Weekly window reset; bar back to 0%, next reset ' + stampLine(new Date(out.resets.week)));
    }
    return out;
  }
  function resetsIn(ms, nowMs) {
    if (!ms) return '';
    const min = Math.max(0, Math.round((ms - nowMs) / 60000));
    if (min < 60) return `Resets: ~${min}m`;
    return `Resets: ~${Math.floor(min / 60)}h ${min % 60}m`;
  }

  function selfTest() {
    const f = [];
    const T = (s) => new Date('2026-12-16T' + s).getTime();
    const P = (t, five, weekly, cost, extra) => Object.assign({ t, hasTime: true, fiveHour: five, weekly, cost }, extra);
    const pts = [P(T('03:00:00'), 5, 1, null), P(T('04:00:00'), 15, 2, 1), P(T('05:00:00'), 35, 4, 2), P(T('05:30:00'), 36, 4, 0.1, { est: true })];
    const m = fit(pts);
    if (m.n !== 2 || Math.abs(m.kFive - 10) > 0.01 || Math.abs(m.kWeek - 1) > 0.01) f.push('fit ' + JSON.stringify(m));
    if (fit([P(T('01:00:00'), 1, 1, null), P(T('02:00:00'), 9, 9, 1)]).n !== 0) f.push('cutoff');
    if (fit([P(T('03:00:00'), 5, 1, null), P(T('04:00:00'), 15, 2, 1, { midRun: true })]).n !== 0) f.push('midRun');
    if (fit([P(T('03:00:00'), 50, 1, null), P(T('04:00:00'), 3, 2, 1)]).n !== 0 && fit([P(T('03:00:00'), 50, 1, null), P(T('04:00:00'), 3, 2, 1)]).kFive !== 0) f.push('negative delta ignored');
    const e = estimate(m, 0.5);
    if (!e || e.five !== 5 || e.week !== 1 || e.fiveHi < e.five) f.push('estimate ' + JSON.stringify(e));
    if (estimate(null, 1) !== null) f.push('estimate none');
    if (!/yes/.test(preview(m, 0.5, { weekly: 10 })) || !/no\./.test(preview(m, 0.5, { weekly: 100 }))) f.push('fits');
    if (!/about \d+ points/.test(learnedText(m)) || !/not enough/.test(learnedText(null))) f.push('learned text');
    const line = estLine(new Date('2026-12-17T13:05:00'), 12.4, 3, 'after V1.0.30');
    if (!isEst(line) || isEst('- 2026-12-17, 01:05 PM: 5-hour 1%, weekly 1%')) f.push('est line: ' + line);
    const now = T('12:00:00');
    const r = rollover({ five: 80, weekly: 40 }, { five: now - 3600e3, week: now + 3600e3 }, now);
    if (r.cur.five !== 0 || r.cur.weekly !== 40 || r.resets.five !== now - 3600e3 + FIVE_MS || !r.changed || r.notes.length !== 1) f.push('rollover 5h ' + JSON.stringify(r));
    const r2 = rollover({ five: 80, weekly: 40 }, { five: now + 1, week: now - 8 * 24 * 3600e3 }, now);
    if (r2.cur.weekly !== 0 || r2.cur.five !== 80 || r2.resets.week <= now) f.push('rollover week');
    if (rollover({ five: 1, weekly: 1 }, { five: now + 5, week: now + 5 }, now).changed) f.push('no early roll');
    if (resetsIn(now + 130 * 60000, now) !== 'Resets: ~2h 10m' || resetsIn(now + 45 * 60000, now) !== 'Resets: ~45m' || resetsIn(now + 3130 * 60000, now) !== 'Resets: ~52h 10m' || resetsIn(null, now) !== '') f.push('resetsIn');
    if (parseCost('Script estimate $0.63') !== 0.63) f.push('cost');
    return f;
  }

  const U = { fit, estimate, preview, learnedText, estLine, noteLine, isEst, rollover, resetsIn, parseCost, stampLine, clamp, selfTest, FIVE_MS, WEEK_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
  else window.UsageModel = U;
})();
