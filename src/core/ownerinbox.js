'use strict';
// Owner Inbox helper: every Open handoff marked `needs Colin` (any `to` value). Pure; works in Node and the renderer.
(function (root) {
  // V1.5.28-1: only real decisions reach the Inbox. A blocker only Colin can clear always counts; a finished-run
  // follow-up (passed or note-only report, ui:build, screenshots, "CURRENT ROUND left at ...") never does.
  const BLOCKER = /\bblocked\b|\bis (?:still )?parked\b|missing approval|needs (?:your )?approval|can(?:not|'t) (?:be )?fix|build (?:fails|failed|is broken)|pause file|safeguard|sign in/i;
  const FOLLOWUP = /ui:build|screenshot|CURRENT ROUND (?:left|stays) at|until those checks|\b(?:round|run) (?:is )?(?:finished|done|passed)\b|finished (?:round|run)|\breport (?:passed|is OK)\b|note-only|passed with a note|listening check|window check/i;
  const isOpenColin = (x) => !!x && x.status === 'open' && !!x.needsColin;
  function isDecision(x) {
    if (!isOpenColin(x)) return false;
    const t = String(x.text || '');
    if (BLOCKER.test(t)) return true;
    if (FOLLOWUP.test(t)) return false;
    const a = x.ask || {};
    return !!a.ask || (!!a.title && /Suggested decision:\s*(?:Approve|Decline)\b/i.test(t));
  }
  // V1.5.28-3: open needs-Colin lines that are not decisions: quiet "needs checks" follow-ups.
  const followUps = (handoffs) => (handoffs || []).filter((x) => isOpenColin(x) && !isDecision(x));
  const names = (x, name) => { const n = String(name || '').toLowerCase(); return !!n && (String(x.text).toLowerCase().includes(n) || x.from === name || x.to === name); };
  const checksFor = (handoffs, name) => followUps(handoffs).filter((x) => names(x, name));
  function ownerItems(handoffs) {
    const items = (handoffs || []).filter(isDecision).map((x) => ({
      from: x.from, summary: x.summary || x.text, ask: (x.ask && x.ask.ask) || null,
      title: (x.ask && x.ask.title) || null, decision: (x.ask && x.ask.decision) || 'Decline', reason: (x.ask && x.ask.reason) || null, details: x.details || x.text, handoff: x,
    }));
    return { items, count: items.length };
  }
  // True when the handoff text names the project (for the small dot on a project card).
  function forProject(handoffs, name) {
    const n = String(name || '').toLowerCase();
    return !!n && ownerItems(handoffs).items.some((i) => String(i.handoff.text).toLowerCase().includes(n) || i.handoff.from === name || i.handoff.to === name);
  }
  const waitingFor = (handoffs, name) => { const n = String(name || '').toLowerCase(); return !n ? 0 : ownerItems(handoffs).items.filter((i) => String(i.handoff.text).toLowerCase().includes(n) || i.handoff.from === name || i.handoff.to === name).length; };
  const keyOf =(x) => [x.date, x.from, x.to, x.type, x.text].join('|');
  function ageText(date, now) {
    const d = Date.parse(date + 'T00:00:00'), n = now ? +now : Date.now();
    if (isNaN(d)) return '';
    const days = Math.floor((n - d) / 86400000);
    if (days <= 0) return 'today';
    return days === 1 ? '1d ago' : days + 'd ago';
  }
  // Mailbox grouping: waiting (decisions only, newest first). V1.5.28-1: no approved / declined history any more
  // (it stays in Handoffs.md and the Admin History tab); `handled` is kept empty so old callers do not break.
  function groupInbox(handoffs, readSet, now) {
    const read = readSet || new Set();
    const hs = (handoffs || []).filter(Boolean).map((x, i) => ({ x, i }));
    const newest = (a, b) => (a.x.date < b.x.date ? 1 : a.x.date > b.x.date ? -1 : b.i - a.i);
    const waiting = hs.filter(({ x }) => isDecision(x)).sort(newest).map(({ x }) => ({
      title: (x.ask && x.ask.title) || String(x.summary || x.text || '').split(/\s+/).slice(0, 8).join(' '), from: x.from, age: ageText(x.date, now), unread: !read.has(keyOf(x)), handoff: x }));
    return { waiting, handled: [], moreCount: 0 };
  }
  // Next planned rounds (after CURRENT ROUND) by version and name only.
  function comingUp(tweaksText) {
    const t = String(tweaksText || '');
    const cur = (t.match(/CURRENT ROUND:\s*([^\s*]+)/) || [])[1];
    const out = [];
    let past = !cur || /^none$/i.test(cur);
    for (const line of t.split('\n')) {
      const m = line.match(/^##\s+([VR][\w.]*?)(?::|\s-)\s*(.+)$/);
      if (!m) continue;
      if (!past) { if (m[1] === cur) past = true; continue; }
      out.push({ version: m[1], name: m[2].trim() });
    }
    return out.slice(0, 5);
  }
  // Folder counts for the inbox window.
  const folderCounts = (g, upCount) => ({ waiting: (g.waiting || []).length, up: upCount || 0, earlier: (g.handled || []).length + (g.moreCount || 0) });
  // Window width: about 1.5 x the old 520px by default, or the saved one; never wider than the app window.
  function clampWidth(saved, appWidth) {
    const max = Math.max(320, (appWidth || 1200) - 40), want = saved > 0 ? saved : 780;
    return Math.max(Math.min(want, max), Math.min(560, max));
  }
  function selfTest() {
    const f = [];
    const fc = folderCounts({ waiting: [1, 2], handled: [1], moreCount: 3 }, 4);
    if (fc.waiting !== 2 || fc.up !== 4 || fc.earlier !== 4) f.push('folderCounts');
    if (clampWidth(0, 1200) !== 780 || clampWidth(2000, 1000) !== 960 || clampWidth(300, 1200) !== 560) f.push('clampWidth');
    const mk = (o) => ({ date: '2026-12-17', from: 'A', to: 'B', type: 'change', text: 't', status: 'open', needsColin: false, ...o });
    const ak = { ask: 'pick one' };
    const hs0 = [mk({ needsColin: true, text: 'w1', date: '2026-12-15', ask: ak }), mk({ needsColin: true, text: 'w2', date: '2026-12-16', ask: ak }),
      mk({ text: 'APPROVED by Colin 2026-12-16. Colin says: ok' }), mk({ status: 'done', date: '2026-12-14', text: 'x Declined by Colin 2026-12-14. Colin says: no', needsColin: true, ask: ak }), mk({ status: 'done', text: 'plain', date: '2026-12-10' }), mk({ text: 'other' })];
    const g = groupInbox(hs0, new Set([keyOf(hs0[0])]), Date.parse('2026-12-17T10:00:00'));
    if (g.waiting.length !== 2 || g.waiting[0].handoff.text !== 'w2' || !g.waiting[0].unread || g.waiting[1].unread) f.push('waiting grouping/unread');
    if (g.waiting[0].age !== '1d ago') f.push('age');
    // V1.5.28-5: approved and declined never appear in the Overview group; no Earlier history.
    if (g.handled.length || g.moreCount || g.waiting.some((w) => /APPROVED|Declined/.test(w.handoff.text))) f.push('approved or declined in the Overview group');
    const fin = mk({ needsColin: true, to: 'Colin', text: 'In short: V9 finished; build OK. Title: Round done (V9) Asking you to: run `npm run ui:build` and take screenshots. CURRENT ROUND left at V9 until those checks. needs Colin', ask: { ask: 'run ui:build', title: 'Round done (V9)' } });
    const rep = mk({ needsColin: true, text: 'Round Report passed with a note. needs Colin' });
    const dec = mk({ needsColin: true, text: 'Title: Pick a speech engine Suggested decision: Approve - cheaper. needs Colin', ask: { title: 'Pick a speech engine', decision: 'Approve' } });
    const blk = mk({ needsColin: true, text: 'The build failed and the Builder cannot fix it. needs Colin' });
    const pau = mk({ needsColin: true, text: 'Runs stopped: the pause file is set. needs Colin' });
    if (isDecision(fin) || isDecision(rep)) f.push('finished-round follow-up counted as a decision');
    if (!isDecision(hs0[0]) || !isDecision(dec)) f.push('ask or title+decision not a decision');
    if (!isDecision(blk) || !isDecision(pau)) f.push('blocker not a decision');
    if (isDecision({ ...dec, status: 'done' }) || isDecision({ ...dec, needsColin: false })) f.push('closed or unmarked line is a decision');
    const mix = [fin, rep, dec, blk, pau, hs0[2], hs0[3]];
    const gm = groupInbox(mix, null), om = ownerItems(mix);
    if (om.count !== 3 || gm.waiting.length !== 3 || followUps(mix).length !== 2) f.push('counts');
    if (checksFor([{ ...fin, text: 'Network Dashboard ' + fin.text }], 'Network Dashboard').length !== 1 || checksFor([fin], 'Other').length) f.push('checksFor');
    const cu = comingUp('**CURRENT ROUND: V1.0.14**\n## V1.0.13: old\n## V1.0.14: Now\n## V1.0.15: Next one\n## V1.0.16: Later');
    if (cu.length !== 2 || cu[0].version !== 'V1.0.15' || cu[0].name !== 'Next one') f.push('comingUp');
    const hs = [{ status: 'open', needsColin: true, from: 'Builder', to: 'Project Manager', text: 'Network Dashboard x', summary: 's', ask: { ask: 'a', decision: 'Approve', reason: 'r' } },
      { status: 'open', needsColin: false, from: 'A', to: 'B', text: 'y' }, { status: 'done', needsColin: true, from: 'A', to: 'B', text: 'z' }];
    const r = ownerItems(hs);
    if (r.count !== 1 || r.items[0].ask !== 'a' || r.items[0].decision !== 'Approve') f.push('ownerItems');
    if (ownerItems(null).count !== 0) f.push('ownerItems null');
    // V1.2.58-4: the restored parked V1.2.57 line (to Colin, needs Colin, no APPROVED) is waiting in the Owner Inbox.
    const pk = { date: '2026-12-18', status: 'open', needsColin: true, from: 'Builder', to: 'Colin', type: 'finding', text: 'In short: V1.2.57-1 is parked. Title: Parked item needs you (V1.2.57) Details: x needs Colin', ask: { title: 'Parked item needs you (V1.2.57)' } };
    const pg = groupInbox([pk], null);
    if (ownerItems([pk]).count !== 1 || pg.waiting.length !== 1 || pg.waiting[0].title !== 'Parked item needs you (V1.2.57)' || pg.handled.length) f.push('restored parked line not in Owner Inbox');
    if (!forProject(hs, 'Network Dashboard') || forProject(hs, 'Other')) f.push('forProject');
    if (waitingFor(hs, 'Network Dashboard') !== 1 || waitingFor(hs, 'Other') !== 0) f.push('waitingFor');
    return f;
  }
  const api = { isDecision, followUps, checksFor, ownerItems, forProject, waitingFor, groupInbox, comingUp, folderCounts, clampWidth, keyOf, ageText, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OwnerInbox = api;
})(typeof window !== 'undefined' ? window : globalThis);
