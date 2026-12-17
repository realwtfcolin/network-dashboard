// Project version from the local git repo (read-only, no network). Pure parsing is separate and self-tested.
(function (root) {
  const cache = new Map();   // dir -> { at, val }
  const TTL = 5000;

  // describe: output of `git describe --tags --abbrev=0 --match "v[0-9]*"`; porcelain: `git status --porcelain`; count: output of rev-list --count.
  // First line of a version-sorted tag list that looks like vX.Y.Z.
  function topTag(list) {
    for (const l of String(list || '').split(/\r?\n/)) { const t = l.trim(); if (/^v\d+\.\d+\.\d+$/i.test(t)) return t; }
    return '';
  }

  function parse(describe, porcelain, count) {
    const tag = topTag(describe);
    const version = tag ? 'V' + tag.slice(1) : '';
    const files = String(porcelain || '').split(/\r?\n/).filter((l) => l.trim()).length;
    const n = parseInt(String(count || '').trim(), 10);
    return { version, dirty: files > 0, changed: files, tag, commitsSince: Number.isFinite(n) ? n : 0 };
  }

  function hubVersion(hubText) {
    const m = /current version[^\n]*?(V\d+\.\d+\.\d+)/i.exec(String(hubText || ''));
    return m ? m[1].toUpperCase() : '';
  }

  function git(dir, args) {
    try {
      const r = require('child_process').spawnSync('git', args, { cwd: dir, shell: false, windowsHide: true, encoding: 'utf8', timeout: 4000 });
      return r.status === 0 ? String(r.stdout || '') : null;
    } catch { return null; }
  }

  function read(dir, hubText) {
    try {
      const now = Date.now();
      const c = cache.get(dir);
      if (c && now - c.at < TTL) return c.val;
      let val;
      let desc = git(dir, ['tag', '--list', 'v[0-9]*', '--sort=-v:refname', '--merged', 'HEAD']);
      if (!topTag(desc)) desc = git(dir, ['tag', '--list', 'v[0-9]*', '--sort=-v:refname']);
      const por = git(dir, ['status', '--porcelain']);
      if (desc == null && por == null) {
        val = { version: hubVersion(hubText) || 'N/A', dirty: false, commitsSince: 0 };
      } else {
        const top = topTag(desc);
        const cnt = top ? git(dir, ['rev-list', '--count', top + '..HEAD']) : '';
        val = parse(desc, por, cnt);
        if (!val.version) val.version = hubVersion(hubText) || 'N/A';
      }
      cache.set(dir, { at: now, val });
      return val;
    } catch { return { version: 'N/A', dirty: false, commitsSince: 0 }; }
  }

  function selfTest() {
    const f = [];
    const a = parse('v1.0.5\n', ' M a.js\n', '3\n');
    if (a.version !== 'V1.0.5' || !a.dirty || a.commitsSince !== 3 || a.changed !== 1) f.push('parse basic');
    const t = parse('v1.0.29\nv1.0.21\nv1.0.3\n', ' M a\n?? b\n', '2');
    if (t.version !== 'V1.0.29' || t.changed !== 2 || t.tag !== 'v1.0.29') f.push('highest tag first');
    const b = parse('', '', '');
    if (b.version !== '' || b.dirty || b.commitsSince !== 0) f.push('parse empty');
    if (parse('backup-1', '', '').version !== '') f.push('non-version tag ignored');
    const r = read('Z:/definitely/not/a/folder');
    if (r.version !== 'N/A') f.push('fallback N/A');
    if (read('Y:/no/such/folder', 'Current version: V2.1.4').version !== 'V2.1.4') f.push('hub fallback');
    return f;
  }

  const G = { parse, read, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = G; else root.GitVersion = G;
})(typeof window !== 'undefined' ? window : globalThis);
