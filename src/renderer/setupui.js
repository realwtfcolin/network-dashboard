'use strict';
// Start button, setup check chip and Setup panel (renderer side). All text via textContent.
const SetupUI = (() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let back = null, rows = [];

  const chip = () => {
    const bad = !checked ? null : rows.some((r) => !r.ok) || (window.ObsUI && ObsUI.info().cls !== 'connected');
    const c = $('checkIcon');
    c.className = 'checkIcon ' + (bad === null ? 'wait' : bad ? 'warn' : 'ok');
    c.textContent = bad === null ? '' : bad ? '!' : '✔';
  };
  let checked = false;
  async function check() {
    const r = await window.api.setupCheck();
    rows = r && r.ok ? r.rows : [{ id: 'err', label: 'Setup check failed', ok: false, detail: (r && r.error) || '' }];
    checked = true;
    chip();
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
  const stateOf = (r, busy) => (busy ? 'wait' : r.id === 'err' ? 'fail' : r.ok ? 'ok' : 'warn');
  function draw(busy, pop) {
    if (!back) return;
    const box = back.firstChild; box.textContent = '';
    const all = rows.slice();
    if (window.ObsUI) { const o = ObsUI.info(); all.push({ id: 'obsidian', label: 'Obsidian', ok: o.cls === 'connected', detail: o.text }); }
    const pr = SetupView.progress(all);
    box.classList.add('setupCard');
    box.append(h('h3', null, 'Setup'), h('div', 'setupProg muted', busy ? 'Checking...' : pr.text));
    for (const g of SetupView.groupChecks(all)) {
      box.append(h('div', 'setupGroup', g.name));
      for (const r of g.rows) {
        const st = stateOf(r, busy);
        const row = h('div', 'setupRow',
          h('span', 'setupBox ' + st + (pop && !busy ? ' pop' : ''), MARK[st]),
          h('div', 'setupTxt', h('b', null, r.label), h('span', 'muted', r.detail)));
        if (!busy && r.fix === 'npm-install') row.append(btn('Fix', () => fix(r)));
        if (!busy && r.id === 'obsidian' && window.ObsUI) { const ob = btn(ObsUI.actionLabel(), () => ObsUI.connect()); ob.disabled = ObsUI.isBusy(); row.append(ob); }
        box.append(row);
      }
    }
    if (!busy && rows.length && rows.every((r) => r.ok)) {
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
  check();
  return { open, check, repaint };
})();
