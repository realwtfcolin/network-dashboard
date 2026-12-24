'use strict';
// V1.5.84: Inbox "Delete forever" (local window only; never remote). The window shows "Are you sure? This permanently deletes N item(s) from your computer" and calls this only
// after Colin clicked OK (`confirmed` must be true). It deletes ONLY a Round Report and its (raw) twin inside the project's own notes/Reports (rules: src/core/inboxpurge.js) and writes
// one line per file to Claude/notes/Deleted Log.md. Nothing else in the app deletes a file for the Inbox.
//  inbox:purge  (items: [{ project, file }], confirmed)  -> { ok, deleted: [file], bytes, missing }
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths } = require('./core/vault');
const { loadVault } = require('./services/vaultstore');
const { rewrite } = require('./services/safewrite');
const P = require('./core/inboxpurge');
const M = require('./core/inboxmessage');

const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });

// V1.5.147: the files a message names. A name is looked up in the vault root and the message's project; the real path (links
// followed) must still be inside the vault, outside hidden folders and of a readable type (core/inboxmessage.js cleanPath).
//  inbox:files  (project, [path])  -> { ok, files: [{ path, name, folder, bytes, image }] }   image = data URL, only for a picture up to 15 MB
function findFiles(vault, project, files) {
  const root = fs.realpathSync(vault);
  const p = typeof project === 'string' && project ? (loadVault(vault).projects || []).find((x) => x.name === project && x.dir) : null;
  const bases = [vault, ...(p ? [p.dir, path.join(p.dir, 'notes'), path.join(p.dir, 'notes', 'Attachments')] : [])];
  const out = [];
  for (const raw of (Array.isArray(files) ? files : []).slice(0, M.MAX_FILES)) {
    const rel = M.cleanPath(raw);
    for (const base of rel ? bases : []) {
      let full, st;
      try { full = fs.realpathSync(path.join(base, rel)); st = fs.statSync(full); } catch { continue; }
      if (!st.isFile() || !M.cleanPath(path.relative(root, full))) continue;
      const mime = M.mimeOf(full);
      out.push({ path: raw, name: path.basename(full), folder: path.dirname(full), bytes: st.size,
        image: mime && st.size <= M.MAX_IMAGE ? `data:${mime};base64,${fs.readFileSync(full).toString('base64')}` : '' });
      break;
    }
  }
  return out;
}

function register(getVault, notify) {
  ipcMain.handle('inbox:files', (_e, project, files) => {
    try { const v = getVault(); if (!v) throw new Error('No vault.'); return { ok: true, files: findFiles(v, project, files) }; } catch (e) { return fail(e); }
  });
  ipcMain.handle('inbox:purge', (_e, items, confirmed) => {
    try {
      if (confirmed !== true) throw new Error('Not confirmed: nothing was deleted.');
      if (!Array.isArray(items) || !items.length || items.length > 50) throw new Error('Nothing to delete.');
      const v = getVault();
      if (!v) throw new Error('No vault.');
      const projects = loadVault(v).projects || [];
      const date = new Date(), pad = (n) => String(n).padStart(2, '0'), stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
      const deleted = [], lines = []; let bytes = 0, missing = 0;
      for (const it of items) {
        const p = it && typeof it.project === 'string' ? projects.find((x) => x.name === it.project && !x.general && x.dir) : null;
        if (!p || typeof it.file !== 'string') { missing++; continue; }
        for (const x of P.filesFor(p.dir, it.file)) {
          let st = null; try { st = fs.statSync(x.full); } catch { /* not there */ }
          if (!st || !st.isFile()) continue;
          fs.unlinkSync(x.full);
          bytes += st.size; deleted.push(x.file); lines.push(P.logLine(stamp, p.name, x.file, st.size));
        }
      }
      if (lines.length) {
        const log = path.join(paths(v).BRAIN, 'notes', 'Deleted Log.md');
        try {
          if (!fs.existsSync(log)) fs.writeFileSync(log, `---\ntitle: Deleted Log\ntags: [history, safeguard]\nupdated: ${stamp.slice(0, 10)}\n---\n\nPart of [[Claude Home]]\n\n# Deleted Log\n\nOne line per file really deleted.\n\n`);
          rewrite(log, (raw) => raw + (raw.endsWith('\n') ? '' : '\n') + lines.join('\n') + '\n');
        } catch { /* the files are gone; the log line is best effort */ }
      }
      require('./services/vaultstore').invalidate();
      if (notify) notify();
      return { ok: true, deleted, bytes, missing };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register };
