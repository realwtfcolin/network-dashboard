'use strict';
// Small JSON file store for app state (settings.json, usage-model.json). Plain Node, no Electron.
//  - writes go to a temp file first and are renamed over the real one, so a crash mid-write cannot leave half a file;
//  - a file that exists but cannot be parsed is copied to <file>.corrupt-<time> ONCE and is never silently replaced
//    by an empty object (before this, one bad read wiped the saved vault path, node positions and priorities);
//  - reads are cached by mtime + size, so the many small reads per vault load cost one stat each.
const fs = require('fs');
const path = require('path');

function createStore(file) {
  let cache = null;   // { key, value }
  const keyOf = () => { try { const s = fs.statSync(file); return `${s.mtimeMs}:${s.size}`; } catch { return null; } };

  // Returns { value, state }: state is 'ok', 'missing' or 'corrupt'.
  function readRaw() {
    const key = keyOf();
    if (key == null) return { value: {}, state: 'missing' };
    if (cache && cache.key === key) return { value: cache.value, state: 'ok' };
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { return { value: {}, state: 'missing' }; }
    try {
      const v = JSON.parse(text);
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
      cache = { key, value: v };
      return { value: v, state: 'ok' };
    } catch { return { value: {}, state: text.trim() ? 'corrupt' : 'missing' }; }
  }
  const read = () => readRaw().value;

  function write(value) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (readRaw().state === 'corrupt') { try { fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`); } catch {} }
      const tmp = `${file}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
      try { fs.renameSync(tmp, file); }
      catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
      cache = null;
      return true;
    } catch { return false; }
  }
  // Read, change, write in one step: fn gets a shallow copy and returns the next value (or mutates the copy).
  function update(fn) {
    const cur = { ...read() };
    const next = fn(cur);
    return write(next && typeof next === 'object' ? next : cur);
  }
  return { read, write, update, state: () => readRaw().state, file };
}

function selfTest() {
  const f = [];
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-store-'));
  try {
    const file = path.join(dir, 'sub', 's.json'), st = createStore(file);
    if (Object.keys(st.read()).length || st.state() !== 'missing') f.push('missing file must read as {}');
    if (!st.write({ a: 1 }) || st.read().a !== 1) f.push('write then read');
    st.update((s) => { s.b = 2; });
    st.update((s) => ({ ...s, c: 3 }));
    const r = st.read();
    if (r.a !== 1 || r.b !== 2 || r.c !== 3) f.push('update lost a key');
    if (fs.readdirSync(path.dirname(file)).some((n) => n.includes('.tmp-'))) f.push('temp file left behind');
    fs.writeFileSync(file, '{ broken');
    if (st.state() !== 'corrupt' || Object.keys(st.read()).length) f.push('corrupt file not detected');
    st.update((s) => { s.d = 4; });
    if (!fs.readdirSync(path.dirname(file)).some((n) => n.includes('.corrupt-'))) f.push('corrupt file was not kept as a backup');
    if (st.read().d !== 4 || st.state() !== 'ok') f.push('store did not recover after a corrupt file');
    fs.writeFileSync(file, '[1,2]');
    if (st.state() !== 'corrupt') f.push('array accepted as settings');
  } catch (e) { f.push('jsonstore threw ' + e.message); }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  return f;
}

module.exports = { createStore, selfTest };
