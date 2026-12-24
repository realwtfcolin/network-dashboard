'use strict';
// V1.5.113: the Vault check's starts from the main process: the automatic run at the card's time every night (the new and
// the old screen), and the one manual run asked for while another run was going. State: settings.vaultAuto.
const fs = require('fs');
const path = require('path');
const bus = require('./services/bus');
const runner = require('./core/runner');
const VC = require('./core/vaultcheck');
const Nightly = require('./core/nightly');
const { paths } = require('./core/vault');
const vaultstore = require('./services/vaultstore');

const EVERY_MS = 30000, GT = 'General tasks vault';   // V1.5.136-1: the Vault check's own run slot
let ctx = null;

const lane = () => {
  const v = vaultstore.loadVault(ctx.getVault()), gt = (v.projects || []).find((p) => p.general) || {};
  return { v, gt, busy: runner.busy(GT) || !!gt.slots?.vault };
};
function five() {   // the latest 5-hour reading, only while its window has not reset
  try {
    const j = JSON.parse(fs.readFileSync(path.join(paths(ctx.getVault()).BRAIN, 'notes', 'usage-live.json'), 'utf8'));
    return j.fiveResets > Date.now() ? Number(j.five) : null;
  } catch { return null; }
}
const save = (patch) => ctx.store.update((s) => ({ ...s, vaultAuto: { ...(s.vaultAuto || {}), ...patch } }));

function start() {
  const q = VC.queueRun(path.join(paths(ctx.getVault()).BRAIN, 'notes', 'Tasks.md'));
  if (!q.ok) return q;
  vaultstore.invalidate();
  return ctx.runs.start({ project: GT, dryRun: false, level: 'auto', kinds: [], role: VC.ROLE, queue: 'vault' });
}

function tick() {
  try {
    if (!ctx || !ctx.getVault()) return;
    const set = ctx.store.read() || {}, st = set.vaultAuto || {}, { v, gt, busy } = lane();
    if (st.manual && !busy) { save({ manual: false }); start(); return; }
    const running = busy || (v.projects || []).some((p) => !p.general && p.running);
    const r = VC.autoStep({ now: Date.now(), settings: set.nightly, st, running, paused: !!gt.paused, five: five() });
    if (JSON.stringify(r.st) !== JSON.stringify(st)) save(r.st);
    if (!r.run) return;
    const res = start();
    if (!res || !res.ok) save({ skip: { night: Nightly.lastStart(Date.now(), Nightly.clean(set.nightly)), why: 'could not start: ' + ((res && res.error) || 'unknown') } });
  } catch { /* try again next tick */ }
}

/** Run now while a run is going: remember one more run. -> true when it was kept for later. */
function laterIfBusy() {
  if (!ctx || !lane().busy) return false;
  save({ manual: true });
  return true;
}

function register(getVault, store, runs) {
  ctx = { getVault, store, runs };
  setInterval(tick, EVERY_MS).unref();
  setTimeout(tick, 15000).unref();
  bus.on('run:exit', () => { setTimeout(tick, 1500).unref(); });
}

module.exports = { register, laterIfBusy };
