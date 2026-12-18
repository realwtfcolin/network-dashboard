'use strict';
// Reports tab: lists a project's Round Reports with an Open button each. Vault text goes in via textContent only.
const ReportsUI = (() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const PAGE = 10;
  let projects = [], current = null, errMsg = '', shown = PAGE;

  async function render() {
    const box = $('paneReports');
    box.replaceChildren();
    if (!projects.length) { box.append(h('div', 'muted', 'No projects found.')); return; }
    if (!projects.some((p) => p.name === current)) current = projects[0].name;
    const head = h('div', 'repHead');
    const sel = h('select', 'repSel');
    sel.setAttribute('aria-label', 'Project');
    for (const p of projects) { const o = h('option', null, p.name); o.value = p.name; if (p.name === current) o.selected = true; sel.append(o); }
    sel.addEventListener('change', () => { current = sel.value; errMsg = ''; shown = PAGE; render(); });
    const folder = h('button', null, 'Open folder');
    folder.addEventListener('click', () => window.api.openReports(current));
    head.append(h('h2', null, 'Reports'), sel, folder);
    box.append(head);
    if (errMsg) box.append(h('div', 'repErr', errMsg));
    const name = current;
    const r = await window.api.listReports(name);
    if (name !== current) return; // project switched while loading
    if (!r || !r.ok) { box.append(h('div', 'repErr', (r && r.error) || 'Could not list reports.')); return; }
    if (!r.reports.length) { box.append(h('div', 'muted', 'No reports yet for ' + name + '.')); return; }
    for (const x of r.reports.slice(0, shown)) {
      const row = h('div', 'repRow');
      const top = h('div', 'repTop');
      top.append(h('span', 'repWhen', x.stamp), h('span', 'repRound', Roundid.roundLabel(x.round, r.rounds)),
        h('span', 'repBadge ' + (x.ok ? 'ok' : 'bad'), x.ok ? 'OK' : 'STOPPED'), h('span', 'muted', ...(window.Money ? Money.nodes(x.cost ? 'cost ' + x.cost : '', document, 'cost') : [x.cost || ''])));
      const open = h('button', 'repOpen', 'Open');
      open.addEventListener('click', async () => {
        const res = await window.api.openReport(name, x.file);
        if (res && res.ok && res.note && window.RunUI && RunUI.addLine && !window.__obsNoteShown) { window.__obsNoteShown = true; RunUI.addLine(res.note); }
        if (!res || !res.ok) {
          errMsg = 'Could not open report: ' + ((res && res.error) || 'unknown error');
          if (window.RunUI && RunUI.addLine) RunUI.addLine(errMsg);
          render();
        }
      });
      top.append(open);
      if (x.problem && window.RunUI && RunUI.sendReport) {
        const send = h('button', 'repOpen', 'Send report');
        send.title = 'Send this failure to Claude to look at';
        send.addEventListener('click', () => RunUI.sendReport(name, x.file));
        top.append(send);
      }
      if (x.debug && window.RunUI && RunUI.fixWithDebugger) {
        const dbg = h('button', 'repOpen', 'Fix with Debugger');
        dbg.title = 'Queue a General task for the Debugger to fix this report (costs usage)';
        dbg.addEventListener('click', () => RunUI.fixWithDebugger(name, x.file));
        top.append(dbg);
      }
      row.title = x.summary || '(no result line)'; // one line per report; the full result sentence is the tooltip
      row.append(top);
      box.append(row);
    }
    if (r.reports.length > shown) {
      const more = h('button', 'repOpen', `Show more (${r.reports.length - shown} older)`);
      more.addEventListener('click', () => { shown += PAGE; render(); });
      box.append(more);
    }
  }

  function show(name) {
    if (name && name !== current) shown = PAGE;
    if (name) current = name;
    errMsg = '';
    HandoffsUI.showTab('reports');
    render();
  }

  function setData(d) { projects = (d.projects || []).filter((p) => !p.general); if (!$('paneReports').hidden) render(); }

  return { show, setData, render };
})();
