'use strict';
// Obsidian connection state (renderer). Polls every 5 s while the window is visible.
// The state is shown as a row in the Check status popup (setupui.js); connect() is its action.
const ObsUI = (() => {
  const TEXT = { connected: 'Obsidian connected', 'not-open': 'Obsidian: vault not open', closed: 'Obsidian not running' };
  let state = 'closed', connecting = false;

  const info = () => ({ cls: state, text: TEXT[state] || 'Obsidian: unknown' });
  const actionLabel = () => (connecting ? 'Connecting...' : state === 'connected' ? 'Reopen vault' : 'Connect');
  const isBusy = () => connecting;
  const paint = () => { if (window.SetupUI && SetupUI.repaint) SetupUI.repaint(); };
  async function refresh() {
    const prev = state;
    try { const r = await window.api.obsidianStatus(); if (r && r.state) state = r.state; } catch {}
    if (state !== prev) paint();
    return state;
  }
  async function connect() {
    if (connecting) return;
    connecting = true; paint();
    await window.api.openObsidian();
    let ok = false;
    for (let i = 0; i < 15 && !ok; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      ok = (await refresh()) === 'connected';
    }
    connecting = false; paint();
    if (window.RunUI && RunUI.addLine) RunUI.addLine(ok ? 'Obsidian connected.' : 'Could not connect: open Obsidian yourself and choose the vault.');
  }
  function init() {
    refresh().then(paint);
    setInterval(() => { if (!document.hidden && !connecting) refresh(); }, 5000);
  }
  return { init, info, refresh, connect, actionLabel, isBusy };
})();
