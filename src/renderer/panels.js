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
    for (const p of data.projects) {
      const dot = h('span', 'dot'); dot.style.background = p.color;
      const rnd = (!p.currentRound || /^none$/i.test(p.currentRound)) ? 'N/A' : p.currentRound;
      const row1 = h('div', 'cardRow1', dot, h('span', 'name', p.name));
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
        const last = chip('Last: ' + (p.lastTask || 'N/A'), 'lastChip'); last.title = p.lastTask || 'No task has run yet';
        head = h('div', 'cardHead', row1, h('div', 'cardRow2', chip('Tasks waiting: ' + (p.waiting || 0)), last));
      } else {
        const pendShown = window.PendFx.shown(p.id, p.inboxNew || 0);
        const pendChip = chip('Pending changes: ' + window.Queued.pendingText({ inboxNew: pendShown, queuedNew: p.queuedNew }));
        window.PendFx.apply(pendChip, p.id, pendShown);
        const row2 = h('div', 'cardRow2', chip('Round: ' + rnd), pendChip);
        head = h('div', 'cardHead', row1, row2);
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
      box.append(card);
    }
  }

  let filter = 'all';
  function renderRight(data, sel, onPick) {
    const box = document.getElementById('overview');
    box.replaceChildren();
    const open = data.handoffs.filter((x) => x.status === 'open').sort((a, b) => Number(b.needsColin) - Number(a.needsColin));
    const nb = document.getElementById('needBanner'), n = open.filter((x) => x.needsColin).length;
    nb.hidden = !n; nb.replaceChildren();
    if (n) {
      const go = h('button', 'bannerBtn', 'Review and approve');
      go.addEventListener('click', () => FixUI.open());
      const first = open.find((x) => x.needsColin);
      nb.append(h('div', 'bannerText', h('div', null, `${n} ${n === 1 ? 'thing needs' : 'things need'} your OK`), h('div', 'bannerSum', first.summary || first.text)), go);
    }
    box.append(h('h3', null, 'Overview'), h('div', 'muted', `${data.agents.length} agents · ${data.projects.length} projects · click a dot for its info`));
    box.append(h('h2', null, 'Open handoffs'));
    // Filter buttons with counts; the choice lives until the dashboard closes.
    const KINDS = [['all', 'All', 'handoffs'], ['lesson', 'Lessons', 'lessons'], ['change', 'Changes', 'changes'], ['finding', 'Findings', 'findings']];
    const bar = h('div', 'hFilters');
    for (const [k, label] of KINDS) {
      const cnt = k === 'all' ? open.length : open.filter((x) => x.tag === k).length;
      const b = h('button', k === filter ? 'on' : null, k === 'all' ? `All ${cnt}` : `${label} ${cnt}`);
      b.setAttribute('aria-pressed', String(k === filter));
      b.addEventListener('click', () => { filter = k; renderRight(data, sel, onPick); });
      bar.append(b);
    }
    box.append(bar);
    const shown = filter === 'all' ? open : open.filter((x) => x.tag === filter);
    if (!shown.length) box.append(h('div', 'muted', filter === 'all' ? 'None.' : `No ${KINDS.find((k) => k[0] === filter)[2]} waiting.`));
    for (const x of shown) {
      const card = Tags.card(x, data.config.COLORS, (a, b) => onPick(a, b));
      // R5z43: a role-addressed handoff can be handled right now through the General tasks run.
      if (window.HandoffRun && HandoffRun.handoffTask(x) && window.RunUI) {
        const ok = RunUI.canRunHandoff(x), b = h('button', 'runRoleBtn', `Run ${x.to}`);
        b.disabled = !ok;
        b.title = ok ? `Have ${x.to} handle this now` : 'A run is in progress';
        b.addEventListener('click', (e) => { e.stopPropagation(); RunUI.runHandoff(x); });
        card.append(b);
      }
      box.append(card);
    }
  }

  const api = { renderLeft, renderRight, decorate: null };
  return api;
})();
