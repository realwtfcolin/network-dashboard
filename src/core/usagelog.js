'use strict';
// V1.0.16: pure helpers for the usage graph. Parses "Usage log" lines from hub notes into time-sorted points,
// builds chart series (gaps over 8 hours are not connected) and formats a new log line.
// Works in Node and in the renderer (window.UsageLog).
(function () {
  const GAP_MS = 8 * 3600 * 1000;
  const LINE = /^-\s*(\d{4}-\d{2}-\d{2})(?:,?\s*(?:at\s+)?(\d{1,2}):(\d{2})\s*([AP]M)?)?[^:\n]*:\s*5-hour\s+(\d+(?:\.\d+)?)%,\s*weekly\s+(\d+(?:\.\d+)?)%/i;
  const LINE_ALT = /^-\s*(\d{4}-\d{2}-\d{2})(?:,?\s*(?:at\s+)?(\d{1,2}):(\d{2})\s*([AP]M)?)?.*?5-hour\s+(\d+(?:\.\d+)?)%,\s*weekly\s+(\d+(?:\.\d+)?)%/i;
  const pad = (n) => String(n).padStart(2, '0');

  function parseLine(text) {
    const s = String(text || '').trim();
    const m = LINE.exec(s) || LINE_ALT.exec(s);
    if (!m) return null;
    let h = 12, min = 0, hasTime = false;
    if (m[2]) {
      hasTime = true; h = Number(m[2]); min = Number(m[3]);
      if (m[4]) { h %= 12; if (m[4].toUpperCase() === 'PM') h += 12; }
    }
    const t = new Date(`${m[1]}T${pad(h)}:${pad(min)}:00`).getTime();
    if (!Number.isFinite(t)) return null;
    const label = (/\b(R\d+[a-z]*\d*|V\d+\.\d+\.\d+)\b/.exec(s) || [, ''])[1];
    const cost = (/\$\s?(\d+(?:\.\d+)?)/.exec(s) || [, ''])[1];
    const pm = /Plan:\s*([^,.\r\n]+)/i.exec(s) || /\bon\s+(Free|Pro|Max)\b/i.exec(s) || /\((Free|Pro|Max) plan\)/i.exec(s);
    const est = /\best\.\s*:/.test(s.slice(0, m[0].length));
    const pj = /;\s*project=([^;,)\r\n]+)/i.exec(s);   // V1.5.17-2: the project named on the line itself
    return { t, date: m[1], hasTime, est, raw: s, fiveHour: Number(m[5]), weekly: Number(m[6]), label, project: pj ? pj[1].trim() : '', cost: cost ? Number(cost) : null, plan: pm ? pm[1].trim() : null };
  }

  // texts: array of note texts; only the "## Usage log" section of each is read (a text with no such heading is read whole when `whole` is set).
  function parseAll(texts, whole) {
    const out = [];
    for (const raw of texts || []) {
      const t = String(raw || '');
      let body = t;
      const i = t.search(/^##\s+Usage log\s*$/im);
      if (i >= 0) body = t.slice(i).split(/\n/).slice(1).join('\n').split(/^##\s/m)[0];
      else if (!whole) continue;
      for (const ln of body.split(/\r?\n/)) { const p = parseLine(ln); if (p) out.push(p); }
    }
    return out.sort((a, b) => a.t - b.t);
  }

  // Segments of consecutive points no more than 8 hours apart, for each series.
  function buildSeries(points) {
    const pts = (points || []).slice().sort((a, b) => a.t - b.t);
    const seg = (key) => {
      const out = []; let cur = [];
      for (const p of pts) {
        if (cur.length && p.t - cur[cur.length - 1].t > GAP_MS) { out.push(cur); cur = []; }
        cur.push({ t: p.t, v: p[key] });
      }
      if (cur.length) out.push(cur);
      return out;
    };
    const last = pts[pts.length - 1] || null;
    const plan = (pts.slice().reverse().find((p) => p.plan) || {}).plan || '';
    return {
      empty: !pts.length, five: seg('fiveHour'), weekly: seg('weekly'),
      marks: pts.filter((p) => p.label), latest: last, plan,
      min: pts.length ? pts[0].t : 0, max: last ? last.t : 0,
    };
  }

  // V1.2.40-2: at most one point per time bucket; newest wins, a real reading replaces estimates in its bucket. runs = lines covered.
  function bucketPoints(points, ms) {
    const map = new Map();
    for (const p of (points || []).slice().sort((a, b) => a.t - b.t)) {
      const k = Math.floor(p.t / ms), cur = map.get(k);
      if (!cur) { map.set(k, { p, runs: 1, real: !p.est }); continue; }
      cur.runs++;
      if (!p.est || !cur.real) { cur.p = p; cur.real = cur.real || !p.est; }
    }
    return [...map.values()].map((c) => Object.assign({}, c.p, { runs: c.runs }));
  }

  const clamp = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
  // project (optional, V1.5.17-2): written as "; project=Name" so shared round ids can be told apart when read back.
  function formatUsageLine(date, fiveHour, weekly, project) {
    const d = date instanceof Date ? date : new Date(date);
    const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const h = d.getHours();
    const pj = project ? `; project=${String(project).replace(/[;,)\r\n]+/g, ' ').trim()}` : '';
    return `- ${ds}, ${pad(h % 12 || 12)}:${pad(d.getMinutes())} ${h >= 12 ? 'PM' : 'AM'}: 5-hour ${clamp(fiveHour)}%, weekly ${clamp(weekly)}%${pj}`;
  }

  // High-round warning: latest 5-hour reading above 80% or older than 2 hours (or none at all).
  function highWarning(latest, nowMs) {
    if (!latest) return 'No usage number has been logged yet.';
    if (latest.fiveHour > 80) return `Your last 5-hour reading was ${latest.fiveHour}%, which is high.`;
    if (!latest.hasTime || nowMs - latest.t > 2 * 3600 * 1000) return 'Your last usage number is more than 2 hours old.';
    return '';
  }

  function selfTest() {
    const f = [];
    const a = parseLine('- 2026-12-16, 02:15 AM: 5-hour 7%, weekly 1% on Max, after R5. Script estimate $0.63');
    if (!a || a.fiveHour !== 7 || a.weekly !== 1 || !a.hasTime || a.label !== 'R5' || a.cost !== 0.63 || a.plan !== 'Max') f.push('new style: ' + JSON.stringify(a));
    const b = parseLine('- 2026-12-16 at 01:05 PM: 5-hour 9%, weekly 2%');
    if (!b || new Date(b.t).getHours() !== 13) f.push('old at style');
    const c = parseLine('- 2026-12-16, before R2: 5-hour 63%, weekly 79%.');
    if (!c || c.hasTime || c.fiveHour !== 63) f.push('no time');
    if (parseLine('- nothing') !== null || parseLine('') !== null) f.push('unparsable');
    const hub = '# x\n## Usage log\nintro\n- 2026-12-16, 02:00 AM: 5-hour 7%, weekly 1%\n- 2026-12-16, 01:00 AM: 5-hour 5%, weekly 1%\n## Next\n- 2026-12-17, 01:00 AM: 5-hour 1%, weekly 1%\n';
    const all = parseAll([hub, 'no section']);
    if (all.length !== 2 || all[0].fiveHour !== 5) f.push('parseAll sorted/section');
    const s = buildSeries([{ t: 0, fiveHour: 1, weekly: 1 }, { t: 3600e3, fiveHour: 2, weekly: 1 }, { t: 20 * 3600e3, fiveHour: 3, weekly: 2 }]);
    if (s.five.length !== 2 || s.five[0].length !== 2 || s.weekly.length !== 2) f.push('gap split');
    const e = buildSeries([]);
    if (!e.empty || e.five.length !== 0 || e.latest !== null) f.push('empty');
    const B = 15 * 60e3, bk = bucketPoints([{ t: 1, fiveHour: 1, weekly: 1, est: true }, { t: 2, fiveHour: 2, weekly: 1, est: true }, { t: 3, fiveHour: 5, weekly: 2 }, { t: 4, fiveHour: 6, weekly: 2, est: true }, { t: B + 1, fiveHour: 9, weekly: 3, est: true }], B);
    if (bk.length !== 2 || bk[0].fiveHour !== 5 || bk[0].est || bk[0].runs !== 4 || bk[1].fiveHour !== 9) f.push('bucket: ' + JSON.stringify(bk));
    const bl = bucketPoints([{ t: 1, fiveHour: 1, weekly: 1, est: true }, { t: 2, fiveHour: 2, weekly: 1, est: true }], B);
    if (bl.length !== 1 || bl[0].fiveHour !== 2) f.push('bucket latest wins');
    const line = formatUsageLine(new Date('2026-12-17T13:05:00'), 120, -4.4);
    if (line !== '- 2026-12-17, 01:05 PM: 5-hour 100%, weekly 0%') f.push('format: ' + line);
    const back = parseLine(line);
    if (!back || back.fiveHour !== 100 || new Date(back.t).getHours() !== 13) f.push('roundtrip');
    if (!formatUsageLine(new Date('2026-12-17T00:09:00'), 1, 1).includes('12:09 AM')) f.push('midnight');
    const pj = parseLine(formatUsageLine(new Date('2026-12-17T13:05:00'), 5, 6, 'Clip N Farm'));
    if (!pj || pj.project !== 'Clip N Farm' || pj.fiveHour !== 5 || parseLine(line).project !== '') f.push('project field');
    const now = new Date('2026-12-17T14:00:00').getTime();
    if (!highWarning(null, now)) f.push('warn none');
    if (!highWarning({ fiveHour: 85, hasTime: true, t: now }, now)) f.push('warn high');
    if (!highWarning({ fiveHour: 10, hasTime: true, t: now - 3 * 3600e3 }, now)) f.push('warn old');
    if (highWarning({ fiveHour: 10, hasTime: true, t: now - 600e3 }, now)) f.push('warn ok');
    return f;
  }

  const U = { parseLine, parseAll, buildSeries, bucketPoints, formatUsageLine, highWarning, clamp, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
  else window.UsageLog = U;
})();
