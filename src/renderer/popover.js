'use strict';
// Info pop-up for any graph node (agent, project, Colin). Built only from vault data, so new nodes work with no extra code.
// All text goes in via textContent.
const Popover = (() => {
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  const kv = (k, v) => h('div', 'kv', h('span', 'muted', k + ': '), v == null || v === '' ? '-' : String(v));
  let data = null, box = null, onPick = null;
  const MODEL_SYM = { haiku: '●', sonnet: '◆', opus: '★' };
  const EFFORT_BARS = { low: 1, medium: 2, high: 3 };

  function setData(d, pick) { data = d; if (pick) onPick = pick; }
  function close() {
    if (!box) return;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('mousedown', onOutside, true);
    box.remove(); box = null;
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  function onOutside(e) { if (box && !box.contains(e.target) && !e.target.closest('.backdrop')) close(); }

  function handoffList(list) {
    const wrap = h('div', 'popHandoffs');
    wrap.append(h('div', 'muted', `Open handoffs (${list.length})`));
    if (!list.length) wrap.append(h('div', 'muted', 'None.'));
    for (const x of list) wrap.append(Tags.card(x, data.config.COLORS, (a, b) => onPick && onPick(a, b)));
    return wrap;
  }
  const reportSentence = (p) => {
    const r = p.lastReportInfo;
    if (!r) return p.lastReport || 'No report yet.';
    return [r.round, r.result, r.time, r.cost != null && r.cost !== '' ? 'cost ' + r.cost : ''].filter(Boolean).join(' · ');
  };

  function body(n) {
    const d = n.data || {}, frag = [];
    const open = data.handoffs.filter((x) => x.status === 'open' && !(window.HQueue && HQueue.closedText(x)));
    if (n.type === 'agent') {
      const m = (d.model || '').toLowerCase(), e = (d.effort || '').toLowerCase();
      frag.push(kv('Purpose', d.purpose));
      frag.push(h('div', 'kv', h('span', 'muted', 'Model and effort: '), window.Chips.chip(n.id, m, e, null, true)));
      const row = (data.priorityTable || {})[n.id];
      if (row) {
        const line = h('div', 'kv', h('span', 'muted', 'Low / Medium / High: '));
        ['low', 'medium', 'high'].forEach((k, i) => { if (i) line.append(' · '); line.append(window.Chips.levelIcon(k), row[k] ? window.Chips.chip(`${n.id} (${k})`, row[k].model, row[k].effort) : '-'); });
        frag.push(line);
      }
      frag.push(kv('Skills', d.skills), kv('Hands off to', d.handsOffText));
      const w = window.Waiting && Waiting.byRole(data).get(n.id);
      if (w) {
        const wb = h('div', 'popHandoffs', h('div', 'muted', w.tip));
        for (const it of w.items) wb.append(h('div', 'kv', it));
        frag.push(wb);
      }
      if (n.id === 'Vault Librarian') {
        const les = open.filter((x) => x.to === n.id && x.tag === 'lesson');
        const box = h('div', 'popHandoffs', h('div', 'muted', `Open lessons for the Vault Librarian (${les.length})`));
        if (!les.length) box.append(h('div', 'muted', 'None.'));
        for (const x of les) box.append(h('div', 'kv', `${x.from}: ${String(x.summary || x.text || '').slice(0, 80)}`));
        frag.push(box);
      }
      frag.push(handoffList(open.filter((x) => x.from === n.id || x.to === n.id)));
    } else if (n.type === 'project' && d.general) {
      frag.push(kv('Status', d.running ? 'running' : d.paused ? 'paused' : 'idle'), kv('Tasks waiting', d.waiting));
      const lv = (data.priorities || {})[d.name] || 'auto';
      const pk = kv('Effort and model', lv[0].toUpperCase() + lv.slice(1)), pic = window.Chips.levelIcon(lv);
      if (pic) pk.append(' ', pic);
      frag.push(pk);
      for (const t of d.tasks || []) frag.push(h('div', 'kv', `Waiting: ${t.text} (${t.role})`));
      if (d.paused && d.pauseText) frag.push(kv('Pause note', d.pauseText.trim().slice(0, 300)));
      if (!(d.taskLog || []).length) frag.push(kv('Task log', 'NA'));
      for (const l of d.taskLog || []) frag.push(h('div', 'kv', `Log: ${l}`));
    } else if (n.type === 'project') {
      frag.push(kv('Round', String(d.roundNum || 'N/A').replace(/^Round:\s*/, '')), kv('Pending notes', String((d.inboxNew) || 0)), kv('Waiting on you', String(OwnerInbox.waitingFor(data.handoffs, d.name))), kv('Status', d.running ? 'running' : d.paused ? 'paused' : 'idle'));
      const lv = (data.priorities || {})[d.name] || 'auto';
      const pk2 = kv('Effort and model', lv === 'auto' && d.autoCaption ? d.autoCaption : lv[0].toUpperCase() + lv.slice(1)), pic2 = window.Chips.levelIcon(lv);
      if (pic2) pk2.append(' ', pic2);
      frag.push(pk2);
      if (window.RunUI) frag.push(RunUI.chipsFor(lv, d));
      if (window.RunUI && RunUI.canPub(d)) {
        if (d.deploy) frag.push(kv('Last deployed', d.deploy.lastDeployed || 'N/A'), kv('Rounds since deploy', d.deploy.roundsSince));
        const pb = h('button', 'popPublish', '🚀 Publish live');
        pb.disabled = !!(d.running || d.deploying || d.paused || RunUI.isRunning(d.name));
        pb.title = 'Build and publish this project (asks first)';
        pb.addEventListener('click', () => { close(); RunUI.publishLive(d); });
        frag.push(pb);
      }
      if (d.paused && d.pauseText) frag.push(kv('Pause note', d.pauseText.trim().slice(0, 300)));
      frag.push(kv('Last report', reportSentence(d)));
      frag.push(handoffList(open.filter((x) => x.from === n.id || x.to === n.id)));
    } else {
      const need = open.filter((x) => x.needsColin);
      frag.push(h('div', 'kv', `${need.length} handoff${need.length === 1 ? '' : 's'} need${need.length === 1 ? 's' : ''} your OK.`));
      const projs = data.projects.filter((p) => p.inboxNew > 0);
      for (const p of projs) frag.push(h('div', 'kv', `${p.name} has ${p.inboxNew} new pending change${p.inboxNew === 1 ? '' : 's'}.`));
      frag.push(handoffList(open.filter((x) => x.needsColin || x.from === n.id || x.to === n.id)));
    }
    return frag;
  }

  // rect: bounding rect of the clicked node element (viewport coordinates).
  function show(id, rect) {
    close();
    const n = id && data && data.nodes.find((x) => x.id === id);
    if (!n || !rect) return;
    const x = h('button', 'popX', '✕'); x.title = 'Close'; x.addEventListener('click', close);
    box = h('div', 'popover', x, h('h3', null, n.label), ...body(n));
    box.style.visibility = 'hidden';
    document.body.append(box);
    const bw = box.offsetWidth, bh = box.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    let left = rect.right + 12;
    if (left + bw > W - 8) left = rect.left - bw - 12;
    left = Math.max(8, Math.min(left, W - bw - 8));
    const top = Math.max(8, Math.min(rect.top + rect.height / 2 - bh / 2, H - bh - 8));
    box.style.left = left + 'px'; box.style.top = top + 'px'; box.style.visibility = '';
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onOutside, true);
  }
  return { setData, show, close };
})();
