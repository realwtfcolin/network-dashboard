'use strict';
// V1.3.17: runs the nightly UI check once per night, in the same 02:00 to 05:00 window as the Vault Librarian pass
// (src/core/nightly.js). Model-free: it only starts `node Claude/Automation/ui-check.mjs --handoff`, which skips by
// itself (exit 3) while a run, a Stop request or a pause file exists; a skipped night is tried again 10 minutes later.
const { spawn } = require('child_process');
const path = require('path');
const Nightly = require('./core/nightly');

const EVERY_MS = 10 * 60000;
let timer = null, busy = false;

function register(getVault, store) {
  const tick = () => {
    const vault = getVault();
    if (busy || !vault) return;
    const st = store.read() || {}, last = st.lastUiCheck || null, now = Date.now();
    const s = Nightly.clean(st.nightly);
    if (!s.enabled || !Nightly.inWindow(now, s) || Nightly.ranThisNight(now, s, last)) return;
    busy = true;
    const done = (code) => {
      busy = false;
      if (code !== 3) { try { store.update((x) => ({ ...x, lastUiCheck: Date.now() })); } catch { /* try again next tick */ } }
    };
    try {
      const child = spawn(process.execPath, [path.join('Claude', 'Automation', 'ui-check.mjs'), '--handoff'], {
        cwd: vault, windowsHide: true, stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      });
      child.on('error', () => done(1));
      child.on('close', done);
    } catch { done(1); }
  };
  timer = setInterval(tick, EVERY_MS);
  if (timer.unref) timer.unref();
  setTimeout(tick, 60000).unref();
}

module.exports = { register };
