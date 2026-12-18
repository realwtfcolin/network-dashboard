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
    box.classList.add('setupCard');
    box.append(h('h3', null, 'Setup'), h('div', 'setupProg muted', busy ? 'Checking...' : pr.text));
    const cols = h('div', 'setupCols');
    box.append(cols);
    for (const g of SetupView.groupChecks(all)) {
      const col = h('div', 'setupCol');
      cols.append(col);
      col.append(h('div', 'setupGroup', g.name));
      for (const r of g.rows) {
        const st = stateOf(r, busy);
        const row = h('div', 'setupRow',
          h('span', 'setupBox ' + st + (pop && !busy ? ' pop' : ''), MARK[st]),
          h('div', 'setupTxt', h('b', null, r.label), h('span', 'muted', r.detail)));
        if (!busy && r.fix === 'npm-install') row.append(btn('Fix', () => fix(r)));
        if (!busy && r.id === 'obsidian' && window.ObsUI) { const ob = btn(ObsUI.actionLabel(), () => ObsUI.connect()); ob.disabled = ObsUI.isBusy(); row.append(ob); }
        if (!busy && st !== 'ok' && st !== 'wait') { const hb = btn('How to fix', () => showHelp(r)); hb.className = 'fixHelpBtn'; row.append(hb); }
        col.append(row);
      }
    }
    if (!busy && rows.length && rows.every((r) => r.ok) && gateState.unlocked) {
      box.append(h('div', null, h('b', null, 'Ready')));
      box.append(h('div', 'modalBtns',
        btn("Open Claude in Colin's Dome", () => window.api.openClaude()), btn('Copy startup prompt', () => window.api.copyPrompt()),
        btn('Open vault folder', () => window.api.openVault()), btn('Open in Obsidian', () => window.api.openObsidian())));
    }
    box.append(h('div', 'modalBtns', btn('Re-check', async () => { draw(true); await check(); draw(false, true); }), btn('Close', close)));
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
