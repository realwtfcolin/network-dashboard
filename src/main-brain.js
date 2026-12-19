'use strict';
// V1.3.14: the new Roles & Skills tab. Local window only (never remote).
//  brain:data     roles (agents loader + Rules/Hands off bullets), vault skills (Claude/Skills/*.md), the plugin
//                 skills list, and usage estimates from this week's Round Reports and Usage Log.md (src/core/brainstats.js).
//  brain:suggest  "Suggest a change": one line under ## Open in Claude/Agents/Handoffs.md for the Project Manager,
//                 through the same guarded writer as the Auto run summary. Never edits a role or skill note.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths } = require('./core/vault');
const { loadVault } = require('./services/vaultstore');
const stats = require('./core/brainstats');
const { writeOnce } = require('./main-autoall');

const WEEK_MS = 7 * 24 * 3600 * 1000;
const MODES = ['Project Manager', 'Builder', 'Vault Librarian'];
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });
const readSafe = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const mdFiles = (dir) => { try { return fs.readdirSync(dir).filter((n) => n.endsWith('.md')); } catch { return []; } };
const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const clean = (s, max) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/\|/g, '/').replace(/\s+/g, ' ').trim().slice(0, max);

function register(getVault, onChanged) {
  ipcMain.handle('brain:data', () => {
    try {
      const v = getVault();
      if (!v) return { ok: false, error: 'No vault folder chosen.' };
      const P = paths(v), data = loadVault(v), now = Date.now();
      const extras = {};
      for (const n of mdFiles(P.AGENTS)) {
        if (n === 'Agents Index.md' || n === 'Handoffs.md') continue;
        const x = stats.parseRoleExtras(readSafe(path.join(P.AGENTS, n)));
        extras[x.title || n.replace(/\.md$/, '')] = x;
      }
      const agents = data.agents || [];
      const roles = agents.map((a) => ({
        n: a.title, kind: MODES.includes(a.title) ? 'Mode' : 'Specialist', d: a.purpose || '',
        me: [a.model, a.effort].filter(Boolean).join(', '), sk: a.skills || '',
        rules: (extras[a.title] || {}).rules || [], hands: (extras[a.title] || {}).hands || [],
      }));
      const skillDir = path.join(P.BRAIN, 'Skills');
      const usesOf = (name) => agents.filter((a) => String(a.skills || '').split(',').map((s) => s.trim()).includes(name)).map((a) => a.title);
      const skills = mdFiles(skillDir).filter((n) => n !== 'Skills Index.md').map((n) => {
        const k = stats.parseSkill(readSafe(path.join(skillDir, n)), n), by = usesOf(k.n);
        return { ...k, by: by.length ? by.join(', ') : 'Any role' };
      }).sort((a, b) => a.n.localeCompare(b.n)).concat(stats.PLUGIN_SKILLS);
      const reps = [];
      for (const p of data.projects || []) {
        if (p.general || !p.dir) continue;
        for (const sub of ['', 'Archive']) {
          const dir = path.join(p.dir, 'notes', 'Reports', sub);
          for (const n of mdFiles(dir)) {
            let at = 0; try { at = fs.statSync(path.join(dir, n)).mtimeMs; } catch { continue; }
            if (now - at > WEEK_MS) continue;
            reps.push({ project: p.name, at, text: readSafe(path.join(dir, n)) });
          }
        }
      }
      const usage = stats.reportStats(reps, roles.map((r) => r.n), now);
      const weekly = stats.lastWeekly(readSafe(path.join(P.BRAIN, 'notes', 'Usage Log.md')));
      const projects = (data.projects || []).filter((p) => !p.general && p.dir).map((p) => p.name);
      return { ok: true, roles, skills, usage: { ...usage, weekly }, projects };
    } catch (e) { return fail(e); }
  });

  ipcMain.handle('brain:suggest', (_e, target, kind, text) => {
    try {
      const t = clean(target, 80), body = clean(text, 400);
      if (!t || !body) throw new Error('Write what should change first.');
      const what = kind === 'skill' ? 'skill' : 'role';
      const line = `- ${today()} | from Colin | to Project Manager | change | Suggestion about the ${what} ${t}: ${body}`;
      const file = path.join(paths(getVault()).AGENTS, 'Handoffs.md');
      if (!writeOnce(file, line) && !writeOnce(file, line)) throw new Error('Handoffs.md kept changing. Nothing was written.');
      if (onChanged) onChanged();
      return { ok: true };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register };
