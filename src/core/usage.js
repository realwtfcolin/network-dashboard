'use strict';
// Read-only usage meters: parses Colin's reported lines from the hub's "## Usage log" section.
// Works in Node and in the renderer (window.Usage).
(function () {
  const LINE = /^-\s*(\d{4}-\d{2}-\d{2}),\s*(?:(\d{1,2}):(\d{2})\s*([AP]M)\b)?[^:]*:\s*5-hour\s+(\d+(?:\.\d+)?)%,\s*weekly\s+(\d+(?:\.\d+)?)%/i;
  const OLD_MS = 2 * 3600 * 1000;

  function parseUsageLine(text) {
    const m = LINE.exec(String(text || '').trim());
    if (!m) return null;
    let time = null;
    if (m[2]) {
      let h = Number(m[2]) % 12;
      if (m[4].toUpperCase() === 'PM') h += 12;
      time = String(h).padStart(2, '0') + ':' + m[3];
    }
    const s = String(text);
    const pm = /Plan:\s*([^,.\r\n]+)/i.exec(s) || /\bon\s+([A-Za-z][\w-]*)/.exec(s.slice(m[0].length));
    const plan = pm ? pm[1].trim() || null : null;
    return { fiveHour: Number(m[5]), weekly: Number(m[6]), date: m[1], time, plan };
  }

  function latestUsage(hubText) {
    const t = String(hubText || '');
    const i = t.search(/^##\s+Usage log\s*$/im);
    if (i < 0) return null;
    let last = null, plan = null;
    for (const ln of t.slice(i).split(/\r?\n/).slice(1)) {
      if (/^##\s/.test(ln)) break;
      const u = parseUsageLine(ln);
      if (u) { if (u.plan) plan = u.plan; last = u; }
    }
    if (last) last = Object.assign({}, last, { plan });
    return last;
  }

  const color = (p) => (p > 80 ? '#e5484d' : p >= 60 ? '#f5c542' : '#4cc38a');

  function usageView(u, nowMs) {
    if (!u) return { five: 0, week: 0, color5: '#6b6880', colorWeek: '#6b6880', old: true, tooltip: 'Usage: not reported', planLabel: '', label: 'Usage: not reported' };
    let old = true, ago = '', hhmm = u.date;
    if (u.time) {
      const stamp = new Date(u.date + 'T' + u.time + ':00').getTime();
      const age = nowMs - stamp;
      old = !(age <= OLD_MS);
      const min = Math.max(0, Math.round(age / 60000));
      ago = min < 60 ? `about ${min} min ago` : `about ${Math.round(min / 60)} h ago`;
      const h = Number(u.time.slice(0, 2));
      hhmm = String(h % 12 || 12).padStart(2, '0') + ':' + u.time.slice(3) + ' ' + (h >= 12 ? 'PM' : 'AM');
    }
    return {
      five: u.fiveHour, week: u.weekly, color5: color(u.fiveHour), colorWeek: color(u.weekly), old,
      planLabel: u.plan || '',
      tooltip: `${u.plan ? 'Plan: ' + u.plan + '. ' : ''}Reported by Colin at ${hhmm}${ago ? ' (' + ago + ')' : ''}. Claude cannot read live usage.`,
      label: `5h ${u.fiveHour}% · Week ${u.weekly}%${old ? ' (old)' : ''}`,
    };
  }

  function selfTest() {
    const f = [];
    const a = parseUsageLine('- 2026-12-16, 02:15 AM: 5-hour 7%, weekly 1% on Max, after R5');
    if (!a || a.fiveHour !== 7 || a.weekly !== 1 || a.time !== '02:15') f.push('with time');
    const b = parseUsageLine('- 2026-12-16, before R2: 5-hour 63%, weekly 79%.');
    if (!b || b.fiveHour !== 63 || b.weekly !== 79 || b.time !== null) f.push('without time');
    const c = parseUsageLine('- 2026-12-16, 01:05 PM: 5-hour 9%, weekly 2%');
    if (!c || c.time !== '13:05') f.push('pm');
    if (parseUsageLine('- nothing here') !== null) f.push('unparsable');
    const hub = '# x\n## Usage log\nintro\n- 2026-12-16, before R2: 5-hour 63%, weekly 79%.\n- 2026-12-16, 02:15 AM: 5-hour 7%, weekly 1% on Max\n## Next\n- 2026-12-17, 01:00 AM: 5-hour 1%, weekly 1%\n';
    const l = latestUsage(hub);
    if (!l || l.fiveHour !== 7) f.push('latest');
    if (latestUsage('# no log') !== null || latestUsage('## Usage log\nnone\n') !== null) f.push('no section or line');
    const now = new Date('2026-12-16T03:00:00').getTime();
    const v = usageView(a, now);
    if (v.old || v.color5 !== '#4cc38a') f.push('fresh view');
    if (!usageView(a, now + 3 * 3600e3).old) f.push('old after 2h');
    if (!usageView(b, now).old) f.push('no time is old');
    if (usageView({ fiveHour: 60, weekly: 80, date: 'd', time: null }, now).color5 !== '#f5c542' || usageView({ fiveHour: 81, weekly: 81, date: 'd', time: null }, now).colorWeek !== '#e5484d') f.push('colors');
    if (usageView(null, now).label !== 'Usage: not reported') f.push('null label');
    const p1 = parseUsageLine('- 2026-12-16, 02:15 AM: 5-hour 7%, weekly 1%, Plan: Max, after R5');
    if (!p1 || p1.plan !== 'Max') f.push('Plan: line');
    if (!a || a.plan !== 'Max') f.push('on Max line');
    if (b.plan !== null) f.push('no plan null');
    const h2 = '## Usage log\n- 2026-12-16, 01:00 AM: 5-hour 1%, weekly 1%, Plan: Pro.\n- 2026-12-16, 02:00 AM: 5-hour 2%, weekly 1%\n';
    const l2 = latestUsage(h2);
    if (!l2 || l2.fiveHour !== 2 || l2.plan !== 'Pro') f.push('plan carried');
    const l3 = latestUsage('## Usage log\n- 2026-12-16, 02:00 AM: 5-hour 2%, weekly 1%\n');
    if (!l3 || l3.plan !== null || usageView(l3, now).planLabel !== '') f.push('no plan label');
    if (usageView(l2, now).planLabel !== 'Pro' || !/^Plan: Pro\./.test(usageView(l2, now).tooltip)) f.push('plan tooltip');
    return f;
  }

  const U = { parseUsageLine, latestUsage, usageView, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
  else window.Usage = U;
})();
