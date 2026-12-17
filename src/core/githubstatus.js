// Read-only GitHub status from the local git setup (no tokens, no push/commit). Parsing is pure and self-tested.
(function (root) {
  const cache = new Map();
  const TTL = 5000;
  const NONE = { hasRemote: false, ahead: 0, behind: 0, repoUrl: '', release: '' };

  function repoUrl(remote) {
    const s = String(remote || '').trim();
    let m = /^git@github\.com:([^/\s]+\/[^/\s]+?)(?:\.git)?$/i.exec(s);
    if (!m) m = /^(?:https?|ssh|git):\/\/(?:[^@/]+@)?github\.com\/([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(s);
    return m ? 'https://github.com/' + m[1] : '';
  }

  // counts: output of `rev-list --left-right --count HEAD...@{u}` -> "ahead\tbehind"
  function parseCounts(out) {
    const m = /^\s*(\d+)\s+(\d+)/.exec(String(out || ''));
    return m ? { ahead: +m[1], behind: +m[2] } : { ahead: 0, behind: 0 };
  }

  // Latest release = highest vX.Y.Z tag whose patch is 0 (new minor or major only).
  function latestRelease(tags) {
    let best = null;
    for (const t of String(tags || '').split(/\r?\n/)) {
      const m = /^v(\d+)\.(\d+)\.0$/i.exec(t.trim());
      if (!m) continue;
      const v = [+m[1], +m[2]];
      if (!best || v[0] > best[0] || (v[0] === best[0] && v[1] > best[1])) best = v;
    }
    return best ? 'V' + best[0] + '.' + best[1] + '.0' : '';
  }

  function git(dir, args) {
    try {
      const r = require('child_process').spawnSync('git', args, { cwd: dir, shell: false, windowsHide: true, encoding: 'utf8', timeout: 15000 });
      return r.status === 0 ? String(r.stdout || '') : null;
    } catch { return null; }
  }

  function read(dir) {
    try {
      const now = Date.now();
      const c = cache.get(dir);
      if (c && now - c.at < TTL) return c.val;
      let val = NONE;
      const url = git(dir, ['remote', 'get-url', 'origin']);
      if (url != null && url.trim()) {
        const cnt = git(dir, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']);
        let counts = parseCounts(cnt);
        if (cnt == null) { // no upstream set: count commits not on any remote branch
          const n = parseInt(String(git(dir, ['rev-list', '--count', 'HEAD', '--not', '--remotes=origin']) || '').trim(), 10);
          counts = { ahead: Number.isFinite(n) ? n : 0, behind: 0 };
        }
        val = { hasRemote: true, ahead: counts.ahead, behind: counts.behind, repoUrl: repoUrl(url), release: latestRelease(git(dir, ['tag', '--list', 'v[0-9]*'])) };
      }
      cache.set(dir, { at: now, val });
      return val;
    } catch { return NONE; }
  }

  function fetch(dir) { git(dir, ['fetch', 'origin']); cache.delete(dir); return read(dir); }

  // Plain `git push origin <current branch>`. Never force, never tags.
  function push(dir) {
    try {
      const br = (git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']) || '').trim();
      if (!br || br === 'HEAD') return { ok: false, message: 'No current branch.' };
      const r = require('child_process').spawnSync('git', ['push', 'origin', br], { cwd: dir, shell: false, windowsHide: true, encoding: 'utf8', timeout: 60000 });
      const out = (String(r.stderr || '') + String(r.stdout || '')).replace(/https?:\/\/[^@\s/]+@/g, 'https://').trim().split(/\r?\n/).slice(-3).join(' ');
      cache.delete(dir);
      return { ok: r.status === 0, message: out || (r.status === 0 ? 'Pushed.' : 'git push failed.'), gh: read(dir) };
    } catch (e) { return { ok: false, message: String((e && e.message) || e) }; }
  }

  function selfTest() {
    const f = [];
    if (repoUrl('git@github.com:a/b.git') !== 'https://github.com/a/b') f.push('ssh url');
    if (repoUrl('https://github.com/a/b.git\n') !== 'https://github.com/a/b') f.push('https url');
    if (repoUrl('https://example.com/a/b') !== '') f.push('non-github url');
    const p = parseCounts('2\t5\n');
    if (p.ahead !== 2 || p.behind !== 5) f.push('counts');
    if (parseCounts('').ahead !== 0) f.push('counts empty');
    if (latestRelease('v1.0.3\nv1.2.0\nv1.10.0\nv2.0.1\n') !== 'V1.10.0') f.push('release');
    if (latestRelease('v1.0.1') !== '') f.push('no release');
    if (read('Z:/definitely/not/a/folder').hasRemote !== false) f.push('no remote fallback');
    return f;
  }

  const G = { repoUrl, parseCounts, latestRelease, read, fetch, push, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = G; else root.GithubStatus = G;
})(typeof window !== 'undefined' ? window : globalThis);
