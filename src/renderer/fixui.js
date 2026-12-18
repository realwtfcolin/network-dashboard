'use strict';
// "Fix this issue" pop-up: Approve or Decline a handoff that needs Colin's OK. Text via textContent only.
const FixUI = (() => {
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let data = null, onDone = null, back = null;

  const pending = () => (data ? data.handoffs.filter((x) => x.status === 'open' && x.needsColin) : []);
  const same = (a, b) => a.date === b.date && a.from === b.from && a.to === b.to && a.type === b.type && a.text === b.text;
  function setData(d, done) { data = d; if (done) onDone = done; }

  function close() { if (back) { document.removeEventListener('keydown', onKey, true); back.remove(); back = null; } }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }

  // x: the handoff to show first (default: the first pending one).
  // No x: the mailbox list. With x: that one item's card (auto pop-up, clicks on Overview cards).
  let viaBox = false;
  function open(x) {
    const list = pending();
    if (x && !list.length) return;
    close();
    back = h('div', 'backdrop');
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    if (!x) { viaBox = true; folder = 'waiting'; picked = null; mailbox(); return; }
    viaBox = false;
    markRead(x);
    draw(list, Math.max(0, list.findIndex((y) => same(x, y))));
  }

  const readSet = () => { try { return new Set(JSON.parse(localStorage.getItem('inboxRead') || '[]')); } catch (_) { return new Set(); } };
  function saveRead(s) { try { localStorage.setItem('inboxRead', JSON.stringify([...s].slice(-300))); } catch (_) { /* ignore */ } }
  function markRead(x) { const s = readSet(); s.add(OwnerInbox.keyOf(x)); saveRead(s); }

  // Email-style Owner Inbox: folders | message list | reading pane.
  let folder = 'waiting', picked = null;
  const FOLDERS = { waiting: ['Waiting on you', 'Things that need your OK before work can go on.'], up: ['Planned next', 'Rounds planned after the current one. They may need you later.'], earlier: ['Earlier', 'Things you already approved or declined.'] };
  function mailbox() {
    if (!back) return;
    const g = OwnerInbox.groupInbox(data.handoffs, readSet());
    const up = [];
    for (const p of data.projects || []) for (const u of p.upcoming || []) up.push({ title: `${u.version}: ${u.name}`, from: p.name, preview: 'Planned round' });
    const counts = OwnerInbox.folderCounts(g, up.length);
    const preview = (s) => String(s || '').replace(/\s+/g, ' ').split(' ').slice(0, 14).join(' ');
    const colors = data.config.COLORS;
    const dot = (from) => { const d = h('span', 'roleDot'); d.style.background = (colors.role && colors.role[from]) || '#8aa'; d.title = from; return d; };
    const pane = h('div', 'inPane'), list = h('div', 'inList');
    const rowFor = (cls, d, onGo, key) => {
      const r = h('div', 'inRow2 ' + cls + (picked === key ? ' sel' : ''), d.lead, h('div', 'inMid', h('div', 'inTitle2' + (d.unread ? ' unread' : ''), d.title), h('div', 'muted inPrev', d.preview)), h('span', 'muted inWhen', d.when));
      r.tabIndex = 0;
      const go = () => { picked = key; onGo(); mailbox(); };
      r.addEventListener('click', go); r.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      return r;
    };
    let rows = [], empty = 'Nothing here.';
    if (folder === 'waiting') {
      empty = 'Nothing is waiting on you.';
      // V1.2.49-2: identical waiting items are one row with a count badge (newest first, so the first of a group is its newest).
      rows = HQueue.groupDupes(g.waiting.map((w) => w.handoff)).map((gr) => ({ w: g.waiting.find((w) => w.handoff === gr.first), n: gr.count })).map(({ w, n }) => Tags.addCount(rowFor('', { lead: h('span', 'inDot' + (w.unread ? ' unread' : '')), unread: w.unread, title: w.title, preview: `${w.from}: ${preview(w.handoff.summary || w.handoff.text)}`, when: w.age }, () => markRead(w.handoff), OwnerInbox.keyOf(w.handoff)), n));
    } else if (folder === 'earlier') {
      empty = 'Nothing yet.';
      rows = g.handled.map((w) => rowFor('handled', { lead: h('span', 'inChip ' + w.status.toLowerCase(), w.status), title: w.title, preview: w.note ? `Your note: ${w.note}` : preview(w.handoff.summary || w.handoff.text), when: w.date }, () => {}, OwnerInbox.keyOf(w.handoff)));
    } else {
      empty = 'No later rounds are planned.';
      rows = up.map((u, k) => rowFor('', { lead: h('span', 'inDot'), title: u.title, preview: u.from, when: '' }, () => {}, 'up' + k));
    }
    list.append(...(rows.length ? rows : [h('div', 'muted inEmpty', empty)]));
    if (folder === 'earlier' && g.moreCount) list.append(h('div', 'muted inMore', `See full list in Handoffs.md (${g.moreCount} more)`));
    // Reading pane
    const sel = folder === 'waiting' ? g.waiting.find((w) => OwnerInbox.keyOf(w.handoff) === picked) : folder === 'earlier' ? g.handled.find((w) => OwnerInbox.keyOf(w.handoff) === picked) : null;
    if (sel && folder === 'waiting') paneOpen(pane, sel.handoff);
    else if (sel) { const x = sel.handoff; pane.append(h('h3', null, sel.title), h('div', 'tagRow', h('span', 'inChip ' + sel.status.toLowerCase(), sel.status)), h('div', 'muted', `From ${x.from} · ${sel.date}`), h('div', 'fixSummary', x.summary || x.text), sel.note ? h('div', null, `Your note: ${sel.note}`) : null); }
    else pane.append(h('div', 'muted inEmpty', folder === 'up' ? 'These rounds are planned only. Nothing to do yet.' : 'Pick a message to read it here.'));
    const folders = h('div', 'inFolders');
    for (const k of ['waiting', 'up', 'earlier']) {
      const f = h('div', 'inFolder' + (folder === k ? ' sel' : ''), h('span', null, FOLDERS[k][0]), h('span', 'inCount', String(counts[k])));
      f.tabIndex = 0; f.title = FOLDERS[k][1];
      const go = () => { folder = k; picked = null; mailbox(); };
      f.addEventListener('click', go); f.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      folders.append(f);
    }
    const markAll = h('a', 'inLink', 'Mark all as read');
    markAll.href = '#'; markAll.addEventListener('click', (e) => { e.preventDefault(); const s = readSet(); for (const w of g.waiting) s.add(OwnerInbox.keyOf(w.handoff)); saveRead(s); mailbox(); });
    const close2 = h('button', null, 'Close'); close2.addEventListener('click', close);
    const box = h('div', 'modal fixModal inboxBox', h('h3', null, 'Owner Inbox'),
      h('div', 'inBody', folders, h('div', 'inMidCol', h('div', 'inHead', h('b', null, FOLDERS[folder][0]), folder === 'waiting' && g.waiting.length ? markAll : null), h('div', 'muted inExplain', FOLDERS[folder][1]), list), pane),
      h('div', 'modalBtns', close2));
    box.style.width = OwnerInbox.clampWidth(Number(localStorage.getItem('inboxWidth')), window.innerWidth) + 'px';
    back.replaceChildren(box);
    if (window.ResizeObserver) { let first = true; new ResizeObserver(() => { if (first) { first = false; return; } try { localStorage.setItem('inboxWidth', String(Math.round(box.getBoundingClientRect().width))); } catch (_) { /* ignore */ } }).observe(box); }
  }

  // Reading pane for one waiting item: reasoning, suggested decision, note, Approve / Decline.
  function paneOpen(host, x) {
    const colors = data.config.COLORS;
    const p = parts(x, colors);
    const note = h('textarea', 'fixNote'); note.rows = 2; note.maxLength = 200; note.placeholder = 'Optional note for the Project Manager (max 200 characters)';
    const msg = h('div', 'fixMsg muted');
    const approve = h('button', 'resume', 'Approve'), decline = h('button', 'danger', 'Decline');
    const act = async (fn, word) => {
      approve.disabled = decline.disabled = true;
      const r = await fn(x, note.value);
      if (!r || !r.ok) { msg.textContent = (r && r.error) || 'Could not save.'; msg.classList.add('err'); approve.disabled = decline.disabled = false; return; }
      msg.classList.remove('err'); msg.textContent = word;
      if (onDone) onDone();
      setTimeout(() => { if (back) { picked = null; mailbox(); } }, 1200);
    };
    approve.addEventListener('click', () => act(window.api.approveHandoff, approvedMsg(x)));
    decline.addEventListener('click', () => act(window.api.declineHandoff, 'Declined. It was moved to Done.'));
    host.append(h('h3', null, p.title), h('div', 'tagRow', Tags.badge(colors.needs, 'needsTag')), p.typeRow, h('div', 'fixSummary', p.short), p.panel, note, msg, h('div', 'modalBtns', debugBtn(x), decline, approve));
  }

  // V1.2.59-3: when the item points at a Round Report, a `Fix with Debugger` button queues the Debugger (confirm first).
  function debugBtn(x) {
    if (!window.DebugFix || !window.RunUI || !RunUI.fixWithDebugger) return null;
    const ref = DebugFix.reportRef(`${x.text || ''} ${x.summary || ''}`, (data.projects || []).filter((p) => !p.general).map((p) => p.name));
    if (!ref) return null;
    const b = h('button', null, 'Fix with Debugger');
    b.title = 'Queue a General task for the Debugger to fix ' + ref.file.replace(/\.md$/, '') + ' (costs usage)';
    b.addEventListener('click', () => RunUI.fixWithDebugger(ref.project, ref.file));
    return b;
  }

  // V1.2.58-2: a `to Colin` finding or note stays with Colin (moved to Done); a change goes to the Project Manager.
  const approvedMsg = (x) => (/^colin$/i.test(String(x.to).trim()) && /^(finding|note)$/i.test(String(x.type).trim())
    ? 'Approved. It stays with you and was moved to Done.' : 'Approved. The Project Manager will apply it at the start of its next run.');

  // Shared content for one needs-your-OK item.
  function parts(x, colors) {
    const words = (s, n) => { const w = String(s || '').trim().split(/\s+/).filter(Boolean); return w.length > n ? w.slice(0, n).join(' ') + '…' : w.join(' '); };
    const sum = x.summary || x.text;
    const badge = () => Tags.badge(x.tag === 'other' ? { ...(colors.tag.other), label: String(x.type).toUpperCase() } : colors.tag[x.tag]);
    const kind = x.tag === 'other' ? String(x.type) : (colors.tag[x.tag].label || x.type);
    const who = h('span', 'roleDot'); who.style.background = (colors.role && colors.role[x.from]) || '#8aa'; who.title = x.from;
    return {
      title: (x.ask && x.ask.title) ? words(x.ask.title, 8) : words(sum, 8), short: words(sum, 25), badge,
      typeRow: h('div', 'fixRoute', badge(), who, `${String(kind).charAt(0).toUpperCase()}${String(kind).slice(1).toLowerCase()}, from ${x.from} to ${x.to}`),
      panel: h('div', 'decPanel ' + ((x.ask && x.ask.decision) === 'Approve' ? 'dp-approve' : 'dp-decline'), Tags.decisionBlock(x.ask)),
    };
  }

  // Handled items: the card without buttons.
  function drawReadOnly(w) {
    const x = w.handoff;
    const bk = h('button', null, 'Back'); bk.addEventListener('click', mailbox);
    back.replaceChildren(h('div', 'modal fixModal', h('h3', null, w.title), h('div', 'tagRow', h('span', 'inChip ' + w.status.toLowerCase(), w.status)),
      h('div', 'muted', `From ${x.from} · ${w.date}`), h('div', 'fixSummary', x.summary || x.text), w.note ? h('div', null, `Colin's note: ${w.note}`) : null, h('div', 'modalBtns', bk)));
    bk.focus();
  }

  function draw(list, i) {
    if (!list.length) { if (viaBox) mailbox(); else close(); return; }
    const x = list[i], colors = data.config.COLORS;
    const note = h('textarea', 'fixNote'); note.rows = 2; note.maxLength = 200; note.placeholder = 'Optional note for the Project Manager (max 200 characters)';
    const msg = h('div', 'fixMsg muted');
    const words = (s, n) => { const w = String(s || '').trim().split(/\s+/).filter(Boolean); return w.length > n ? w.slice(0, n).join(' ') + '…' : w.join(' '); };
    const sum = x.summary || x.text;
    const title = (x.ask && x.ask.title) ? words(x.ask.title, 8) : words(sum, 8);
    const short = words(sum, 25);
    const tags = h('div', 'tagRow', Tags.badge(colors.needs, 'needsTag'), Tags.badge(x.tag === 'other' ? { ...(colors.tag.other), label: String(x.type).toUpperCase() } : colors.tag[x.tag]));
    const nav = list.length > 1 ? h('div', 'modalBtns fixNav', h('span', 'muted', `${i + 1} of ${list.length}`)) : null;
    if (nav) {
      const prev = h('button', null, 'Previous'), next = h('button', null, 'Next');
      prev.addEventListener('click', () => draw(list, (i + list.length - 1) % list.length));
      next.addEventListener('click', () => draw(list, (i + 1) % list.length));
      nav.append(prev, next);
    }
    const approve = h('button', 'resume', 'Approve'), decline = h('button', 'danger', 'Decline'), cancel = h('button', null, 'Cancel');
    const act = async (fn, word) => {
      approve.disabled = decline.disabled = true;
      const r = await fn(x, note.value);
      if (!r || !r.ok) { msg.textContent = (r && r.error) || 'Could not save.'; msg.classList.add('err'); approve.disabled = decline.disabled = false; return; }
      msg.classList.remove('err'); msg.textContent = word;
      if (onDone) onDone();
      const rest = list.filter((_, k) => k !== i);
      setTimeout(() => { if (!back) return; if (rest.length) draw(rest, Math.min(i, rest.length - 1)); else if (viaBox) mailbox(); else close(); }, 1200);
    };
    approve.addEventListener('click', () => act(window.api.approveHandoff, approvedMsg(x)));
    decline.addEventListener('click', () => act(window.api.declineHandoff, 'Declined. It was moved to Done.'));
    cancel.textContent = viaBox ? 'Back' : 'Cancel';
    cancel.addEventListener('click', () => { if (viaBox) mailbox(); else close(); });
    const kind = x.tag === 'other' ? String(x.type) : (colors.tag[x.tag].label || x.type);
    const who = h('span', 'roleDot'); who.style.background = (colors.role && colors.role[x.from]) || '#8aa'; who.title = x.from;
    const typeRow = h('div', 'fixRoute', Tags.badge(x.tag === 'other' ? { ...(colors.tag.other), label: String(x.type).toUpperCase() } : colors.tag[x.tag]), who, `${String(kind).charAt(0).toUpperCase()}${String(kind).slice(1).toLowerCase()}, from ${x.from} to ${x.to}`);
    const panel = h('div', 'decPanel ' + ((x.ask && x.ask.decision) === 'Approve' ? 'dp-approve' : 'dp-decline'), Tags.decisionBlock(x.ask));
    const needsChip = h('div', 'tagRow', Tags.badge(colors.needs, 'needsTag'));
    const box = h('div', 'modal fixModal', h('h3', null, title), needsChip, typeRow, h('div', 'fixSummary', short), panel,
      note, msg, ...(nav ? [nav] : []), h('div', 'modalBtns', cancel, debugBtn(x), decline, approve));
    back.replaceChildren(box);
    cancel.focus();
  }

  // Auto pop-up: show each NEEDS YOUR OK line once per session; wait while another modal is open.
  const seen = new Set();
  let waitT = null;
  const key = (x) => [x.date, x.from, x.to, x.type, x.text].join('|');
  function autoOpen() {
    if (waitT) { clearTimeout(waitT); waitT = null; }
    const fresh = pending().filter((x) => !seen.has(key(x)));
    if (!fresh.length) return;
    const settings = document.getElementById('settingsModal');
    if (back || document.querySelector('.backdrop') || (settings && !settings.hidden)) { waitT = setTimeout(autoOpen, 1500); return; }
    for (const x of fresh) seen.add(key(x));
    open(fresh[0]);
    if (window.RunAlert) RunAlert.ding();
  }

  return { setData, open, autoOpen, pendingCount: () => pending().length };
})();
