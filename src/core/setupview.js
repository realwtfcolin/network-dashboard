'use strict';
// Pure helpers for the Setup card: group the check rows and count progress.
// Loaded by the renderer as window.SetupView and by Node.
(() => {
  const GROUPS = [
    ['Tools', (id) => ['node', 'claude', 'git:git'].includes(id)],
    ['Vault', (id) => ['vault', 'claudemd', 'home', 'runround', 'todelete'].includes(id)],
    ['Projects', (id) => /^(deps|pgit|pgh|pgc):/.test(id)],
  ];

  // Per-project git rows. list: [{ name, dir, shared, isRepo, hasRemote }]. A real project without git is red (fail),
  // the shared Claude home is amber. These rows are display only; they never feed the startup gate.
  function projectGitRows(list) {
    const out = [];
    for (const p of list || []) {
      if (!p.isRepo) {
        out.push({ id: 'pgit:' + p.name, label: 'Not in Git repo: ' + p.name, level: p.shared ? 'warn' : 'fail', ok: false, shared: !!p.shared, dir: p.dir,
          detail: p.shared ? 'shared Claude home, not a project: this is fine' : 'a project needs its own Git repo' });
        continue;
      }
      out.push({ id: 'pgit:' + p.name, label: p.name + ': Git repo', level: 'ok', ok: true, dir: p.dir, detail: 'ok' });
      if (!p.shared) out.push({ id: 'pgh:' + p.name, label: p.name + ': GitHub remote', level: p.hasRemote ? 'ok' : 'warn', ok: !!p.hasRemote, dir: p.dir, detail: p.hasRemote ? 'connected' : 'not connected' });
      out.push({ id: 'pgc:' + p.name, label: p.name + ': Working tree', level: 'ok', ok: true, dir: p.dir, detail: p.dirty ? 'has uncommitted changes (information only)' : 'clean' });
    }
    return out;
  }

  function groupChecks(rows) {
    const out = GROUPS.map(([name]) => ({ name, rows: [] }));
    const other = { name: 'Other', rows: [] };
    for (const r of rows || []) {
      const i = GROUPS.findIndex(([, test]) => test(String(r.id || '')));
      (i < 0 ? other : out[i]).rows.push(r);
    }
    return [...out, other].filter((g) => g.rows.length);
  }

  // V1.2.25: state of one row ('ok' | 'warn' | 'fail') and of a parent from its children (any fail > any warn > ok).
  const rowState = (r) => (r.level ? r.level : r.id === 'err' ? 'fail' : r.ok ? 'ok' : 'warn');
  function parentState(children) {
    const s = (children || []).map(rowState);
    return s.includes('fail') ? 'fail' : s.includes('warn') ? 'warn' : 'ok';
  }
  // File tree: one parent per project (rows ending in ":<Project>"), plus one parent per non-project group.
  function buildTree(rows) {
    // V1.2.30: three top-level sections. Tools and Vault are flat; Projects holds one foldable parent per project.
    // Rows that match no group (Obsidian) are listed under Tools.
    const tools = { name: 'Tools', kind: 'flat', children: [] }, vault = { name: 'Vault', kind: 'flat', children: [] };
    const projs = { name: 'Projects', kind: 'tree', children: [], projects: [] }, byProj = new Map();
    for (const g of groupChecks(rows)) {
      if (g.name === 'Vault') { vault.children.push(...g.rows); continue; }
      if (g.name !== 'Projects') { tools.children.push(...g.rows); continue; }
      for (const r of g.rows) {
        const m = /^[a-z]+:([^:]+)/.exec(String(r.id));
        const name = m ? m[1] : 'Projects';
        if (!byProj.has(name)) { const p = { name, children: [] }; byProj.set(name, p); projs.projects.push(p); }
        byProj.get(name).children.push(r);
        projs.children.push(r);
      }
    }
    for (const p of projs.projects) p.state = parentState(p.children);
    const out = [tools, vault, projs].filter((s) => s.children.length);
    for (const s of out) s.state = parentState(s.children);
    return out;
  }

  function progress(rows) {
    const list = rows || [];
    const ready = list.filter((r) => r.ok).length;
    return { ready, total: list.length, text: `${ready} of ${list.length} ready` };
  }

  function selfTest() {
    const f = [];
    const rows = [
      { id: 'deps:A', ok: false }, { id: 'node', ok: true }, { id: 'vault', ok: true },
      { id: 'obsidian', ok: true }, { id: 'weird', ok: false },
    ];
    const g = groupChecks(rows).map((x) => x.name).join(',');
    if (g !== 'Tools,Vault,Projects,Other') f.push('group order: ' + g);
    const gg = groupChecks([{ id: 'git:git' }, { id: 'pgc:A' }, { id: 'pgit:A' }, { id: 'pgh:A' }]).map((x) => x.name + x.rows.length).join(',');
    if (gg !== 'Tools1,Projects3') f.push('git grouping: ' + gg);
    const pr = projectGitRows([{ name: 'Central Information Network', shared: true, isRepo: false }, { name: 'Real', isRepo: false }, { name: 'Ok', isRepo: true, hasRemote: false }]);
    if (pr[0].level !== 'warn' || !/Not in Git repo: Central Information Network/.test(pr[0].label)) f.push('shared must be amber and named');
    if (pr[1].level !== 'fail') f.push('real project without git must be red');
    if (pr[2].level !== 'ok' || pr[3].id !== 'pgh:Ok' || pr[3].level !== 'warn' || pr[4].id !== 'pgc:Ok') f.push('repo rows');
    if (projectGitRows(null).length !== 0) f.push('empty projects');
    if (groupChecks([{ id: 'node' }]).length !== 1) f.push('empty groups not dropped');
    if (groupChecks([]).length !== 0) f.push('empty input');
    const p = progress(rows);
    if (p.ready !== 3 || p.total !== 5 || p.text !== '3 of 5 ready') f.push('progress: ' + p.text);
    if (parentState([{ ok: true }, { level: 'ok' }]) !== 'ok') f.push('parent all ok');
    if (parentState([{ ok: true }, { level: 'warn' }]) !== 'warn') f.push('parent warn');
    if (parentState([{ level: 'warn' }, { id: 'err', ok: false }]) !== 'fail') f.push('parent fail');
    const t = buildTree([{ id: 'deps:A', ok: true }, { id: 'pgit:A', level: 'fail', ok: false }, { id: 'deps:B', ok: true }, { id: 'node', ok: true }]);
    const ts = t.map((x) => x.name + x.children.length + x.state + (x.projects ? '[' + x.projects.map((p) => p.name + p.children.length + p.state).join(',') + ']' : '')).join(',');
    if (ts !== 'Tools1ok,Projects3fail[A2fail,B1ok]') f.push('tree: ' + ts);
    const t3 = buildTree([{ id: 'vault', ok: true }, { id: 'obsidian', ok: true }, { id: 'pgc:A', level: 'ok', ok: true, detail: 'has uncommitted changes (information only)' }]);
    if (t3.map((x) => x.name + x.kind).join(',') !== 'Toolsflat,Vaultflat,Projectstree' || t3[2].state !== 'ok') f.push('flat/info tree: ' + t3.map((x) => x.name + x.kind + x.state).join(','));
    return f;
  }

  const api = { groupChecks, projectGitRows, progress, rowState, parentState, buildTree, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.SetupView = api;
})();
