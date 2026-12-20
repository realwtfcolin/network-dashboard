'use strict';
// V1.4.4: Projects tab queue list. Local window only (never remote). Nothing here starts a run.
//  queue:list  per project: CURRENT ROUND and the open rounds in file order (same rule the runner uses: parking.mjs).
//  queue:next  queue the next open round by setting CURRENT ROUND in TWEAKS.md (safe-write). Only when no round is queued and no run is going.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { paths } = require('./core/vault');
const { loadVault } = require('./services/vaultstore');
const { roundTitle } = require('./core/titles');

const MAX_ROWS = 6;
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });
const CUR_RE = /\*\*CURRENT ROUND:\s*([^*]+?)\s*\*\*/;
const isNone = (r) => !r || /^(none|n\/a|na)$/i.test(String(r).trim());

function tagsOf(dir) {
  try { return execFileSync('git', ['tag'], { cwd: dir, stdio: 'pipe', windowsHide: true }).toString().split(/\r?\n/).filter(Boolean); } catch { return []; }
}
const automation = async (v, file) => import(pathToFileURL(path.join(paths(v).AUTOMATION, file)).href);

// { current, rows: [{ id, title, open }] } for one TWEAKS.md text.
function queueOf(text, tags, pending) {
  const current = (CUR_RE.exec(text) || [, ''])[1].trim();
  const rows = pending(text, tags).slice(0, MAX_ROWS).map((r) => ({ id: r.id, title: roundTitle(text, r.id), open: r.open }));
  return { current: isNone(current) ? 'none' : current, rows };
}

function register(getVault, notifyChanged) {
  ipcMain.handle('queue:list', async () => {
    try {
      const v = getVault();
      if (!v) return { ok: true, items: {} };
      const { pendingRounds } = await automation(v, 'parking.mjs');
      const items = {};
      for (const p of loadVault(v).projects || []) {
        if (p.general || !p.dir) continue;
        try { items[p.name] = queueOf(fs.readFileSync(path.join(p.dir, 'TWEAKS.md'), 'utf8'), tagsOf(p.dir), pendingRounds); } catch { items[p.name] = { current: 'none', rows: [] }; }
      }
      return { ok: true, items };
    } catch (e) { return fail(e); }
  });

  ipcMain.handle('queue:next', async (_e, name) => {
    try {
      const v = getVault();
      const p = v && (loadVault(v).projects || []).find((x) => x.name === name && !x.general && x.dir);
      if (!p) throw new Error('Unknown project.');
      if (p.running) throw new Error('A run is going. Try again when it finishes.');
      const file = path.join(p.dir, 'TWEAKS.md');
      const text = fs.readFileSync(file, 'utf8');
      const { pendingRounds } = await automation(v, 'parking.mjs');
      const q = queueOf(text, tagsOf(p.dir), pendingRounds);
      if (q.current !== 'none') throw new Error(`${q.current} is already queued.`);
      if (!q.rows.length) throw new Error('No open round to queue.');
      const next = q.rows[0].id;
      const { safeWrite } = await automation(v, 'safe-write.mjs');
      const m = CUR_RE.exec(text);
      const r = safeWrite(file, { replace: [m[0], `**CURRENT ROUND: ${next}**`] });
      if (!r.ok) throw new Error(r.msg || 'TWEAKS.md changed meanwhile. Try again.');
      require('./services/vaultstore').invalidate();
      if (notifyChanged) notifyChanged();
      return { ok: true, round: next };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register, queueOf };
