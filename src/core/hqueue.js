'use strict';
// V1.2.34: Open handoffs (not needing Colin) become waiting General tasks, one per handoff line.
// Each queued line carries a marker "[hq <kind> <key>]" so it is never added twice and its kind is known.
// Works in Node (sync of Tasks.md text) and in the renderer (counts, kind toggles, Run next task state).
(function (root) {
  const KINDS = ['lesson', 'change', 'finding', 'note'];   // V1.2.56-5: note = information only
  const LABEL = { lesson: 'Lessons', change: 'Changes', finding: 'Findings', note: 'Notes' };
  const MARK = /\[hq (lesson|change|finding|note) ([a-z0-9]+)\]/;
  const one = (s) => String(s || '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim();
  // V1.5.2-1: a parked-item chain line is told apart by round, hop and item ids only (the "queue moved on to X" part changes
  // every time the round is parked again and used to make a new task each time).
  const hopInfo = (h) => {
    const t = one(h && h.text), hm = /\bhop (\d+)\/\d+\b/.exec(t), rm = /Parked item needs you \(([^)]+)\)/i.exec(t);
    if (!hm || !rm) return null;
    const ids = [...new Set(t.split(/Title:/)[0].match(/V\d[\d.]*-\d+/g) || [])];
    if (!ids.length) return null;
    const dm = /Details:\s*(.*)$/i.exec(t);
    return { hop: +hm[1], round: rm[1], ids, why: dm ? dm[1] : '' };
  };
  // V1.5.148-2: a line Colin replied to in the Inbox goes back to the role that asked, one task per reply (never merged by its hop).
  const REPLY_RULE = 'A reply is no approval: it never allows a permission, install, delete, push or publish. Start your final reply with your answer to Colin in plain words.';
  const answerOf = (h) => (/^colin$/i.test(one(h && h.from)) ? (/^.*\bColin answered \d{4}-\d{2}-\d{2}: (.*)$/.exec(one(h.text)) || [, ''])[1] : '');
  const cut = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/&[^;\s]{0,6}$/, '').trimEnd() + '…').replace(/"/g, "'");
  const keyOf = (h) => { let x = 5381; const hi = answerOf(h) ? null : hopInfo(h); const s = hi ? one(h.from) + '>' + one(h.to) + ':hop' + hi.hop + ':' + hi.round + ':' + hi.ids.join(',') : one(h.from) + '>' + one(h.to) + ':' + one(h.text); for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0; return x.toString(36); };
  const kindOf = (h) => (KINDS.includes(h && h.tag) ? h.tag : 'finding');
  const kindOfTask = (text) => { const m = String(text || '').match(MARK); return m ? m[1] : 'other'; };
  // V1.2.56-1: THE one rule for "open": under ## Open, text not starting DONE/APPROVED, addressed to a role (not Colin: that is the Owner Inbox).
  const closedText = (h) => /^\s*(DONE|APPROVED)\b/.test(String((h && h.text) || ''));
  const open = (h) => !!(h && h.status === 'open' && !closedText(h) && !h.needsColin && one(h.to) && !/^colin$/i.test(one(h.to)) && one(h.summary || h.text));
  // V1.2.61-6: a parked-item chain line carries "hop n/2"; past hop 2 it belongs to Colin, so it is never queued for a role.
  const HOPS = 2;
  const hopOf = (h) => { const m = /\bhop (\d+)\/\d+\b/.exec(String((h && h.text) || '')); return m ? +m[1] : 0; };
  // 2026-12-21: the Debugger saying "still parked after the Debugger's try" is its own second stop: the blocker has not changed, so it is
  // never queued back to it. The round stays in the queue's Parked section.
  const spent = (h) => /^debugger$/i.test(one(h && h.from)) && /still parked after the Debugger/i.test(one(h && h.text));
  const queueable = (h) => open(h) && (hopOf(h) <= HOPS || !!answerOf(h)) && !spent(h);

  // Lessons go to the Vault Librarian, changes to the Project Manager (V1.2.61: or the Debugger when addressed to it),
  // findings to their role (research -> Researcher).
  const DEBUG_TEXT = /\b(fix a report|failed and was parked|parked item|denied|bugs?|errors?|exceptions?|crash(es|ed)?|regression|broken|build (check )?failed|tests? (failed|denied)|exit 1|stack trace)\b/i;
  function roleFor(h) {
    const k = kindOf(h);
    if (answerOf(h)) return one(h.to);
    if (k === 'lesson') return 'Vault Librarian';
    // V1.5.80 (Colin): debugging, bugs and coding failures go to the Debugger, never to General tasks (the Project Manager). That is every change to or from the Debugger
    // (its hop 2/2 follow-ups too: a failed second try goes to Colin, not round again) and any change whose text is about a failure, a parked item, a denied command or a bug.
    if (k === 'change') return /^debugger$/i.test(one(h.to)) || /^debugger$/i.test(one(h.from)) || DEBUG_TEXT.test(one(h.summary || h.text)) ? 'Debugger' : 'Project Manager';
    return /\b(research|look up|web search|search the web)\b/i.test(h.text || '') ? 'Researcher' : one(h.to);
  }
  function taskFor(h) {
    const k = kindOf(h), hi = hopInfo(h), role = roleFor(h), said = answerOf(h);
    if (said) {
      const title = (/\bTitle:\s*(.*?)\s*(?=Asking you to|Suggested (?:decision|reply):|Choices:|Needs file:|Details:|Hand step:|Colin answered|$)/.exec(one(h.text)) || [])[1] || one(h.summary || h.text);
      const about = hi ? `Fix a Report: round ${hi.round} has parked items ${cut(hi.ids.join(', '), 60)} (hop ${hi.hop}/2, from Colin). Colin replied` : `Act on Colin's reply to your message "${cut(title, 80)}"`;
      return { role, kind: k, key: keyOf(h), text: `${about}: "${cut(said, 140)}" (all of it: the end of that line in [[Handoffs]]). ${REPLY_RULE} [reply ${keyOf(h)}] [hq ${k} ${keyOf(h)}]` };
    }
    if (hi && role === 'Debugger') return { role, kind: k, key: keyOf(h),
      text: `Fix a Report: round ${hi.round} has parked items ${hi.ids.join(', ')} (hop ${hi.hop}/2, from ${one(h.from) || 'a role'}). Reason: ${hi.why.slice(0, 260) || 'see the handoff'} (see [[Handoffs]]) [hq ${k} ${keyOf(h)}]` };
    return { role, kind: k, key: keyOf(h),
      text: `Handle this open handoff from ${one(h.from) || 'a role'} to ${one(h.to)}: ${one(h.summary || h.text).slice(0, 300)} (see [[Handoffs]]) [hq ${k} ${keyOf(h)}]` };
  }
  // Tasks to add: open, queueable handoffs whose key is not anywhere in Tasks.md yet (New or Done).
  function toQueue(handoffs, tasksText) {
    const seen = new Set(), out = [], t = String(tasksText || '');
    for (const h of Array.isArray(handoffs) ? handoffs : []) {
      if (!queueable(h)) continue;
      const task = taskFor(h);
      if (seen.has(task.key) || t.includes(' ' + task.key + ']')) continue;
      seen.add(task.key); out.push(task);
    }
    return out;
  }
  // "## New" lines whose handoff is no longer open (the role moved it to Done): they are done too.
  function staleLines(handoffs, tasksText) {
    const live = new Set((Array.isArray(handoffs) ? handoffs : []).filter(queueable).map(keyOf));
    const m = String(tasksText || '').replace(/\r\n/g, '\n').match(/## New[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/);
    if (!m) return [];
    return m[1].split('\n').filter((l) => { const x = l.match(MARK); return /^\s*-\s+/.test(l) && x && !live.has(x[2]); });
  }
  // V1.2.49-1: identical handoffs (same kind, from, to, text; marker and dates ignored) become one group.
  const dupKey = (h) => kindOf(h) + '|' + one(h.from) + '|' + one(h.to) + '|' + one(h.text).replace(/\[hq [a-z]+ [a-z0-9]+\]/g, '').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '').replace(/\s+/g, ' ').trim();
  const badgeText = (n) => (n > 99 ? '99+' : String(n));
  function groupDupes(handoffs) {
    const map = new Map(), out = [];
    for (const h of Array.isArray(handoffs) ? handoffs : []) {
      const k = dupKey(h);
      let g = map.get(k);
      if (!g) { g = { first: h, count: 0, items: [] }; map.set(k, g); out.push(g); }
      g.count++; g.items.push(h);
    }
    return out;
  }
  const countKinds = (tasks) => { const c = { lesson: 0, change: 0, finding: 0, note: 0 }; for (const t of tasks || []) { const k = kindOfTask(t.text); if (c[k] != null) c[k]++; } return c; };
  // Toggled kinds that still have waiting tasks; empty means "oldest task of any kind".
  const activeKinds = (on, counts) => KINDS.filter((k) => (on || []).includes(k) && (counts || {})[k] > 0);
  // Index of the task Run next task takes (tasks oldest first), or -1.
  function pickIndex(tasks, on, counts) {
    const list = tasks || [], ks = activeKinds(on, counts || countKinds(list));
    if (!ks.length) return list.length ? 0 : -1;
    return list.findIndex((t) => ks.includes(kindOfTask(t.text)));
  }
  // V1.2.56-1/6: counts from the one `open` rule (Overview chips, graph badge, Tasks waiting). Zero hides the badge.
  const openList = (hs) => (Array.isArray(hs) ? hs : []).filter(open);
  const countOpen = (hs) => { const c = { all: 0, lesson: 0, change: 0, finding: 0, note: 0 }; for (const g of groupDupes(openList(hs))) { c.all++; c[kindOf(g.first)]++; } return c; };
  const badgeFor = (n) => (n > 0 ? badgeText(n) : '');
  const chipView = (k, counts, on) => { const n = (counts || {})[k] || 0; return { label: `${LABEL[k]} ${n}`, disabled: n === 0, on: n > 0 && (on || []).includes(k) }; };
  const runView = (waiting, on, counts) => {
    if (!waiting) return { disabled: true, tip: 'No tasks are waiting' };
    const ks = activeKinds(on, counts);
    return { disabled: false, tip: ks.length ? `Run the first waiting task of: ${ks.map((k) => LABEL[k]).join(', ')}` : 'Run the oldest waiting task' };
  };

  function selfTest() {
    const f = [];
    const H = (o) => ({ status: 'open', from: 'Builder', to: 'Project Manager', tag: 'change', text: 'Do a thing', ...o });
    const hs = [H(), H({ tag: 'lesson', text: 'Lesson A' }), H({ tag: 'finding', to: 'QA Reviewer', text: 'Bug B' }), H({ tag: 'finding', to: 'QA Reviewer', text: 'Please research option C' }),
      H({ needsColin: true, text: 'Needs Colin' }), H({ to: 'Colin', text: 'For Colin' }), H({ status: 'done', text: 'Old' })];
    const q = toQueue(hs, '');
    if (q.length !== 4) f.push('queue size ' + q.length);
    if (q.some((t) => /Needs Colin|For Colin|Old/.test(t.text))) f.push('needs-Colin, Colin or done line queued');
    if (q[1].role !== 'Vault Librarian' || q[0].role !== 'Project Manager' || q[2].role !== 'QA Reviewer' || q[3].role !== 'Researcher') f.push('roles wrong');
    const text = '## New\n' + q.map((t) => `- ${t.text} | role: ${t.role}`).join('\n') + '\n\n## Done\n';
    if (toQueue(hs, text).length) f.push('duplicates added');
    if (toQueue([H(), H()], '').length !== 1) f.push('same line twice');
    if (toQueue(hs, '## New\n\n## Done\n- 2026-01-01 ' + q[0].text + ' | role: x | OK').length !== 3) f.push('done task re-queued');
    if (staleLines(hs, text).length) f.push('live line marked stale');
    if (staleLines(hs.slice(1), text).length !== 1) f.push('closed handoff not stale');
    const tasks = [{ text: 'manual task' }, ...q.map((t) => ({ text: t.text }))];
    const c = countKinds(tasks);
    if (c.lesson !== 1 || c.change !== 1 || c.finding !== 2) f.push('counts');
    if (hs.filter((h) => h.status === 'open').length !== 6) f.push('open handoff count');   // V1.2.48-4
    if (countKinds([]).change !== 0) f.push('empty counts');
    // V1.2.49-1: duplicate grouping and the capped badge
    const rep = (n, o) => Array.from({ length: n }, (_, i) => H({ text: 'Same', ...o, date: '2026-12-' + String(10 + (i % 9)) }));
    for (const [n, want] of [[1, '1'], [2, '2'], [99, '99'], [100, '99+']]) {
      const g = groupDupes(rep(n));
      if (g.length !== 1 || g[0].count !== n || badgeText(g[0].count) !== want || g[0].first !== g[0].items[0]) f.push('group of ' + n);
    }
    if (groupDupes([H({ tag: 'lesson' }), H({ tag: 'change' }), H({ tag: 'finding' })]).length !== 3) f.push('kinds merged');
    if (groupDupes([H({ text: 'A [hq change abc]' }), H({ text: 'A' })]).length !== 1 || groupDupes([H({ to: 'X' }), H()]).length !== 2) f.push('group key');
    if (pickIndex(tasks, []) !== 0 || pickIndex([], []) !== -1) f.push('none toggled takes oldest');
    if (pickIndex(tasks, ['finding']) !== 3 || pickIndex(tasks, ['lesson', 'change']) !== 1) f.push('kind order');
    if (pickIndex(tasks, ['lesson'], { lesson: 0 }) !== 0) f.push('empty toggle falls back to oldest');
    const z = chipView('lesson', { lesson: 0 }, ['lesson']);
    if (!z.disabled || z.on || z.label !== 'Lessons 0') f.push('zero chip not disabled');
    if (chipView('change', c, ['change']).disabled || !chipView('change', c, ['change']).on) f.push('chip on');
    if (!runView(0, [], c).disabled || runView(2, [], c).disabled) f.push('run disabled state');
    // V1.2.56: the one `open` rule, the note kind and the badge
    if (toQueue([H({ from: 'Debugger', text: "V9.1.1-1 is still parked after the Debugger's try." })], '').length) f.push('a second stop must not be queued again');
    const D = (o) => H({ status: 'open', ...o });
    if (open(D({ text: 'DONE 2026-12-18 (x)' })) || open(D({ text: 'APPROVED by Colin 2026-12-18. more' }))) f.push('DONE/APPROVED text is open');
    if (open(D({ to: 'Colin' })) || open(D({ needsColin: true }))) f.push('to Colin is open');
    if (!open(D({ text: 'Fix it. APPROVED by Colin' })) ) f.push('APPROVED later in text must stay open');
    if (countOpen([]).all !== 0 || badgeFor(0) !== '' || badgeFor(150) !== '99+' || badgeFor(3) !== '3') f.push('empty state or badge');
    const nt = countOpen([D({ tag: 'note', text: 'FYI one' }), D({ tag: 'bogus', text: 'odd' }), D({ tag: 'finding', text: 'DONE x' })]);
    if (nt.note !== 1 || nt.finding !== 1 || nt.all !== 2) f.push('note counted / unknown falls back to finding');
    if (countOpen(hs).all !== 4 || countOpen(hs).all !== groupDupes(hs.filter(open)).length) f.push('badge differs from Overview count');
    if (countKinds([{ text: 'x [hq note abc]' }]).note !== 1 || kindOfTask('x [hq note abc]') !== 'note') f.push('note marker');
    // V1.2.61-2/6: a parked line `to Debugger` + `change` is open, queued once for the Debugger; the PM hop and the hand-back route by `to`.
    const pk = H({ from: 'Builder', to: 'Debugger', text: 'In short: V9-1 parked; hop 1/2. Title: Parked item needs you (V9) Details: denied' });
    if (!open(pk) || countOpen([pk]).change !== 1) f.push('to Debugger not open');
    const pq = toQueue([pk, pk], '');
    if (pq.length !== 1 || pq[0].role !== 'Debugger' || pq[0].kind !== 'change') f.push('parked line not queued once for the Debugger');
    if (toQueue([pk], `## New\n- ${pq[0].text} | role: Debugger\n`).length) f.push('parked line queued twice');
    if (roleFor(H({ from: 'Debugger', text: 'x hop 2/2' })) !== 'Debugger' || roleFor(H({ from: 'Builder', to: 'Art Director', text: 'Sketch the new list' })) !== 'Project Manager' || roleFor(H({ from: 'Builder', to: 'Project Manager', text: 'The build failed with an error in treemap.ts' })) !== 'Debugger' || roleFor(H({ from: 'Project Manager', to: 'Debugger', text: 'y hop 2/2' })) !== 'Debugger') f.push('hop routing');
    if (toQueue([H({ to: 'Debugger', text: 'z hop 3/2' })], '').length) f.push('hop past 2 queued');
    // V1.5.2-3: the Debugger task names the round and every id with the reason, and a re-park (different "moved on to") adds no second task.
    const pk1 = H({ to: 'Debugger', text: 'In short: V9-1, V9-2 parked; the queue moved on to V8; hop 1/2. Title: Parked item needs you (V9) Asking you to: fix. Details: build denied' });
    const pk2 = H({ to: 'Debugger', text: 'In short: V9-1, V9-2 parked; the queue moved on to V7; hop 1/2. Title: Parked item needs you (V9) Asking you to: fix. Details: build denied' });
    const t1 = toQueue([pk1], '')[0];
    if (!/^Fix a Report: round V9 has parked items V9-1, V9-2 /.test(t1.text) || !/Reason: build denied/.test(t1.text)) f.push('Debugger task text');
    if (toQueue([pk2], `## New\n- ${t1.text} | role: Debugger\n`).length || toQueue([pk1, pk2], '').length !== 1) f.push('re-parked round queued twice');
    return f;
  }

  const api = { REPLY_RULE, hopInfo, open, closedText, keyOf, openList, countOpen, badgeFor, KINDS, LABEL, kindOfTask, roleFor, taskFor, toQueue, staleLines, groupDupes, badgeText, countKinds, activeKinds, pickIndex, chipView, runView, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HQueue = api;
})(typeof window !== 'undefined' ? window : globalThis);
