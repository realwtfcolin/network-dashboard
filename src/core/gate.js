'use strict';
// Startup status gate (V1.0.23-1). Pure: works in Node and the renderer.
// A check is { id, label, level: 'ok' | 'warn' | 'fail', text }. Any fail blocks runs; warn does not.
(function (root) {
  const LEVELS = ['ok', 'warn', 'fail'];
  const WAIT = 'Checking status, runs unlock when all is good';

  function gate(checks, done) {
    if (done === false || !Array.isArray(checks)) return { unlocked: false, line: WAIT, failed: [] };
    const failed = checks.filter((c) => c && c.level === 'fail');
    if (!failed.length) return { unlocked: true, line: '', failed: [] };
    const names = failed.map((c) => c.label + (c.text ? ' (' + c.text + ')' : ''));
    return { unlocked: false, line: 'Runs are blocked: ' + names.join('; '), failed };
  }

  // Map a Setup row ({id,label,ok,detail}) to a check; missing npm packages and Obsidian only warn.
  function fromRow(r) {
    const soft = /^deps:|^obsidian$/.test(r.id || '');
    return { id: r.id, label: r.label, level: r.ok ? 'ok' : soft ? 'warn' : 'fail', text: r.detail || '' };
  }

  // Git checks from plain facts: { installed, isRepo, dirty, hasRemote, remoteOk }.
  function gitChecks(f) {
    const out = [];
    out.push({ id: 'git', label: 'Git installed', level: f.installed ? 'ok' : 'fail', text: f.installed ? '' : 'Git was not found' });
    return out;
  }

  function selfTest() {
    const f = [];
    if (gate([], false).unlocked) f.push('unlocked before the check finished');
    if (!gate([{ label: 'a', level: 'ok' }, { label: 'b', level: 'warn' }], true).unlocked) f.push('warn blocked runs');
    const g = gate([{ label: 'Git installed', level: 'fail', text: 'missing' }], true);
    if (g.unlocked || g.failed.length !== 1 || !/Git installed/.test(g.line)) f.push('fail did not block');
    if (fromRow({ id: 'node', label: 'Node', ok: false }).level !== 'fail') f.push('row fail');
    if (fromRow({ id: 'deps:X', label: 'X', ok: false }).level !== 'warn') f.push('deps warn');
    if (gitChecks({ installed: false }).some((c) => c.level !== 'fail')) f.push('no git');
    if (gitChecks({ installed: true }).length !== 1 || !gate(gitChecks({ installed: true }), true).unlocked) f.push('installed git only');
    return f;
  }

  const api = { gate, fromRow, gitChecks, selfTest, LEVELS, WAIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Gate = api;
})(typeof window !== 'undefined' ? window : globalThis);
