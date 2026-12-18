'use strict';
// Left project list and right overview panel. All vault text goes in via textContent (never innerHTML).
const Panels = (() => {
  const h = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };
  const chip = (text, cls) => h('span', 'chip' + (cls ? ' ' + cls : ''), text);

  function renderLeft(data, sel, onPick) {
    const box = document.getElementById('projects');
    box.replaceChildren();
    if (!data.projects.length) box.append(h('div', 'muted', 'No projects found.'));
    let projWrap = null;
    for (const p of data.projects) {
      const dot = h('span', 'dot'); dot.style.background = p.color;
      const rnd = p.roundNum || 'Round: N/A';
      const row1 = h('div', 'cardRow1', dot, h('span', 'name', p.name));
      if (window.OwnerInbox && OwnerInbox.forProject(data.handoffs, p.name)) { const w = h('span', 'inboxDot'); w.title = 'Something here is waiting in the Owner Inbox'; row1.append(w); }
      const st = h('span', 'statusIco ' + (p.running ? 'on' : 'off'));
      st.setAttribute('role', 'img');
      const word = p.running ? 'Running' : (p.paused ? 'Paused: ' + (p.pauseText || 'paused') : 'Not running');
      st.title = word; st.setAttribute('aria-label', word);
      st.innerHTML = p.running
        ? '<svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="26 9"/></svg>'
        : '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.5h3v11H4zm5 0h3v11H9z" fill="currentColor"/></svg>';
      row1.append(st);
      let head;
      if (p.general) {
        const lastShort = String(p.lastTask || '').split(/\s*[(|.]\s*/)[0].trim(); const lastLabel = lastShort ? (lastShort.length > 40 ? lastShort.slice(0, 39).trimEnd() + '…' : lastShort) : 'N/A'; const last = chip('Last: ' + lastLabel, 'lastChip'); last.title = p.lastTask || 'No task has run yet';
        head = h('div', 'cardHead', row1, h('div', 'cardRow2', chip('Tasks waiting: ' + (p.waiting || 0)), last));
      } else {
        const pendShown = window.PendFx.shown(p.id, p.inboxNew || 0);
        const pcs = window.Queued.pendingChips({ inboxNew: pendShown }, OwnerInbox.waitingFor(data.handoffs, p.name));
        const pendChip = chip(pcs[0].text); pendChip.title = pcs[0].title;
        const waitChip = chip(pcs[1].text); waitChip.title = pcs[1].title;
        window.PendFx.apply(pendChip, p.id, pendShown);
        const full = rnd + ': ' + p.roundTitle;
        const rndChip = chip(p.roundTitle ? (full.length > 50 ? full.slice(0, 49).trimEnd() + '…' : full) : rnd);
        if (p.roundTitle) rndChip.title = full;
        const gv = p.gitVer || { version: 'N/A' };
        const verChip = chip('Version: ' + gv.version + (gv.dirty ? ' *' : ''), 'verChip' + (gv.dirty ? ' dirty' : ''));
        verChip.title = gv.dirty ? 'Uncommitted changes since ' + gv.version : 'Version from the latest git tag';
        const row2 = h('div', 'cardRow2', ...(!p.roundTitle && rnd === 'Round: N/A' ? [] : [rndChip]), pendChip, waitChip, verChip);   // V1.2.16: no "Round: N/A" tag
        head = h('div', 'cardHead', row1, row2);
        if (window.GhRow) head.append(window.GhRow.build(p));
        if (p.deploy) {
          const dp = p.deploy, many = dp.roundsSince >= 5;
          const last = chip('Last deployed: ' + (dp.lastDeployed || 'N/A'));
          const since = chip('Rounds since deploy: ' + dp.roundsSince, many ? 'warn' : '');
          since.title = many ? 'About 5 or more rounds since the last deploy: a good time to publish.' : 'Round Reports newer than the last Deploy Log line';
          head.append(h('div', 'cardRow2', last, since));
        }
      }
      const card = h('div', 'card' + (p.general ? ' general' : '') + (sel === p.id ? ' sel' : ''), head);
      if (p.general) card.style.borderLeft = '4px solid ' + p.color;
      if (api.decorate) api.decorate(card, p);
      card.addEventListener('click', () => onPick(p.id));
      (p.general ? box : (projWrap || box)).append(card);
      // V1.2.34-2: kind chips and the waiting list sit above the Run next task row.
      if (p.general && window.GtAdd) { const gb = GtAdd.build(data, () => { if (api.refresh) api.refresh(); }), rw = card.querySelector(':scope > .row'); if (rw) card.insertBefore(gb, rw); else card.append(gb); }
      if (p.general && window.NightlyUI) box.append(NightlyUI.build());
      if (p.general && data.projects.some((q) => !q.general)) {
        let folded = false;
        try { folded = localStorage.getItem('projFolded') === '1'; } catch (e) { /* ignore */ }
        const head3 = h('h3', 'projHead foldHead', (folded ? '▸ ' : '▾ ') + 'Projects');
        projWrap = h('div', 'projWrap'); projWrap.hidden = folded;
        const w = projWrap;
        head3.addEventListener('click', () => {
          w.hidden = !w.hidden;
          head3.textContent = (w.hidden ? '▸ ' : '▾ ') + 'Projects';
          try { localStorage.setItem('projFolded', w.hidden ? '1' : '0'); } catch (e) { /* ignore */ }
        });
        box.append(h('hr', 'projDivider'), head3, projWrap);
      }
    }
  }

  let filter = 'all';
  function renderRight(data, sel, onPick) {
    const box = document.getElementById('overview');
    box.replaceChildren();
    // V1.0.7: needs-Colin items live in the Owner Inbox (top bar); the Overview lists only the rest.
    // V1.2.49-2: identical handoffs show as one row with a count badge; the filter counts count each group once.
    const groups = HQueue.groupDupes(data.handoffs.filter((x) => x.status === 'open' && !x.needsColin));
    const open = groups.map((g) => g.first), countOf = new Map(groups.map((g) => [g.first, g.count]));
    const nb = document.getElementById('needBanner');
    nb.hidden = true; nb.replaceChildren();
    const nProj = data.projects.filter((p) => !p.general && p.name !== 'Central Information Network').length;
    const stat = (n, label) => h('div', 'ovStat', h('b', null, String(n)), h('span', null, label));
    box.append(h('h3', null, 'Overview'), h('div', 'ovStats', stat(data.agents.length, 'roles'), stat(nProj, 'projects')), h('div', 'muted', 'click a dot for its info'));
    box.append(h('h2', null, 'Open handoffs'));
    // Filter buttons with counts; the choice lives until the dashboard closes.
    const KINDS = [['all', 'All', 'handoffs'], ['lesson', 'Lessons', 'lessons'], ['change', 'Changes', 'changes'], ['finding', 'Findings', 'findings']];
    const bar = h('div', 'hFilters');
    for (const [k, label] of KINDS) {
      const cnt = k === 'all' ? open.length : open.filter((x) => x.tag === k).length;
      const b = h('button', k === filter ? 'on' : null);
      KindIcons.fill(b, k, cnt);
      b.title = `${label} ${cnt}`; b.setAttribute('aria-label', `${label} ${cnt}`);
      b.setAttribute('aria-pressed', String(k === filter));
      b.addEventListener('click', () => { filter = k; renderRight(data, sel, onPick); });
      bar.append(b);
    }
    box.append(bar);
    const shown = filter === 'all' ? open : open.filter((x) => x.tag === filter);
    if (!shown.length) box.append(h('div', 'muted', filter === 'all' ? 'None.' : `No ${KINDS.find((k) => k[0] === filter)[2]} waiting.`));
    for (const x of shown) {
      // V1.2.34-4: no per-handoff Run <Role> button; these lines queue as General tasks by themselves.
      box.append(Tags.addCount(Tags.card(x, data.config.COLORS, (a, b) => onPick(a, b)), countOf.get(x) || 1));
    }
  }

  const api = { renderLeft, renderRight, decorate: null };
  return api;
})();
