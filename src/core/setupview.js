'use strict';
// Pure helpers for the Setup card: group the check rows and count progress.
// Loaded by the renderer as window.SetupView and by Node.
(() => {
  const GROUPS = [
    ['Tools', (id) => id === 'node' || id === 'claude'],
    ['Vault', (id) => ['vault', 'claudemd', 'home', 'runround'].includes(id)],
    ['Projects', (id) => id.startsWith('deps:')],
    ['Accounts', (id) => id === 'obsidian'],
  ];

  function groupChecks(rows) {
    const out = GROUPS.map(([name]) => ({ name, rows: [] }));
    const other = { name: 'Other', rows: [] };
    for (const r of rows || []) {
      const i = GROUPS.findIndex(([, test]) => test(String(r.id || '')));
      (i < 0 ? other : out[i]).rows.push(r);
    }
    return [...out, other].filter((g) => g.rows.length);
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
    if (g !== 'Tools,Vault,Projects,Accounts,Other') f.push('group order: ' + g);
    if (groupChecks([{ id: 'node' }]).length !== 1) f.push('empty groups not dropped');
    if (groupChecks([]).length !== 0) f.push('empty input');
    const p = progress(rows);
    if (p.ready !== 3 || p.total !== 5 || p.text !== '3 of 5 ready') f.push('progress: ' + p.text);
    return f;
  }

  const api = { groupChecks, progress, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.SetupView = api;
})();
