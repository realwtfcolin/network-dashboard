'use strict';
// V1.5.2-2: which handoff lines raise the "only you can do this" pop-up. Pure; works in Node and the new UI.
// A line counts when it is Open, `to Colin` and marked `needs Colin`. Chain lines to the Debugger or the Project Manager
// (hop 1 and 2) never carry that mark, so they never trigger it. Each line is shown once per open (dismissed keys are kept
// by the caller); nothing here approves, closes or hides a line.
(function (root) {
  const keyOf = (x) => [x.date, x.from, x.to, x.type, x.text].join('|');   // same key as ownerinbox.js keyOf
  const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const isColinLine = (x) => !!x && x.status === 'open' && !!x.needsColin && /^colin$/i.test(one(x.to)) && !/\bhop \d+\/\d+\b/.test(String(x.text || ''));

  // What the pop-up shows for one line: round, item ids and the need in plain words (Hand step, else Asking you to).
  function describe(x, projects) {
    const t = one(x.text), sum = one(x.summary || t.split(/Title:/)[0].replace(/^In short:\s*/i, ''));
    const rm = /\((V\d[\d.]*)\)/.exec(t);
    const ids = [...new Set((sum.match(/V\d[\d.]*-\d+/g) || []))];
    const hand = /Hand step:\s*(.*?)\s*(?:needs Colin\.?)?$/i.exec(t);
    const ask = (x.ask && x.ask.ask) || (/Asking you to:\s*(.*?)(?:\s+Suggested decision:|\s+Details:|$)/i.exec(t) || [])[1] || '';
    const names = (projects || []).filter(Boolean).sort((a, b) => b.length - a.length);
    return { key: keyOf(x), project: names.find((n) => t.includes(n)) || '', round: rm ? rm[1] : '', ids, need: one((hand && hand[1]) || ask || sum).replace(/\.$/, '').slice(0, 300) };
  }
  // Lines to show now: not dismissed (dismissed = Set of keys).
  function pending(handoffs, dismissed, projects) {
    const seen = new Set(), out = [];
    for (const x of Array.isArray(handoffs) ? handoffs : []) {
      if (!isColinLine(x)) continue;
      const d = describe(x, projects);
      if ((dismissed && dismissed.has(d.key)) || seen.has(d.key)) continue;
      seen.add(d.key); out.push(d);
    }
    return out;
  }

  function selfTest() {
    const f = [];
    const base = { date: '2026-12-20', status: 'open', type: 'change' };
    const hop = { ...base, from: 'Builder', to: 'Debugger', text: 'In short: V9-1 parked; hop 1/2. Title: Parked item needs you (V9) Details: x' };
    const hop2 = { ...base, from: 'Debugger', to: 'Project Manager', text: 'In short: V9-1 needs a split; hop 2/2. Title: Parked item needs you (V9) Details: x' };
    const col = { ...base, from: 'Project Manager', to: 'Colin', needsColin: true, text: 'In short: V9-1 is still parked after the Debugger and the Project Manager (V9). Title: Parked item needs you (V9) Asking you to: sign in. Details: x Hand step: sign in to the site. needs Colin' };
    if (pending([hop, hop2], new Set()).length) f.push('hop line raised the pop-up');
    if (pending([{ ...col, needsColin: false }], new Set()).length || pending([{ ...col, status: 'done' }], new Set()).length) f.push('closed or unmarked line raised it');
    const p = pending([hop, col, col], new Set(), ['Network Dashboard']);
    if (p.length !== 1 || p[0].round !== 'V9' || p[0].ids.join() !== 'V9-1' || p[0].need !== 'sign in to the site') f.push('needs-Colin line not shown once with its text: ' + JSON.stringify(p));
    if (pending([col], new Set([p[0].key])).length) f.push('dismissed line shown again');
    return f;
  }

  const api = { keyOf, isColinLine, describe, pending, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ColinNotice = api;
})(typeof window !== 'undefined' ? window : globalThis);
