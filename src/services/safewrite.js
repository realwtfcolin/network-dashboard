'use strict';
// Guarded rewrite of a shared vault note (Tasks.md, Inbox.md ...). Plain Node, no Electron.
// The vault has several writers (Obsidian, Claude Code, the run scripts, this dashboard). A read-change-write that
// takes even a few milliseconds can wipe out a line another writer added in between. rewrite() therefore:
//   1. notes the file's time and size, reads it, and builds the new text with change(text);
//   2. checks the file is still the one it read; if not it starts again (up to `tries` times);
//   3. writes a temp file next to it and renames it over the original (never a half-written note).
// change(text) returns the new text, or null/the same text to leave the file alone.
// Returns { ok, changed, error }. The remaining gap (between the check and the rename) is well under a millisecond.
const fs = require('fs');

const stamp = (file) => { const s = fs.statSync(file); return `${s.mtimeMs}:${s.size}`; };

function rewrite(file, change, tries = 3) {
  let lastErr = 'The file kept changing. Nothing was written.';
  for (let i = 0; i < tries; i++) {
    const before = stamp(file);
    const cur = fs.readFileSync(file, 'utf8');
    const next = change(cur);
    if (next == null || next === cur) return { ok: true, changed: false };
    if (stamp(file) !== before) continue;   // someone else saved while we were working: read again
    const tmp = `${file}.tmp-${process.pid}`;
    try {
      fs.writeFileSync(tmp, next, 'utf8');
      fs.renameSync(tmp, file);
      return { ok: true, changed: true };
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch {}
      lastErr = String((e && e.message) || e);   // e.g. the file is briefly locked by another program: try again
    }
  }
  return { ok: false, changed: false, error: lastErr };
}

function selfTest() {
  const f = [];
  const os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-safe-'));
  try {
    const file = path.join(dir, 'Tasks.md');
    fs.writeFileSync(file, 'a\n');
    let r = rewrite(file, (t) => t + 'b\n');
    if (!r.ok || !r.changed || fs.readFileSync(file, 'utf8') !== 'a\nb\n') f.push('plain rewrite');
    r = rewrite(file, (t) => t);
    if (!r.ok || r.changed) f.push('no change must not write');
    if (rewrite(file, () => null).changed) f.push('null must not write');
    // Another writer saves during the first attempt: its line must survive and ours must still land.
    let calls = 0;
    r = rewrite(file, (t) => { if (++calls === 1) fs.writeFileSync(file, t + 'other writer\n'); return t + 'ours\n'; });
    const out = fs.readFileSync(file, 'utf8');
    if (!r.ok || calls !== 2 || !out.includes('other writer\n') || !out.endsWith('ours\n')) f.push('concurrent save lost a line: ' + JSON.stringify(out));
    // A file that changes on every attempt is left alone.
    r = rewrite(file, (t) => { fs.writeFileSync(file, t + 'x\n'); return t + 'never\n'; }, 2);
    if (r.ok || fs.readFileSync(file, 'utf8').includes('never')) f.push('kept-changing file was overwritten');
    if (fs.readdirSync(dir).some((n) => n.includes('.tmp-'))) f.push('temp file left behind');
    try { rewrite(path.join(dir, 'missing.md'), (t) => t + 'x'); f.push('missing file did not throw'); } catch {}
  } catch (e) { f.push('safewrite threw ' + e.message); }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  return f;
}

module.exports = { rewrite, selfTest };
