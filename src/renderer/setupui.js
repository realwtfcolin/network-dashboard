'use strict';
// Start button, setup check chip and Setup panel (renderer side). All text via textContent.
const SetupUI = (() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let back = null, rows = [];

  const chip = () => {
    const bad = !checked ? null : rows.some((r) => !r.ok) || gitRows.some((r) => !r.ok) || (window.ObsUI && ObsUI.info().cls !== 'connected');
    const c = $('checkIcon');
    c.className = 'checkIcon ' + (bad === null ? 'wait' : bad ? 'warn' : 'ok');
    c.textContent = bad === null ? '' : bad ? '!' : '✔';
  };
  let checked = false, gitRows = [], gitDone = false, setupDone = false, projRows = []; // projRows: display only, never feed the gate
  // V1.0.23 gate: runs stay locked until every check has finished and none failed (amber warnings do not block).
  let gateState = Gate.gate(null, false);
  function regate() {
    const done = setupDone && gitDone;
    const checks = rows.map(Gate.fromRow).concat(gitRows.map((g) => ({ id: g.id, label: g.label, level: g.level, text: g.detail })));
    gateState = Gate.gate(checks, done);
    document.dispatchEvent(new CustomEvent('gate:change'));
  }
  async function check() {
    setupDone = false; gitDone = false; gitRows = []; regate();
    const a = window.api.setupCheck().then((r) => {
      rows = r && r.ok ? r.rows : [{ id: 'err', label: 'Setup check failed', ok: false, detail: (r && r.error) || '' }];
      checked = true; setupDone = true; chip(); regate(); if (back) draw(false);
    });
    const b = window.api.setupGit().then((r) => {
      const f = r && r.ok ? r.facts : { installed: false };
      gitRows = Gate.gitChecks(f).map((c) => ({ id: 'git:' + c.id, label: c.label, level: c.level, ok: c.level === 'ok', detail: c.text }));
      gitDone = true; regate(); if (back) draw(false);
    }).catch(() => { gitRows = [{ id: 'git:err', label: 'Git check', level: 'fail', ok: false, detail: 'could not run' }]; gitDone = true; regate(); });
    const c = window.api.setupProjGit().then((r) => {
      projRows = r && r.ok ? SetupView.projectGitRows(r.list) : [];
      if (back) draw(false);
    }).catch(() => { projRows = []; });
    await Promise.all([a, b, c]);
  }
  // V1.0.29-3: help panel only; it never runs anything.
  function showHelp(r) {
    const hp = FixHelp.help(r);
    const hb = h('div', 'backdrop', h('div', 'modal setupHelp'));
    const m = hb.firstChild;
    const shut = () => { hb.remove(); document.removeEventListener('keydown', hk, true); };
    const hk = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
    hb.addEventListener('mousedown', (e) => { if (e.target === hb) shut(); });
    document.addEventListener('keydown', hk, true);
    m.append(h('h3', null, hp.title));
    if (hp.intro) m.append(h('div', null, hp.intro));
    if (hp.steps.length) { const ol = h('ol'); for (const s of hp.steps) ol.append(h('li', null, s)); m.append(ol); }
    if (hp.command) m.append(h('pre', 'helpCmd', hp.command));
    const row = h('div', 'modalBtns');
    if (hp.command) { const cb = btn('Copy', async () => { try { await navigator.clipboard.writeText(hp.command); cb.textContent = 'Copied'; } catch { cb.textContent = 'Copy failed'; } }); row.append(cb); }
    if (hp.dir) row.append(btn('Open folder', () => window.api.openFolder(hp.dir)));
    row.append(btn('Close', shut));
    m.append(row);
    document.body.append(hb);
  }
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  function close() { if (back) { back.remove(); back = null; document.removeEventListener('keydown', onKey, true); } }
  const btn = (t, fn) => { const b = h('button', null, t); b.addEventListener('click', fn); return b; };

  async function fix(r) {
    const name = r.id.slice(5);
    const ok = await RunUI.confirmModal('Install packages?', [h('div', null, `Run "npm install" in the ${name} project folder.`)], 'Install');
    if (!ok) return;
    RunUI.openConsole(); RunUI.addLine(`> npm install: ${name}`);
    const res = await window.api.setupFix(name);
    if (!res.ok) RunUI.addLine('Could not start: ' + res.error);
    close();
  }
  const MARK = { ok: '✔', warn: '⚠', wait: '•', fail: '✖' };
  const stateOf = (r, busy) => (busy ? 'wait' : r.level ? r.level : r.id === 'err' ? 'fail' : r.ok ? 'ok' : 'warn');
  function draw(busy, pop) {
    if (!back) return;
    const box = back.firstChild; box.textContent = '';
    const all = rows.concat(gitRows, projRows);
    if (window.ObsUI) { const o = ObsUI.info(); all.push({ id: 'obsidian', label: 'Obsidian', ok: o.cls === 'connected', detail: o.text }); }
    const pr = SetupView.progress(all);
    const ready = !busy && rows.length > 0 && rows.every((r) => r.ok) && gateState.unlocked;
    const top = busy ? ['wait', 'Checking'] : ready ? ['ok', 'Ready'] : ['warn', 'Needs attention'];
    box.classList.add('setupCard');
    box.append(h('h3', null, 'Setup'), h('div', 'setupStatus ' + top[0], h('span', 'setupDot'), h('b', null, top[1])), h('div', 'setupProg muted', busy ? 'Checking...' : pr.text));
    const tree = h('div', 'setupTree setupColsRow');
    box.append(tree);
    const rowEl = (r) => {
      const st = stateOf(r, busy);
      const row = h('div', 'setupRow',
        h('span', 'setupBox ' + st + (pop && !busy ? ' pop' : ''), MARK[st]),
        h('div', 'setupTxt', h('b', null, r.label), h('span', 'muted', r.detail)));
      if (!busy && r.fix === 'npm-install') row.append(iconBtn('Fix', ICON.wrench, () => fix(r)));
      if (!busy && r.dir) row.append(iconBtn('Open folder', ICON.folder, () => window.api.openFolder(r.dir)));
      if (!busy && r.id === 'obsidian' && window.ObsUI) { const ob = btn(ObsUI.actionLabel(), () => ObsUI.connect()); ob.disabled = ObsUI.isBusy(); row.append(ob); }
      if (!busy && st !== 'ok' && st !== 'wait') { const hb = btn('How to fix', () => showHelp(r)); hb.className = 'fixHelpBtn'; row.append(hb); }
      return row;
    };
    const count = (p) => (busy ? '' : `${p.children.filter((c) => SetupView.rowState(c) === 'ok').length}/${p.children.length}`);
    const head = (p, arrow) => { const ps = busy ? 'wait' : p.state; return h('div', 'setupParent', ...(arrow ? [arrow] : []), h('span', 'setupBox big ' + ps + (pop && !busy ? ' pop' : ''), MARK[ps]), h('b', null, p.name), h('span', 'muted', count(p))); };
    for (const s of SetupView.buildTree(all)) {
      const col = h('div', 'setupColumn');
      tree.append(col);
      col.append(head(s));
      if (s.kind === 'flat') { const flat = h('div', 'setupFlat'); for (const r of s.children) flat.append(rowEl(r)); col.append(flat); continue; }
      const list = h('div', 'setupProjects');
      col.append(list);
      for (const p of s.projects) {
        const shut = folded.has(p.name);
        const kids = h('div', 'setupKids');
        kids.hidden = shut;
        const arrow = h('button', 'treeArrow' + (shut ? ' shut' : ''), '▾');
        arrow.setAttribute('aria-label', 'Fold or unfold ' + p.name); arrow.setAttribute('aria-expanded', String(!shut));
        arrow.addEventListener('click', () => { const sh = !folded.has(p.name); if (sh) folded.add(p.name); else folded.delete(p.name); kids.hidden = sh; arrow.classList.toggle('shut', sh); arrow.setAttribute('aria-expanded', String(!sh)); });
        list.append(head(p, arrow), kids);
        for (const r of p.children) kids.append(rowEl(r));
      }
    }
    const bar = h('div', 'setupBar');
    const acts = [
      ["Open Claude in Colin's Dome", ICON.claude, () => window.api.openClaude()], ['Copy startup prompt', ICON.copy, () => window.api.copyPrompt()],
      ['Open vault folder', ICON.folder, () => window.api.openVault()], ['Open in Obsidian', ICON.book, () => window.api.openObsidian()],
    ].map(([t, d, fn]) => { const b = iconBtn(t, d, fn); b.disabled = !ready; return b; });
    const clean = iconBtn('Clean old reports', ICON.trash, cleanReports); clean.disabled = !ready; acts.push(clean);
    const re = iconBtn('Re-check', ICON.redo, async () => { re.classList.add('spin'); draw(true); await check(); draw(false, true); });
    if (busy) re.classList.add('spin');
    bar.append(...acts, h('span', 'setupDivider'), re, iconBtn('Close', ICON.close, close));
    box.append(bar);
  }
  // V1.2.62-3: dry-run list first, then a confirm card; only the user's own click runs the real delete.
  async function cleanReports() {
    const r = await window.api.cleanReports(false);
    if (!r || !r.ok) { await RunUI.confirmModal('Clean old reports', [h('div', null, 'Could not check: ' + ((r && r.error) || 'unknown error'))], 'OK'); return; }
    const list = r.result.list || [];
    if (!list.length) { await RunUI.confirmModal('Clean old reports', [h('div', null, 'Nothing to clean: no old archived Round Reports qualify.')], 'OK'); return; }
    const total = Math.round(list.reduce((s, x) => s + (x.size || 0), 0) / 1024);
    const ul = h('div', 'muted'); for (const x of list.slice(0, 15)) ul.append(h('div', null, `${x.rel} (${x.ageDays} d)`));
    if (list.length > 15) ul.append(h('div', null, `…and ${list.length - 15} more`));
    const ok = await RunUI.confirmModal('Delete old reports?', [h('div', null, `${list.length} old archived Round Reports, ${total} KB, will be deleted for good. Each is logged in Deleted Log.`), ul], 'Delete');
    if (!ok) return;
    const d = await window.api.cleanReports(true);
    await RunUI.confirmModal('Clean old reports', [h('div', null, d && d.ok ? `Deleted ${d.result.deleted} old reports. Log: Deleted Log.` : 'Delete failed: ' + ((d && d.error) || 'unknown error'))], 'OK');
  }
  const folded = new Set();
  const ICON = {
    wrench: 'M14.7 6.3a4 4 0 0 0-5 5L3 18l3 3 6.7-6.7a4 4 0 0 0 5-5l-2.4 2.4-2.6-.6-.6-2.6z',
    folder: 'M3 6h6l2 2h10v11H3z', copy: 'M8 8h12v12H8zM4 4h12v2M4 4v12h2', book: 'M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM8 20v-3',
    trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', claude: 'M4 5h16v11H9l-5 4z', redo: 'M20 5v5h-5M20 10a8 8 0 1 0 1 5', close: 'M6 6l12 12M18 6L6 18',
  };
  function iconBtn(tip, d, fn) {
    const b = h('button', 'iconBtn');
    const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p); b.append(s);
    b.title = tip; b.setAttribute('aria-label', tip); b.addEventListener('click', fn);
    return b;
  }
  async function open() {
    close();
    back = h('div', 'backdrop', h('div', 'modal'));
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    draw(true);
    await check(); draw(false, true);
  }
  $('checkBtn').addEventListener('click', open);
  // Called by ObsUI when its state changes: repaint the icon and, if open, the popup.
  const repaint = () => { chip(); if (back) draw(false); };
  // V1.2.6: open the pop-up once at start, after the first checks load (not if already open).
  Promise.resolve(check()).catch(() => {}).then(() => { if (!back) open(); });
  return { open, check, repaint, gate: () => gateState };
})();
window.SetupUI = SetupUI;   // audit 2026-12-18: obsui.js reads window.SetupUI to repaint the check icon (a top-level const is not a window property)
