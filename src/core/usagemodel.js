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
  // V1.2.26: recalibration. `scale` {five, week} multiplies the fitted k; each real reading moves it toward
  // real / estimated (weight RECAL_W, so one reading fixes most of the drift), never below SCALE_FLOOR.
  // Pairs stay within MAX_PAIR_GAP (one run cost per pair), but recalibrate() compares any two real readings, however far apart.
  const RECAL_W = 0.7, SCALE_FLOOR = 0.15, SCALE_MAX = 2;
  const scaled = (model, scale) => (model && scale ? Object.assign({}, model, { kFive: model.kFive * (scale.five || 1), kWeek: model.kWeek * (scale.week || 1), scale }) : model);
  const lastReal = (points) => (points || []).filter((p) => !p.est && p.hasTime).sort((a, b) => a.t - b.t).pop() || null;
  // What a reading still counts for now: 0 once its window has reset (by age, or by the known next reset time).
  function baseFromReal(real, nowMs, resets) {
    if (!real) return { five: 0, weekly: 0, t: null };
    const r = resets || {};
    const gone = (span, next) => nowMs - real.t >= span || (next && real.t < next - span && nowMs >= next - span);
    return { five: gone(FIVE_MS, r.five) ? 0 : real.fiveHour, weekly: gone(WEEK_MS, r.week) ? 0 : real.weekly, t: real.t };
  }
  // Estimate now = newest real reading (or 0 after a reset) + model x cost of the runs since that reading. Never stacks on estimates.
  function estimateNow(real, model, costSince, nowMs, resets) {
    const base = baseFromReal(real, nowMs, resets);
    const e = estimate(model, costSince);
    const add5 = e ? model.kFive * costSince : 0, addW = e ? model.kWeek * costSince : 0;
    return { five: clamp(base.five + add5), weekly: clamp(base.weekly + addW), add5, addW, base, e };
  }
  // est: estimateNow() for the moment the real reading arrived; real: {fiveHour, weekly}. Returns the new scale.
  function recalibrate(scale, est, real) {
    const s = { five: (scale && scale.five) || 1, week: (scale && scale.week) || 1 };
    if (!est || !real) return s;
    const step = (old, added, base, got) => {
      if (!(added > 0.5)) return old;
      const ratio = Math.max(0, got - base) / added;
      return Math.max(SCALE_FLOOR, Math.min(SCALE_MAX, old * (1 + RECAL_W * (ratio - 1))));
    };
    return { five: step(s.five, est.add5, est.base.five, real.fiveHour), week: step(s.week, est.addW, est.base.weekly, real.weekly) };
  }
  const ageText = (ms) => (ms == null || !Number.isFinite(ms) ? 'never' : ms < 3600e3 ? `${Math.max(0, Math.round(ms / 60000))}m` : ms < 48 * 3600e3 ? `${Math.floor(ms / 3600e3)}h ${Math.round((ms % 3600e3) / 60000)}m` : `${Math.round(ms / 86400e3)}d`);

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
  function estLine(d, five, weekly, why, project) {
    const pj = project ? `; project=${String(project).replace(/[;,)\r\n]+/g, ' ').trim()}` : '';   // V1.5.17-2
    return `- ${stampLine(d)}, est.: 5-hour ${clamp(five)}%, weekly ${clamp(weekly)}% (${why ? 'est. ' + why : 'est.'}${pj})`;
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
    return `Resets: ~${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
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
    if (resetsIn(now + 130 * 60000, now) !== 'Resets: ~2h 10m' || resetsIn(now + 45 * 60000, now) !== 'Resets: ~45m' || resetsIn(now + 3130 * 60000, now) !== 'Resets: ~52h 10m' || resetsIn(now + 125 * 60000, now) !== 'Resets: ~2h 05m' || resetsIn(null, now) !== '') f.push('resetsIn');
    if (parseCost('Script estimate $0.63') !== 0.63) f.push('cost');
    // V1.2.26 case: real 62% yesterday, estimates stacked up to 70%, real 33% now.
    const Y = new Date('2026-12-17T06:16:00').getTime(), N = new Date('2026-12-18T04:05:00').getTime();
    const log = [P(Y, 62, 15, null), P(Y + 3 * 3600e3, 66, 17, 0.5, { est: true }), P(N - 600e3, 70, 20, 0.5, { est: true })];
    const real = lastReal(log);
    if (!real || real.fiveHour !== 62) f.push('lastReal skips estimates');
    const mdl = { n: 3, kFive: 10, kWeek: 1, errFive: 2, errWeek: 1 };
    const before = estimateNow(real, mdl, 7, N, null);
    if (before.base.five !== 0 || before.five !== 70) f.push('estimate restarts from the real reading after a reset ' + JSON.stringify(before));
    if (estimateNow(real, mdl, 7, Y + 3600e3, null).five !== 100 || estimateNow(real, mdl, 0, Y + 3600e3, null).five !== 62) f.push('estimate = real + runs since');
    const sc = recalibrate(null, before, { fiveHour: 33, weekly: 22 });
    const after = estimateNow({ t: N, hasTime: true, fiveHour: 33, weekly: 22 }, scaled(mdl, sc), 0, N, null).five;
    const redo = estimateNow(real, scaled(mdl, sc), 7, N, null).five;
    if (!(sc.five < 1) || !(redo < 50) || Math.abs(redo - 33) > 0.35 * (70 - 33) || after !== 33) f.push('recalibration brings the estimate down ' + JSON.stringify({ sc, redo }));
    if (recalibrate({ five: 0.2, week: 1 }, before, { fiveHour: 0, weekly: 0 }).five < SCALE_FLOOR) f.push('scale floor');
    if (ageText(90 * 60000) !== '1h 30m' || ageText(5 * 60000) !== '5m' || ageText(null) !== 'never') f.push('ageText');
    return f;
  }

  const U = { fit, estimate, preview, learnedText, estLine, noteLine, isEst, rollover, resetsIn, parseCost, stampLine, clamp, scaled, lastReal, baseFromReal, estimateNow, recalibrate, ageText, selfTest, FIVE_MS, WEEK_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
  else window.UsageModel = U;
})();
