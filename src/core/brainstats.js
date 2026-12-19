'use strict';
// V1.3.14: data for the new Roles & Skills tab (brain view and ranked table). Plain Node, no Electron.
//  parseRoleExtras  Rules and Hands-off bullets of one role note (the agents loader gives the rest).
//  parseSkill       one Claude/Skills/*.md note: description, steps.
//  reportStats      estimates from Round Reports of the last 7 days: each role's share of the estimated cost (split
//                   evenly between the roles on the "Models used" line), its project split, and skill runs from the
//                   "Skill:" lines (credited to the role of the step heading above the line).
//  lastWeekly       the newest real "weekly N%" reading in Usage Log.md.
//  PLUGIN_SKILLS    short read-only list of the plugin skills the vault uses (Skills Index names them).

const WEEK_MS = 7 * 24 * 3600 * 1000;

const PLUGIN_SKILLS = [
  { n: 'superpowers:brainstorming', d: 'Explore an idea before building anything.' },
  { n: 'superpowers:systematic-debugging', d: 'Find the cause of a bug before proposing a fix.' },
  { n: 'superpowers:writing-plans', d: 'Turn a spec into a step-by-step plan.' },
  { n: 'superpowers:verification-before-completion', d: 'Check with fresh output before saying work is done.' },
  { n: 'obsidian:obsidian-markdown', d: 'Write notes with wikilinks, callouts and properties.' },
  { n: 'obsidian:obsidian-bases', d: 'Create database-style views of notes.' },
  { n: 'obsidian:json-canvas', d: 'Create and edit canvas files.' },
  { n: 'frontend-design', d: 'Distinctive, intentional UI design.' },
  { n: 'docx / pptx / xlsx / pdf', d: 'Create and edit Word, PowerPoint, Excel and PDF files.' },
].map((k) => ({ ...k, src: 'Plugin', by: 'Any role', steps: [] }));

const norm = (t) => String(t || '').replace(/\r\n/g, '\n');
const section = (text, name) => {
  const m = norm(text).match(new RegExp('(?:^|\\n)## ' + name + '[^\\n]*\\n([\\s\\S]*?)(?=\\n## |$)'));
  return m ? m[1] : '';
};
const bullets = (s, max = 4) => s.split('\n').map((l) => l.match(/^\s*(?:[-*]|\d+\.)\s+(.+)/)).filter(Boolean)
  .map((m) => m[1].replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a).replace(/\*\*/g, '').trim()).filter(Boolean).slice(0, max);

function frontmatter(text) {
  const m = norm(text).match(/^---\n([\s\S]*?)\n---/), fm = {};
  if (m) for (const l of m[1].split('\n')) { const k = l.match(/^(\w+):\s*(.*)$/); if (k) fm[k[1]] = k[2].replace(/^["']|["']$/g, '').trim(); }
  return fm;
}

function parseRoleExtras(text) {
  const ho = section(text, 'Hands off to'), hb = bullets(ho, 3);
  return { title: frontmatter(text).title || '', rules: bullets(section(text, 'Rules'), 3),
    hands: hb.length ? hb : ho.trim().split('\n').filter(Boolean).slice(0, 1).map((l) => l.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a)) };
}

function parseSkill(text, file) {
  const fm = frontmatter(text);
  const n = fm.title || String(file || '').replace(/\.md$/, '');
  const d = fm.description || (norm(text).match(/## Use when\n+\s*[-*]\s*(.+)/) || [, ''])[1];
  return { n, src: 'Vault', d: String(d).trim(), steps: bullets(section(text, 'Steps'), 6) };
}

// reports: [{ project, text, at (ms) }]; roles: role titles.
function reportStats(reports, roles, now = Date.now()) {
  const titles = (roles || []).slice().sort((a, b) => b.length - a.length);
  const findRoles = (s) => { const out = []; let t = String(s || ''); for (const r of titles) if (t.includes(r)) { out.push(r); t = t.split(r).join(' '); } return out; };
  const cost = {}, split = {}, skills = {};
  let total = 0, counted = 0;
  for (const r of reports || []) {
    if (!r || !(now - r.at <= WEEK_MS && r.at <= now + 60000)) continue;
    const text = norm(r.text);
    const usd = parseFloat((text.match(/\*\*Estimated cost:\*\*\s*\$([\d.]+)/) || [, ''])[1]);
    const who = findRoles((text.match(/\*\*Models used:\*\*\s*(.+)/) || [, ''])[1]);
    if (usd > 0 && who.length) {
      counted++; total += usd;
      for (const w of who) {
        cost[w] = (cost[w] || 0) + usd / who.length;
        split[w] = split[w] || {}; split[w][r.project] = (split[w][r.project] || 0) + usd / who.length;
      }
    }
    let role = '';
    for (const l of text.split('\n')) {
      const h = l.match(/^###\s+\w+:\s+(.+)/);
      if (h) { role = findRoles(h[1])[0] || ''; continue; }
      const s = l.match(/^Skill:\s*(?:created\s+)?(.+?)\s*\.?\s*$/i);
      if (s && !/^none fit/i.test(s[1])) {
        const name = s[1].split(/[,;(]/)[0].trim();
        if (!name) continue;
        const k = skills[name] = skills[name] || { runs: 0, by: {} };
        k.runs++; if (role) k.by[role] = (k.by[role] || 0) + 1;
      }
    }
  }
  const out = {};
  for (const [w, c] of Object.entries(cost)) {
    const sp = {}; for (const [p, v] of Object.entries(split[w])) sp[p] = Math.round((v / c) * 100) / 100;
    out[w] = { pct: total ? Math.round((c / total) * 100) : 0, usd: Math.round(c * 100) / 100, split: sp };
  }
  return { roles: out, skills, totalUsd: Math.round(total * 100) / 100, reports: counted };
}

function lastWeekly(logText) {
  const ls = norm(logText).split('\n').filter((l) => /^-\s/.test(l) && !/est\./.test(l) && /weekly\s+\d+%/.test(l));
  const m = ls.length ? ls[ls.length - 1].match(/weekly\s+(\d+)%/) : null;
  return m ? Number(m[1]) : null;
}

function selfTest() {
  const f = [];
  const role = '---\ntitle: Builder\n---\n## Rules\n- Use grep first.\n- Targeted edits.\n\n## Hands off to\nBack to the Project Manager.\n';
  const x = parseRoleExtras(role);
  if (x.title !== 'Builder' || x.rules.length !== 2 || x.hands[0] !== 'Back to the Project Manager.') f.push('parseRoleExtras ' + JSON.stringify(x));
  const sk = parseSkill('---\ntitle: Safe Edit\ndescription: "Use when changing a shared note."\n---\n## Steps\n1. Re-read the file.\n2. Edit with [[Safe Write|safe-write]].\n', 'Safe Edit.md');
  if (sk.n !== 'Safe Edit' || sk.d !== 'Use when changing a shared note.' || sk.steps.length !== 2 || sk.steps[1] !== 'Edit with safe-write.') f.push('parseSkill ' + JSON.stringify(sk));
  const now = Date.parse('2026-12-19T12:00:00Z');
  const rep = '**Models used:** Build V1: Builder opus, high; Review V1: Project Manager sonnet, medium\n**Estimated cost:** $2.00 (est)\n## Steps\n### OK: Builder V1\nSkill: Run a Round\n### OK: Project Manager V1\nSkill: none fit (x)\nSkill: created Safe Edit\n';
  const st = reportStats([{ project: 'A', text: rep, at: now - 1000 }, { project: 'B', text: rep, at: now - 3600000 }, { project: 'A', text: rep, at: now - 8 * 86400000 }], ['Builder', 'Project Manager'], now);
  if (st.reports !== 2 || st.totalUsd !== 4 || st.roles.Builder.pct !== 50 || st.roles.Builder.split.A !== 0.5) f.push('reportStats roles ' + JSON.stringify(st.roles));
  if (!st.skills['Run a Round'] || st.skills['Run a Round'].runs !== 2 || st.skills['Run a Round'].by.Builder !== 2 || st.skills['Safe Edit'].by['Project Manager'] !== 2 || st.skills['none fit']) f.push('reportStats skills ' + JSON.stringify(st.skills));
  if (reportStats([], [], now).reports !== 0) f.push('empty stats');
  if (lastWeekly('- a: 5-hour 3%, weekly 7%\n- b, est.: 5-hour 4%, weekly 9%\n') !== 7 || lastWeekly('') !== null) f.push('lastWeekly');
  return f;
}

module.exports = { parseRoleExtras, parseSkill, reportStats, lastWeekly, PLUGIN_SKILLS, selfTest };
