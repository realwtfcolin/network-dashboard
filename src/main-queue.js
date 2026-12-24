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
const { detailOf, statusOf } = require('./core/queuedetail');
const { planRounds } = require('./core/roundplan');
const QO = require('./core/queueorder');
const QOW = require('./core/queueowner');
const QE = require('./core/queuedit');
const { closeLines } = require('./core/handoffsEdit');
const { rewrite } = require('./services/safewrite');

const MAX_ROWS = 3;
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });
const CUR_RE = /\*\*CURRENT ROUND:\s*([^*]+?)\s*\*\*/;
const isNone = (r) => !r || /^(none|n\/a|na)$/i.test(String(r).trim());

function tagsOf(dir) {
  try { return execFileSync('git', ['tag'], { cwd: dir, stdio: 'pipe', windowsHide: true }).toString().split(/\r?\n/).filter(Boolean); } catch { return []; }
}
const automation = async (v, file) => import(pathToFileURL(path.join(paths(v).AUTOMATION, file)).href);

// { current, rows: [{ id, title, open }] } for one TWEAKS.md text.
function queueOf(text, tags, pending, full, own) {
  const current = (CUR_RE.exec(text) || [, ''])[1].trim();
  let all = pending(text, tags);
  if (!all.length) all = planRounds(text); // V1.5.44-2: Round-plan-only projects (R1, R2...) still list
  if (!isNone(current)) all = all.filter((r) => r.id === current).concat(all.filter((r) => r.id !== current)); // V1.4.9: CURRENT ROUND first (V1.5.7: card too)
  let other = 0;
  const own2 = (rs) => (own ? QOW.withOwners(rs, (id) => own.openItems(text, id).length, (id) => own.otherRoleItems(text, id)) : rs);   // V1.5.77-1
  const rows = own2((full ? all : all.slice(0, MAX_ROWS)).map((r) => {
    const base = { id: r.id, title: roundTitle(text, r.id), open: r.open };
    if (!full) return base;
    // V1.5.12-6: the timeline detail (full list only; the card keeps the small shape).
    const d = detailOf(text, r.id), isCurrent = !isNone(current) && r.id === current;
    const isFirstOther = !isCurrent && other++ === 0;
    return { ...base, summary: d.summary, priority: d.priority, itemsTotal: d.total, status: statusOf({ parked: d.parked, needsColin: d.needsColin, isCurrent, isFirstOther }) };
  }));
  const parkedCount = QO.parkedOf(text, tags, all.map((r) => r.id)).length;
  return { current: isNone(current) ? 'none' : current, rows, total: all.length, parkedCount, ...(full ? { parked: QO.parkedOf(text, tags, all.map((r) => r.id)).map((r) => ({ id: r.id, title: roundTitle(text, r.id), parked: r.parked, reason: r.reason })) } : {}) };   // V1.5.83: rounds with only parked items sit in their own section at the bottom
}

function register(getVault, notifyChanged) {
  const today = () => { const d = new Date(), p2 = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const changed = () => { require('./services/vaultstore').invalidate(); if (notifyChanged) notifyChanged(); };
  ipcMain.handle('queue:list', async (_e, full) => {
    try {
      const v = getVault();
      if (!v) return { ok: true, items: {} };
      const { pendingRounds, openItems, otherRoleItems } = await automation(v, 'parking.mjs');
      const items = {};
      for (const p of loadVault(v).projects || []) {
        if (p.general || !p.dir) continue;
        try { items[p.name] = queueOf(fs.readFileSync(path.join(p.dir, 'TWEAKS.md'), 'utf8'), tagsOf(p.dir), pendingRounds, full === true, { openItems, otherRoleItems }); } catch { items[p.name] = { current: 'none', rows: [], total: 0 }; }
      }
      return { ok: true, items };
    } catch (e) { return fail(e); }
  });

  // V1.5.83: drag to reorder. The UI sends the new order of ALL the open rounds (first = runs next, confirmed there). Never while that project runs. The version numbers the
  // open rounds already have are handed out again in ascending order (src/core/queueorder.js); the Open lines of Handoffs.md, Tasks.md and notes/Inbox.md that name them follow.
  ipcMain.handle('queue:reorder', async (_e, name, order) => {
    try {
      const v = getVault();
      const p = v && (loadVault(v).projects || []).find((x) => x.name === name && !x.general && x.dir);
      if (!p) throw new Error('Unknown project.');
      if (p.running) throw new Error('A run is going. Try again when it finishes.');
      if (!Array.isArray(order) || order.length > 60 || order.some((x) => typeof x !== 'string' || !/^V\d+\.\d+\.\d+$/.test(x))) throw new Error('Unknown order.');
      const file = path.join(p.dir, 'TWEAKS.md'), tags = tagsOf(p.dir);
      const { pendingRounds } = await automation(v, 'parking.mjs');
      const active = queueOf(fs.readFileSync(file, 'utf8'), tags, pendingRounds, true).rows.map((r) => r.id);
      if (active.length !== order.length || !active.every((id) => order.includes(id))) throw new Error('The queue changed meanwhile. Open it again.');
      let res = null;
      const w = rewrite(file, (raw) => {
        res = QO.reorder(raw, order);
        if (!res.ok) throw new Error(res.error);
        let text = res.text;
        const cur = (CUR_RE.exec(text) || [, ''])[1].trim();   // the top round runs next: CURRENT ROUND stays only when it is that round
        if (!isNone(cur) && cur !== res.order[0]) text = text.replace(CUR_RE, '**CURRENT ROUND: none**');
        return text === raw ? null : text;
      });
      if (!w.ok) throw new Error(w.error || 'TWEAKS.md changed meanwhile. Try again.');
      if (!res || !res.changed) return { ok: true, changed: false };
      const brain = paths(v).BRAIN, where = [path.join(paths(v).AGENTS, 'Handoffs.md'), path.join(brain, 'notes', 'Tasks.md'), path.join(p.dir, 'notes', 'Inbox.md')], failed = [];
      for (const f of where) { try { if (fs.existsSync(f)) rewrite(f, (raw) => { const n = QO.renumberRefs(raw, res.map); return n === raw ? null : n; }); } catch { failed.push(path.basename(f)); } }
      const d = new Date(), pad = (n) => String(n).padStart(2, '0');
      try { rewrite(path.join(p.dir, 'notes', 'History', 'Run Log.md'), (raw) => raw + (raw.endsWith('\n') ? '' : '\n') + `- ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} | n/a | OK | Colin | n/a | n/a | 0 | n/a | 0 | Queue reordered: ${res.order.join(', ')}\n`); } catch { /* the log line is a courtesy */ }
      require('./services/vaultstore').invalidate();
      if (notifyChanged) notifyChanged();
      return { ok: true, changed: true, map: res.map, order: res.order, warn: failed.length ? 'Not updated: ' + failed.join(', ') : '' };
    } catch (e) { return fail(e); }
  });

  // V1.5.91: take a round out of the queue (or put it back: restore). Its unfinished items are marked, nothing is deleted or run.
  ipcMain.handle('queue:remove', async (_e, name, id, restore) => {
    try {
      const v = getVault();
      const p = v && (loadVault(v).projects || []).find((x) => x.name === name && !x.general && x.dir);
      if (!p) throw new Error('Unknown project.');
      if (p.running) throw new Error('A run is going. Try again when it finishes.');
      let error = '';
      const w = rewrite(path.join(p.dir, 'TWEAKS.md'), (raw) => {
        if (restore === true) return QE.restoreRound(raw, String(id));
        const r = QE.removeRound(raw, String(id), today());
        if (!r.ok) { error = r.error; return null; }
        return r.text;
      });
      if (error || !w.ok) throw new Error(error || w.error);
      changed();
      return { ok: true };
    } catch (e) { return fail(e); }
  });

  // V1.5.91: the General, Debugging and Vault check queues in run order, with finished and stuck entries told apart.
  const tasksFile = (v) => path.join(paths(v).BRAIN, 'notes', 'Tasks.md');
  ipcMain.handle('queue:tasks', async () => {
    try {
      const v = getVault();
      return { ok: true, ...QE.view(fs.readFileSync(tasksFile(v), 'utf8'), loadVault(v).handoffs || []) };
    } catch (e) { return fail(e); }
  });

  // action: 'up' | 'down' (one id) or 'remove' (any number). Removing also closes the handoff line behind an entry, so it does not come back.
  ipcMain.handle('queue:task', async (_e, action, ids) => {
    try {
      const v = getVault();
      if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !['up', 'down', 'remove'].includes(action)) throw new Error('Unknown request.');
      const file = tasksFile(v), handoffs = loadVault(v).handoffs || [];
      // V1.5.136-1: only a run of the same queue locks these entries.
      const slots = (loadVault(v).projects || []).find((x) => x.general)?.slots || {}, lists = QE.view(fs.readFileSync(file, 'utf8'), handoffs);
      if (['general', 'debug', 'vault'].some((k) => slots[k] && (lists[k] || []).some((e) => ids.map(String).includes(String(e.id))))) throw new Error('A task run is going. Try again when it finishes.');
      if (action !== 'remove') {
        const w = rewrite(file, (raw) => QE.moveTask(raw, String(ids[0]), action === 'up' ? -1 : 1));
        if (!w.ok) throw new Error(w.error);
        changed();
        return { ok: true };
      }
      const texts = ids.flatMap((id) => QE.handoffsFor(handoffs, String(id))).map((h) => String(h.text || '').trim()).filter(Boolean);
      if (texts.length) {
        const w = rewrite(path.join(paths(v).AGENTS, 'Handoffs.md'), (raw) => closeLines(raw, (line) => texts.some((t) => line.includes(t)), today(), 'removed from the queue by Colin').text);
        if (!w.ok) throw new Error(w.error);
      }
      const w = rewrite(file, (raw) => ids.reduce((t, id) => QE.removeTask(t, String(id), today()) || t, raw));
      if (!w.ok) throw new Error(w.error);
      changed();
      return { ok: true };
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
      const { pendingRounds, openItems, otherRoleItems } = await automation(v, 'parking.mjs');
      const q = queueOf(text, tagsOf(p.dir), pendingRounds, true, { openItems, otherRoleItems });   // V1.5.77-3: full list, so handed-on rounds are skipped wherever they sit
      if (q.current !== 'none') throw new Error(`${q.current} is already queued.`);
      if (!q.rows.length) throw new Error('No open round to queue.');
      const next = q.rows[0].id;   // one queue: the top round, whatever role its items are for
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

module.exports = { register, queueOf, tagsOf, automation };
