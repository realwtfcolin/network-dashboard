'use strict';
// V1.5.0-1: real token usage from Claude Code's session logs (~/.claude/projects/<folder>/<session>.jsonl).
// Plain Node, read-only on the logs, no network. Each assistant line has message.usage; streamed replies repeat a
// requestId, so every requestId counts once (the last line seen wins). A bad or half-written line is skipped.
// The cache (offsets + compact records) lives in a file in the app's data folder, never beside the logs.
const fs = require('fs');
const path = require('path');
const os = require('os');

const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const dayKey = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const defaultRoot = () => path.join(os.homedir(), '.claude', 'projects');

// Parse one JSON line into a record [requestId, t, input, output, cacheRead, cacheWrite, sessionId, cwd, model] or null.
function parseUsageLine(line) {
  if (!line || line.indexOf('"usage"') < 0) return null;
  let j; try { j = JSON.parse(line); } catch { return null; }
  const u = j && j.message && j.message.usage;
  if (!u || typeof u !== 'object') return null;
  const t = Date.parse(j.timestamp);
  if (!Number.isFinite(t)) return null;
  const rid = j.requestId || (j.message && j.message.id) || null;
  if (!rid) return null;
  return [String(rid), t, num(u.input_tokens), num(u.output_tokens), num(u.cache_read_input_tokens), num(u.cache_creation_input_tokens),
    String(j.sessionId || ''), String(j.cwd || ''), String(j.requestedModel || (j.message && j.message.model) || '')];
}

function loadCache(file) { try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); return c && c.files ? c : { files: {} }; } catch { return { files: {} }; } }
function saveCache(file, c) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(c), 'utf8'); fs.renameSync(tmp, file); } catch {} }

// Read only the new complete lines of one file since its saved offset.
function readNew(file, ent) {
  let st; try { st = fs.statSync(file); } catch { return ent; }
  if (st.size < ent.off) { ent.off = 0; ent.recs = {}; }   // file was replaced: start again
  if (st.size === ent.off) return ent;
  const fd = fs.openSync(file, 'r');
  try {
    const len = st.size - ent.off, buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, ent.off);
    const cut = buf.lastIndexOf(10);            // only whole lines; a half-written tail waits for the next scan
    if (cut < 0) return ent;
    for (const ln of buf.slice(0, cut + 1).toString('utf8').split('\n')) { const r = parseUsageLine(ln.trim()); if (r) ent.recs[r[0]] = r; }
    ent.off += cut + 1;
  } finally { fs.closeSync(fd); }
  return ent;
}

const blank = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, requests: 0 });
function add(b, r) { b.input += r[2]; b.output += r[3]; b.cacheRead += r[4]; b.cacheWrite += r[5]; b.total += r[2] + r[3] + r[4] + r[5]; b.requests++; }

// opts: { root, cacheFile, projects: [{ name, dir }], generalDir } -> { days, sessions, projects, total }
function scan(opts) {
  const o = opts || {}, root = o.root || defaultRoot();
  const cache = o.cacheFile ? loadCache(o.cacheFile) : { files: {} };
  let folders = []; try { folders = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch {}
  const seen = new Set();
  for (const f of folders) {
    let names = []; try { names = fs.readdirSync(path.join(root, f)).filter((n) => n.endsWith('.jsonl')); } catch {}
    for (const n of names) {
      const file = path.join(root, f, n); seen.add(file);
      const ent = cache.files[file] || (cache.files[file] = { off: 0, recs: {} });
      try { readNew(file, ent); } catch {}
    }
  }
  for (const k of Object.keys(cache.files)) if (!seen.has(k)) delete cache.files[k];
  if (o.cacheFile) saveCache(o.cacheFile, cache);

  const owners = (o.projects || []).map((p) => ({ name: p.name, dir: norm(p.dir) })).filter((p) => p.dir);
  if (o.generalDir) owners.push({ name: 'General', dir: norm(o.generalDir) });
  owners.sort((a, b) => b.dir.length - a.dir.length);        // deepest folder wins
  const owner = (cwd) => { const c = norm(cwd); if (!c) return null; const m = owners.find((p) => c === p.dir || c.startsWith(p.dir + '/')); return m ? m.name : null; };

  const days = {}, sessions = {}, projects = {}, total = blank();
  for (const ent of Object.values(cache.files)) {
    for (const r of Object.values(ent.recs)) {
      const proj = owner(r[7]);
      if (!proj) continue;                                   // only the vault's projects and the General tasks folder
      add(total, r);
      const day = days[dayKey(r[1])] || (days[dayKey(r[1])] = { ...blank(), byProject: {} });
      add(day, r);
      day.byProject[proj] = (day.byProject[proj] || 0) + r[2] + r[3] + r[4] + r[5];   // V1.5.110-1: the day's bar segments
      add(projects[proj] || (projects[proj] = blank()), r);
      const s = sessions[r[6]] || (sessions[r[6]] = { id: r[6], project: proj, start: r[1], end: r[1], ...blank() });
      add(s, r); if (r[1] < s.start) s.start = r[1]; if (r[1] > s.end) s.end = r[1];
    }
  }
  return { days, sessions: Object.values(sessions).sort((a, b) => a.start - b.start), projects, total };
}

// Tokens of the sessions that overlap [start, end] (ms), optionally in one project: for matching a run by its Run Log times.
function forRange(res, start, end, project) {
  const b = blank();
  for (const s of res.sessions) if (s.end >= start && s.start <= end && (!project || s.project === project)) for (const k of Object.keys(b)) b[k] += s[k];
  return b;
}

function selfTest() {
  const out = [], tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sessusage-'));
  try {
    const dir = path.join(tmp, 'p1'); fs.mkdirSync(dir);
    const ln = (rid, ts, o, sid) => JSON.stringify({ timestamp: ts, sessionId: sid || 's1', cwd: 'C:\\Proj\\A', requestId: rid, message: { usage: { input_tokens: 1, output_tokens: o, cache_read_input_tokens: 10, cache_creation_input_tokens: 100 } } });
    const file = path.join(dir, 's1.jsonl');
    fs.writeFileSync(file, [ln('r1', '2026-12-01T10:00:00Z', 5), ln('r1', '2026-12-01T10:00:01Z', 7), 'not json {', ln('r2', '2026-12-03T10:00:00Z', 3)].join('\n') + '\n{"half');
    const cacheFile = path.join(tmp, 'cache.json'), opts = { root: tmp, cacheFile, projects: [{ name: 'A', dir: 'C:/Proj/A' }] };
    let r = scan(opts);
    if (r.total.requests !== 2) out.push('duplicate request counted twice: ' + r.total.requests);
    if (r.total.output !== 10) out.push('last duplicate should win, output ' + r.total.output);
    if (Object.keys(r.days).length !== 2) out.push('expected two days');
    for (const [k, d] of Object.entries(r.days)) if (Object.values(d.byProject).reduce((a, b) => a + b, 0) !== d.total) out.push('day segments do not add up: ' + k);
    if (r.total.total !== 1 + 7 + 10 + 100 + 1 + 3 + 10 + 100) out.push('total tokens ' + r.total.total);
    fs.appendFileSync(file, '":1}\n' + ln('r3', '2026-12-03T11:00:00Z', 2) + '\n');   // the half line is now a bad line; one new request
    r = scan(opts);
    if (r.total.requests !== 3) out.push('incremental scan: ' + r.total.requests);
    if (forRange(r, Date.parse('2026-12-03T00:00:00Z'), Date.parse('2026-12-04T00:00:00Z'), 'A').requests !== 3) out.push('forRange');
    if (scan({ root: tmp, projects: [{ name: 'B', dir: 'C:/Other' }] }).total.requests !== 0) out.push('foreign cwd counted');
  } catch (e) { out.push('threw ' + e.message); }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  return out;
}

module.exports = { scan, forRange, parseUsageLine, selfTest };
